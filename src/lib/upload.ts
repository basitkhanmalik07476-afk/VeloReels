import { auth } from './firebase.ts';

export const ALLOWED_PROFILE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_PROFILE_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export type ProfileImageKind = 'avatar' | 'cover';

export interface UploadedImageResult {
  mediaUrl: string;
  filename: string;
  key?: string;
  storage?: 'r2' | 'local';
  mimeType: string;
  size: number;
  duplicate: boolean;
}

export function validateProfileImageFile(file: File): string | null {
  if (!ALLOWED_PROFILE_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_PROFILE_IMAGE_TYPES)[number])) {
    return 'Please select a JPG, PNG, or WebP image.';
  }
  if (file.size <= 0) {
    return 'The selected image file is empty.';
  }
  if (file.size > MAX_PROFILE_IMAGE_BYTES) {
    return 'Image exceeds the 10 MB upload limit. Please choose a smaller file.';
  }
  return null;
}

async function getIdToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in again to upload images.');
  }
  return user.getIdToken();
}

/**
 * Validates upload metadata through the backend pre-upload contract, then uploads
 * the cropped image binary to Cloudflare R2 (or backend media gateway) with real
 * XMLHttpRequest progress reporting.
 */
export async function uploadProfileImage(
  blob: Blob,
  kind: ProfileImageKind,
  onProgress?: (pct: number) => void
): Promise<UploadedImageResult> {
  const mimeType =
    blob.type && ALLOWED_PROFILE_IMAGE_TYPES.includes(blob.type as (typeof ALLOWED_PROFILE_IMAGE_TYPES)[number])
      ? blob.type
      : 'image/jpeg';

  if (blob.size > MAX_PROFILE_IMAGE_BYTES) {
    throw new Error('Cropped image exceeds the 10 MB upload limit.');
  }

  onProgress?.(5);
  const token = await getIdToken();

  // 1. Pre-upload validation
  const metaRes = await fetch('/api/videos/upload-url', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      mediaType: kind,
      mimeType,
      fileSize: blob.size,
      durationSec: 0,
    }),
  });

  const meta = (await metaRes.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    uploadUrl?: string;
  };
  if (!metaRes.ok || !meta.ok) {
    throw new Error(meta.error || 'Image validation failed on server.');
  }

  onProgress?.(18);

  // 2. Append mediaType BEFORE file so storage key prefix applies cleanly
  const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
  const formData = new FormData();
  formData.append('mediaType', kind);
  formData.append('durationSec', '0');
  formData.append('file', blob, `${kind}_${Date.now()}.${ext}`);

  return new Promise<UploadedImageResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', meta.uploadUrl || '/api/media/upload');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = 18 + Math.round((ev.loaded / ev.total) * 78);
        onProgress?.(Math.min(pct, 96));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          ok?: boolean;
          error?: string;
          mediaUrl?: string;
          filename?: string;
          key?: string;
          storage?: 'r2' | 'local';
          mimeType?: string;
          size?: number;
          duplicate?: boolean;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.mediaUrl) {
          onProgress?.(100);
          resolve({
            mediaUrl: parsed.mediaUrl,
            filename: parsed.filename || parsed.mediaUrl.split('/').pop() || '',
            key: parsed.key,
            storage: parsed.storage,
            mimeType: parsed.mimeType || mimeType,
            size: parsed.size || blob.size,
            duplicate: Boolean(parsed.duplicate),
          });
        } else {
          reject(new Error(parsed.error || 'Image upload failed. Please try again.'));
        }
      } catch {
        reject(new Error('Unexpected server response during image upload.'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during upload. Check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Image upload was cancelled.'));
    xhr.send(formData);
  });
}

/**
 * Best-effort cleanup for a newly uploaded temporary asset or deleted post media.
 * Backend ownership checks ensure referenced or other users' assets are never deleted.
 */
export async function cleanupUnusedUpload(filenameOrKeyOrUrl: string): Promise<void> {
  if (!filenameOrKeyOrUrl) return;
  try {
    const token = await getIdToken();
    if (filenameOrKeyOrUrl.startsWith('http://') || filenameOrKeyOrUrl.startsWith('https://') || filenameOrKeyOrUrl.includes('/')) {
      await fetch('/api/media/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          target: filenameOrKeyOrUrl,
        }),
      });
      return;
    }
    await fetch(`/api/media/${encodeURIComponent(filenameOrKeyOrUrl)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Non-fatal cleanup failure
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ALLOWED_POST_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export const ALLOWED_POST_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg'] as const;
export const MAX_POST_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_POST_VIDEO_BYTES = 100 * 1024 * 1024;

function inferUploadMime(file: File | Blob): string {
  if (file.type && file.type.trim()) return file.type.toLowerCase().trim();
  if (file instanceof File && file.name) {
    const ext = file.name.toLowerCase().split('.').pop() || '';
    const map: Record<string, string> = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      mp4: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime',
      ogv: 'video/ogg',
      m4v: 'video/x-m4v',
    };
    if (map[ext]) return map[ext];
  }
  return 'image/jpeg';
}

export async function uploadGeneralMedia(
  file: File | Blob,
  mediaType: 'post' | 'photo' | 'story',
  onProgress?: (pct: number) => void
): Promise<UploadedImageResult> {
  const mimeType = inferUploadMime(file);
  const isVideo = mimeType.startsWith('video/');

  if (isVideo) {
    if (!ALLOWED_POST_VIDEO_TYPES.includes(mimeType as (typeof ALLOWED_POST_VIDEO_TYPES)[number])) {
      throw new Error('Videos must be MP4, WebM, MOV, or OGG format.');
    }
    if (file.size > MAX_POST_VIDEO_BYTES) {
      throw new Error('Video exceeds the 100 MB upload limit.');
    }
  } else {
    if (!ALLOWED_POST_IMAGE_TYPES.includes(mimeType as (typeof ALLOWED_POST_IMAGE_TYPES)[number])) {
      throw new Error('Images must be JPG, PNG, WebP, or GIF format.');
    }
    if (file.size > MAX_POST_IMAGE_BYTES) {
      throw new Error('Image exceeds the 10 MB upload limit.');
    }
  }

  onProgress?.(6);
  const token = await getIdToken();

  const metaRes = await fetch('/api/videos/upload-url', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      mediaType,
      mimeType,
      fileSize: file.size,
      durationSec: 0,
    }),
  });
  const meta = (await metaRes.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    uploadUrl?: string;
  };
  if (!metaRes.ok || !meta.ok) {
    throw new Error(meta.error || 'Media validation failed on server.');
  }

  onProgress?.(16);

  const fallbackName =
    file instanceof File && file.name
      ? file.name
      : `${mediaType}_${Date.now()}.${isVideo ? 'mp4' : 'jpg'}`;
  const formData = new FormData();
  formData.append('mediaType', mediaType);
  formData.append('durationSec', '0');
  formData.append('file', file, fallbackName);

  return new Promise<UploadedImageResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', meta.uploadUrl || '/api/media/upload');
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = 16 + Math.round((ev.loaded / ev.total) * 80);
        onProgress?.(Math.min(pct, 96));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText) as {
          ok?: boolean;
          error?: string;
          mediaUrl?: string;
          filename?: string;
          key?: string;
          storage?: 'r2' | 'local';
          mimeType?: string;
          size?: number;
          duplicate?: boolean;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.mediaUrl) {
          onProgress?.(100);
          resolve({
            mediaUrl: parsed.mediaUrl,
            filename: parsed.filename || parsed.mediaUrl.split('/').pop() || '',
            key: parsed.key,
            storage: parsed.storage,
            mimeType: parsed.mimeType || mimeType,
            size: parsed.size || file.size,
            duplicate: Boolean(parsed.duplicate),
          });
        } else {
          reject(new Error(parsed.error || 'Upload failed. Please try again.'));
        }
      } catch {
        reject(new Error('Unexpected server response during upload.'));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during upload. Check your connection and retry.'));
    xhr.onabort = () => reject(new Error('Upload was cancelled.'));
    xhr.send(formData);
  });
}
