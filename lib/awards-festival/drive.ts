const MAIN_DRIVE_FOLDER_ID = process.env.MAIN_DRIVE_FOLDER_ID || '1xcAsRKFb68aV4k__U7RiTFfblpSXQrlo';
const AWARDS_FESTIVAL_ROOT_NAME = 'Awards Festival';

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function sanitizeDriveName(name: string, fallback = 'Untitled'): string {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export async function getAwardsDriveClient() {
  let google: any;
  try {
    google = require('googleapis').google;
  } catch {
    throw new Error('googleapis package not installed.');
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Google Drive OAuth credentials not configured.');
  }

  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, 'urn:ietf:wg:oauth:2.0:oob');
  oauth2Client.setCredentials({ refresh_token: refreshToken });
  const drive = google.drive({ version: 'v3', auth: oauth2Client });
  return { drive, oauth2Client };
}

async function findFolder(drive: any, folderName: string, parentFolderId: string): Promise<string | null> {
  const safeQ = escapeDriveQueryValue(folderName);
  const response = await drive.files.list({
    q: `name = '${safeQ}' and mimeType = 'application/vnd.google-apps.folder' and '${parentFolderId}' in parents and trashed = false`,
    fields: 'files(id, name)',
    spaces: 'drive',
  });
  const files = response.data.files;
  return files && files.length > 0 ? files[0].id : null;
}

async function createFolder(drive: any, folderName: string, parentFolderId: string): Promise<string> {
  const response = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId],
    },
    fields: 'id, name',
  });

  const folderId = response.data.id;
  if (!folderId) throw new Error(`Failed to create Drive folder "${folderName}"`);

  try {
    await drive.permissions.create({
      fileId: folderId,
      requestBody: { role: 'reader', type: 'anyone' },
    });
  } catch (err) {
    console.warn('Could not set public reader permission on folder:', err);
  }

  return folderId;
}

export async function findOrCreateDriveFolder(drive: any, folderName: string, parentFolderId: string): Promise<string> {
  const cleanName = sanitizeDriveName(folderName);
  const existing = await findFolder(drive, cleanName, parentFolderId);
  if (existing) return existing;
  return await createFolder(drive, cleanName, parentFolderId);
}

/**
 * Ensures the Drive folder tree exists:
 *   MAIN_DRIVE_FOLDER_ID / "Awards Festival" / "<Festival Name>" / "Photos"
 */
export async function ensureFestivalDriveFolders(festivalName: string, existingFestivalFolderId?: string | null) {
  const { drive, oauth2Client } = await getAwardsDriveClient();
  const tokenRes = await oauth2Client.getAccessToken();
  const accessToken = tokenRes.token;
  if (!accessToken) throw new Error('Failed to retrieve Google Drive access token');

  const rootFolderId = await findOrCreateDriveFolder(drive, AWARDS_FESTIVAL_ROOT_NAME, MAIN_DRIVE_FOLDER_ID);
  const festivalFolderId = existingFestivalFolderId
    ? existingFestivalFolderId
    : await findOrCreateDriveFolder(drive, festivalName, rootFolderId);
  const photosFolderId = await findOrCreateDriveFolder(drive, 'Photos', festivalFolderId);

  return {
    drive,
    accessToken,
    rootFolderId,
    festivalFolderId,
    photosFolderId,
  };
}

export async function setDriveFilePublicReader(fileId: string, allowedParentIds?: string[]) {
  const { drive } = await getAwardsDriveClient();
  const meta = await drive.files.get({
    fileId,
    fields: 'id, name, parents, webViewLink, webContentLink, thumbnailLink',
  });

  if (allowedParentIds) {
    const parents = Array.isArray(meta.data.parents) ? meta.data.parents : [];
    const isAllowed = parents.some((p: string) => allowedParentIds.includes(p));
    if (!isAllowed) {
      throw new Error('Forbidden: File does not belong to an Awards Festival folder');
    }
  }

  try {
    await drive.permissions.create({
      fileId,
      requestBody: { role: 'reader', type: 'anyone' },
    });
  } catch (err) {
    console.warn('Failed to set public reader permission on Drive file:', err);
  }
  return meta.data;
}
