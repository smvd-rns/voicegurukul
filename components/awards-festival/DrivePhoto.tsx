'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { extractFileId } from '@/lib/utils/google-drive';

interface DrivePhotoProps {
  url?: string | null;
  driveId?: string | null;
  alt: string;
  size?: number;
  className?: string;
}

export default function DrivePhoto({
  url,
  driveId,
  alt,
  size = 1200,
  className = '',
}: DrivePhotoProps) {
  const [attempt, setAttempt] = useState(0);

  const resolvedFileId = useMemo(
    () => driveId || extractFileId(url || '') || null,
    [driveId, url]
  );

  const sources = useMemo(() => {
    const list: string[] = [];
    if (resolvedFileId) {
      list.push(
        `https://lh3.googleusercontent.com/d/${resolvedFileId}=s${size}`,
        `https://lh3.googleusercontent.com/d/${resolvedFileId}=w${size}`,
        `https://drive.google.com/thumbnail?id=${resolvedFileId}&sz=w${size}`
      );
    }
    if (url && !list.includes(url)) {
      list.push(url);
    }
    return list;
  }, [resolvedFileId, url, size]);

  useEffect(() => {
    setAttempt(0);
  }, [url, driveId]);

  if (sources.length === 0) return null;

  const src = sources[Math.min(attempt, sources.length - 1)];

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (attempt < sources.length - 1) {
          setAttempt((prev) => prev + 1);
        }
      }}
      className={className}
    />
  );
}
