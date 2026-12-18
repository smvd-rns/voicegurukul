export interface DriveUploadResult {
  fileId: string;
  fileName: string;
  webViewLink: string;
  directImageUrl: string;
}

/**
 * Uploads a photo or video directly from the browser to Google Drive
 * using Drive's resumable upload API so large videos bypass Next.js body limits.
 */
export async function uploadFileToAwardsDrive(params: {
  file: File;
  kind: 'photo' | 'video';
  festivalId?: string;
  festivalName?: string;
  centerName?: string;
  devoteeName?: string;
  awardName?: string;
  onProgress?: (percent: number) => void;
}): Promise<DriveUploadResult> {
  const {
    file,
    kind,
    festivalId,
    festivalName,
    centerName,
    devoteeName,
    awardName,
    onProgress,
  } = params;

  // 1. Request short-lived OAuth access token + target folder ID + sanitized file name
  const tokenRes = await fetch('/api/awards-festival/upload-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind,
      festivalId,
      festivalName,
      centerName,
      devoteeName,
      awardName,
      originalFileName: file.name,
    }),
  });

  const tokenData = await tokenRes.json();
  if (!tokenRes.ok || !tokenData.accessToken) {
    throw new Error(tokenData.error || 'Failed to get Google Drive upload token');
  }

  const { accessToken, folderId, targetFileName } = tokenData;
  const mimeType = file.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg');

  // 2. Initiate Google Drive Resumable Upload session
  const initRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify({
        name: targetFileName,
        parents: [folderId],
      }),
    }
  );

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    throw new Error(`Google Drive upload initiation failed (${initRes.status}): ${errText}`);
  }

  const uploadUrl = initRes.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive did not return a resumable upload URL');
  }

  // 3. Upload file bytes via XHR so we get real-time upload progress
  const uploadedDriveData: any = await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const pct = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Invalid response from Google Drive upload'));
        }
      } else {
        reject(new Error(`Google Drive upload failed (${xhr.status}): ${xhr.responseText}`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during Google Drive upload'));
    xhr.send(file);
  });

  if (!uploadedDriveData?.id) {
    throw new Error('Google Drive did not return a file ID');
  }

  // 4. Make file readable via link and return clean metadata
  const finalizeRes = await fetch('/api/awards-festival/upload-token', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileId: uploadedDriveData.id }),
  });

  const finalizeData = await finalizeRes.json();
  if (!finalizeRes.ok) {
    throw new Error(finalizeData.error || 'Failed to finalize file permissions');
  }

  if (onProgress) onProgress(100);

  return {
    fileId: finalizeData.fileId,
    fileName: finalizeData.fileName || targetFileName,
    webViewLink: finalizeData.webViewLink,
    directImageUrl: finalizeData.directImageUrl,
  };
}
