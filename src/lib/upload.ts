import { auth } from './firebase.ts';

export const ALLOWED_PROFILE_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_PROFILE_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB

export type ProfileImageKind = 'avatar' | 'cover';

export type DirectUploadMediaType =
  | 'reel'
  | 'photo'
  | 'post'
  | 'avatar'
  | 'cover'
  | 'story'
  | 'voice'
  | 'community'
  | 'gift'
  | 'attachment';

export type DirectUploadStage =
  | 'preparing'
  | 'uploading'
  | 'processing'
  | 'verifying'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface UploadedImageResult {
  mediaUrl: string;
  filename: string;
  key?: string;
  storage?: 'r2' | 'local';
  mimeType: string;
  size: number;
  duplicate: boolean;
  verified: boolean;
  fileHash?: string;
}

export interface DirectUploadOptions {
  mediaType: DirectUploadMediaType;
  filename?: string;
  durationSec?: number;
  onProgress?: (pct: number) => void;
  onStage?: (stage: DirectUploadStage) => void;
  signal?: AbortSignal;
  maxRetries?: number;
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
    throw new Error('Please sign in again to upload media.');
  }
  return user.getIdToken();
}

function inferUploadMime(file: File | Blob, fallbackName?: string): string {
  if (file.type && file.type.trim()) return file.type.toLowerCase().trim();
  const name = fallbackName || (file instanceof File ? file.name : '');
  if (name) {
    const ext = name.toLowerCase().split('.').pop() || '';
    const map: Record<string, string> = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      gif: 'image/gif',
      heic: 'image/heic',
      heif: 'image/heif',
      mp4: 'video/mp4',
      webm: 'video/webm',
      mov: 'video/quicktime',
      ogv: 'video/ogg',
      '3gp': 'video/3gpp',
      m4v: 'video/x-m4v',
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg',
      m4a: 'audio/mp4',
      wav: 'audio/wav',
      aac: 'audio/aac',
      pdf: 'application/pdf',
      txt: 'text/plain',
      csv: 'text/csv',
      doc: 'application/msword',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xls: 'application/vnd.ms-excel',
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
    if (map[ext]) return map[ext];
  }
  return 'application/octet-stream';
}

async function computeQuickSha256(file: File | Blob): Promise<string> {
  // Only hash files <= 25 MB in browser to keep mobile memory footprint low
  if (file.size <= 0 || file.size > 25 * 1024 * 1024) return '';
  if (typeof crypto === 'undefined' || !crypto.subtle) return '';
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return '';
  }
}

function makeRetryError(message: string, noRetry = false): Error & { noRetry?: boolean } {
  const err = new Error(message) as Error & { noRetry?: boolean };
  if (noRetry) err.noRetry = true;
  return err;
}

function waitBackoff(attempt: number, signal?: AbortSignal): Promise<void> {
  const ms = Math.min(4000, 600 * Math.pow(2, attempt));
  return new Promise((resolve, reject) => {
    const id = window.setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        window.clearTimeout(id);
        reject(makeRetryError('Upload cancelled.', true));
      },
      { once: true }
    );
  });
}

function xhrPutToR2(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onLoaded: (loaded: number) => void,
  signal?: AbortSignal
): Promise<{ status: number; etag: string }> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(makeRetryError('Upload cancelled.', true));
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) onLoaded(ev.loaded);
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag') || '';
        resolve({ status: xhr.status, etag });
      } else {
        const noRetry = xhr.status >= 400 && xhr.status < 500 && xhr.status !== 408 && xhr.status !== 429;
        reject(makeRetryError(`Cloud storage upload rejected (HTTP ${xhr.status}).`, noRetry));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(
        makeRetryError(
          'Direct upload to Cloudflare R2 failed. Check your connection and verify your R2 bucket CORS policy allows PUT from this domain (and exposes ETag).'
        )
      );
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(makeRetryError('Upload cancelled.', true));
    };

    xhr.send(body);
  });
}

function xhrPostProxy(
  uploadUrl: string,
  file: File | Blob,
  filename: string,
  mediaType: string,
  durationSec: number,
  token: string,
  onProgress: (pct: number) => void,
  signal?: AbortSignal
): Promise<UploadedImageResult> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(makeRetryError('Upload cancelled.', true));
      return;
    }
    const formData = new FormData();
    formData.append('mediaType', mediaType);
    formData.append('durationSec', String(durationSec || 0));
    formData.append('file', file, filename);

    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    xhr.open('POST', uploadUrl);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(94, 12 + Math.round((ev.loaded / ev.total) * 82)));
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          ok?: boolean;
          error?: string;
          mediaUrl?: string;
          filename?: string;
          key?: string;
          storage?: 'r2' | 'local';
          mimeType?: string;
          size?: number;
          duplicate?: boolean;
          verified?: boolean;
          fileHash?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.mediaUrl && parsed.verified !== false) {
          resolve({
            mediaUrl: parsed.mediaUrl,
            filename: parsed.filename || parsed.mediaUrl.split('/').pop() || filename,
            key: parsed.key,
            storage: parsed.storage,
            mimeType: parsed.mimeType || inferUploadMime(file, filename),
            size: parsed.size || file.size,
            duplicate: Boolean(parsed.duplicate),
            verified: true,
            fileHash: parsed.fileHash,
          });
        } else {
          const noRetry = xhr.status >= 400 && xhr.status < 500;
          reject(makeRetryError(parsed.error || `Upload failed (HTTP ${xhr.status}).`, noRetry));
        }
      } catch {
        reject(makeRetryError('Unexpected server response during upload.'));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(makeRetryError('Network error during upload. Check your connection and retry.'));
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(makeRetryError('Upload cancelled.', true));
    };

    xhr.send(formData);
  });
}

async function uploadMultipartToR2(
  file: File | Blob,
  mimeType: string,
  filename: string,
  fileHash: string,
  token: string,
  options: DirectUploadOptions
): Promise<UploadedImageResult> {
  const { mediaType, durationSec = 0, onProgress, onStage, signal, maxRetries = 2 } = options;

  // 1. Initialize multipart session
  const initRes = await fetch('/api/media/multipart/init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      mediaType,
      mimeType,
      fileSize: file.size,
      filename,
      durationSec,
      fileHash,
    }),
    signal,
  });
  const initData = (await initRes.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    uploadId?: string;
    key?: string;
    partSize?: number;
    totalParts?: number;
  };
  if (!initRes.ok || !initData.ok || !initData.uploadId || !initData.key || !initData.partSize || !initData.totalParts) {
    throw makeRetryError(initData.error || 'Could not initiate large video upload.', true);
  }

  const { uploadId, key, partSize, totalParts } = initData;
  const completedParts: Array<{ partNumber: number; etag: string }> = [];
  const loadedByPart = new Array<number>(totalParts).fill(0);

  const reportAggregate = () => {
    const sum = loadedByPart.reduce((a, b) => a + b, 0);
    const pct = 8 + Math.round((sum / Math.max(1, file.size)) * 80);
    onProgress?.(Math.min(88, pct));
  };

  try {
    onStage?.('uploading');

    // Sign parts in batches of up to 20 and upload with 2-way concurrency
    const allPartNumbers = Array.from({ length: totalParts }, (_, i) => i + 1);
    const signedUrlMap = new Map<number, string>();
    for (let i = 0; i < allPartNumbers.length; i += 20) {
      const batch = allPartNumbers.slice(i, i + 20);
      const signRes = await fetch('/api/media/multipart/sign-parts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ key, uploadId, partNumbers: batch }),
        signal,
      });
      const signData = (await signRes.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        parts?: Array<{ partNumber: number; url: string }>;
      };
      if (!signRes.ok || !signData.ok || !signData.parts) {
        throw makeRetryError(signData.error || 'Could not sign upload chunks.');
      }
      for (const p of signData.parts) {
        signedUrlMap.set(p.partNumber, p.url);
      }
    }

    let nextIdx = 0;
    const worker = async () => {
      while (nextIdx < totalParts) {
        const partIndex = nextIdx++;
        const partNumber = partIndex + 1;
        const start = partIndex * partSize;
        const end = Math.min(start + partSize, file.size);
        const chunk = file.slice(start, end);
        const partUrl = signedUrlMap.get(partNumber);
        if (!partUrl) throw makeRetryError(`Missing signed URL for chunk ${partNumber}.`);

        let etag = '';
        let lastErr: Error | null = null;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          if (signal?.aborted) throw makeRetryError('Upload cancelled.', true);
          try {
            const res = await xhrPutToR2(
              partUrl,
              chunk,
              {},
              (loaded) => {
                loadedByPart[partIndex] = loaded;
                reportAggregate();
              },
              signal
            );
            etag = res.etag;
            if (!etag) {
              throw makeRetryError(
                'Cloudflare R2 did not expose the ETag response header. Add "ExposeHeaders": ["ETag"] to your R2 bucket CORS policy.',
                true
              );
            }
            break;
          } catch (err) {
            lastErr = err instanceof Error ? err : new Error('Chunk upload failed.');
            if ((lastErr as Error & { noRetry?: boolean }).noRetry || attempt === maxRetries) {
              throw lastErr;
            }
            loadedByPart[partIndex] = 0;
            reportAggregate();
            await waitBackoff(attempt, signal);
          }
        }
        loadedByPart[partIndex] = chunk.size;
        reportAggregate();
        completedParts.push({ partNumber, etag });
      }
    };

    await Promise.all([worker(), worker()]);

    // 2. Finalize multipart assembly on server & verify final object via R2 HeadObject
    onStage?.('processing');
    onProgress?.(92);

    const completeRes = await fetch('/api/media/multipart/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        key,
        uploadId,
        mediaType,
        expectedMime: mimeType,
        expectedSize: file.size,
        fileHash,
        parts: completedParts,
      }),
      signal,
    });
    const completeData = (await completeRes.json().catch(() => ({}))) as {
      ok?: boolean;
      verified?: boolean;
      error?: string;
      mediaUrl?: string;
      filename?: string;
      key?: string;
      storage?: 'r2' | 'local';
      mimeType?: string;
      size?: number;
      fileHash?: string;
    };
    if (!completeRes.ok || !completeData.ok || !completeData.verified || !completeData.mediaUrl) {
      throw makeRetryError(completeData.error || 'Could not finalize and verify large video upload.', true);
    }

    onStage?.('done');
    onProgress?.(100);
    return {
      mediaUrl: completeData.mediaUrl,
      filename: completeData.filename || key.split('/').pop() || filename,
      key: completeData.key || key,
      storage: 'r2',
      mimeType: completeData.mimeType || mimeType,
      size: completeData.size || file.size,
      duplicate: false,
      verified: true,
      fileHash: completeData.fileHash || fileHash || undefined,
    };
  } catch (err) {
    // Always abort abandoned/failed multipart upload so no orphan chunks remain in R2
    void fetch('/api/media/multipart/abort', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ key, uploadId }),
    }).catch(() => undefined);
    throw err;
  }
}

/**
 * Production-ready Direct Browser-to-Cloudflare R2 upload engine.
 * - Uses presigned single-PUT for files <= 8 MB (bypasses Vercel 4.5 MB body limit).
 * - Uses true S3/R2 Multipart upload for files > 8 MB with chunk retry & abort cleanup.
 * - Verifies every uploaded object via server-side HeadObject before resolving.
 * - Falls back to local Express proxy ONLY when R2 is not configured on the server.
 */
export async function uploadMediaDirect(
  file: File | Blob,
  options: DirectUploadOptions
): Promise<UploadedImageResult> {
  const { mediaType, durationSec = 0, onProgress, onStage, signal, maxRetries = 2 } = options;
  const filename =
    options.filename ||
    (file instanceof File && file.name
      ? file.name
      : `${mediaType}_${Date.now()}.bin`);
  const mimeType = inferUploadMime(file, filename);

  if (file.size <= 0) {
    onStage?.('failed');
    throw makeRetryError('Selected file is empty.', true);
  }

  onStage?.('preparing');
  onProgress?.(3);

  try {
    const token = await getIdToken();
    const fileHash = await computeQuickSha256(file);
    onProgress?.(6);

    const presignRes = await fetch('/api/media/presign', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        mediaType,
        mimeType,
        fileSize: file.size,
        filename,
        durationSec,
        fileHash,
      }),
      signal,
    });
    const presign = (await presignRes.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      mode?: 'presigned_put' | 'multipart' | 'duplicate' | 'proxy';
      uploadUrl?: string;
      headers?: Record<string, string>;
      key?: string;
      filename?: string;
      mediaUrl?: string;
      mimeType?: string;
      size?: number;
      storage?: 'r2' | 'local';
      verified?: boolean;
      fileHash?: string;
    };
    if (!presignRes.ok || !presign.ok) {
      throw makeRetryError(presign.error || 'Upload validation failed on server.', true);
    }

    // Fast path: verified per-owner duplicate already in R2
    if (presign.mode === 'duplicate' && presign.verified && presign.mediaUrl) {
      onStage?.('done');
      onProgress?.(100);
      return {
        mediaUrl: presign.mediaUrl,
        filename: presign.filename || presign.mediaUrl.split('/').pop() || filename,
        key: presign.key,
        storage: 'r2',
        mimeType: presign.mimeType || mimeType,
        size: presign.size || file.size,
        duplicate: true,
        verified: true,
        fileHash: presign.fileHash || fileHash || undefined,
      };
    }

    // Large file path: true R2 Multipart upload
    if (presign.mode === 'multipart') {
      return await uploadMultipartToR2(
        file,
        presign.mimeType || mimeType,
        filename,
        fileHash,
        token,
        options
      );
    }

    // Local dev fallback when R2 is not configured
    if (presign.mode === 'proxy') {
      onStage?.('uploading');
      let lastErr: Error | null = null;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          const result = await xhrPostProxy(
            presign.uploadUrl || '/api/media/upload',
            file,
            filename,
            mediaType,
            durationSec,
            token,
            (pct) => onProgress?.(pct),
            signal
          );
          onStage?.('done');
          onProgress?.(100);
          return result;
        } catch (err) {
          lastErr = err instanceof Error ? err : new Error('Upload failed.');
          if ((lastErr as Error & { noRetry?: boolean }).noRetry || attempt === maxRetries) {
            throw lastErr;
          }
          await waitBackoff(attempt, signal);
        }
      }
      throw lastErr || makeRetryError('Upload failed.');
    }

    // Standard direct browser-to-R2 single-PUT
    if (presign.mode !== 'presigned_put' || !presign.uploadUrl || !presign.key) {
      throw makeRetryError('Server did not return a valid cloud upload URL.');
    }

    const effectiveMime = presign.mimeType || mimeType;
    const putHeaders = presign.headers || { 'Content-Type': effectiveMime };
    onStage?.('uploading');
    onProgress?.(10);

    let putSucceeded = false;
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) throw makeRetryError('Upload cancelled.', true);
      try {
        await xhrPutToR2(
          presign.uploadUrl,
          file,
          putHeaders,
          (loaded) => {
            const pct = 10 + Math.round((loaded / Math.max(1, file.size)) * 78);
            onProgress?.(Math.min(88, pct));
          },
          signal
        );
        putSucceeded = true;
        break;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error('Direct upload failed.');
        if ((lastErr as Error & { noRetry?: boolean }).noRetry || attempt === maxRetries) {
          throw lastErr;
        }
        await waitBackoff(attempt, signal);
      }
    }

    if (!putSucceeded) {
      throw lastErr || makeRetryError('Direct upload failed.');
    }

    // Mandatory server-side HeadObject verification before returning success
    onStage?.('verifying');
    onProgress?.(92);

    const completeRes = await fetch('/api/media/complete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        key: presign.key,
        mediaType,
        expectedMime: effectiveMime,
        expectedSize: file.size,
        fileHash,
      }),
      signal,
    });
    const completeData = (await completeRes.json().catch(() => ({}))) as {
      ok?: boolean;
      verified?: boolean;
      error?: string;
      mediaUrl?: string;
      filename?: string;
      key?: string;
      mimeType?: string;
      size?: number;
      fileHash?: string;
    };
    if (!completeRes.ok || !completeData.ok || !completeData.verified || !completeData.mediaUrl) {
      // Best-effort cleanup of unverified object
      void cleanupUnusedUpload(presign.key);
      throw makeRetryError(completeData.error || 'Uploaded object failed server verification.', true);
    }

    onStage?.('done');
    onProgress?.(100);
    return {
      mediaUrl: completeData.mediaUrl,
      filename: completeData.filename || presign.filename || filename,
      key: completeData.key || presign.key,
      storage: 'r2',
      mimeType: completeData.mimeType || effectiveMime,
      size: completeData.size || file.size,
      duplicate: false,
      verified: true,
      fileHash: completeData.fileHash || fileHash || undefined,
    };
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.message === 'Upload cancelled.')) {
      onStage?.('cancelled');
    } else {
      onStage?.('failed');
    }
    throw err;
  }
}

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

  const ext = mimeType === 'image/webp' ? 'webp' : mimeType === 'image/png' ? 'png' : 'jpg';
  return uploadMediaDirect(blob, {
    mediaType: kind,
    filename: `${kind}_${Date.now()}.${ext}`,
    onProgress,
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
    if (
      filenameOrKeyOrUrl.startsWith('http://') ||
      filenameOrKeyOrUrl.startsWith('https://') ||
      filenameOrKeyOrUrl.includes('/')
    ) {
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

export async function uploadGeneralMedia(
  file: File | Blob,
  mediaType: 'post' | 'photo' | 'story',
  onProgress?: (pct: number) => void,
  options?: { onStage?: (stage: DirectUploadStage) => void; signal?: AbortSignal }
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

  const fallbackName =
    file instanceof File && file.name
      ? file.name
      : `${mediaType}_${Date.now()}.${isVideo ? 'mp4' : 'jpg'}`;

  return uploadMediaDirect(file, {
    mediaType,
    filename: fallbackName,
    onProgress,
    onStage: options?.onStage,
    signal: options?.signal,
  });
}
