import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import type { ProfileImageKind } from '../lib/upload.ts';

interface ImageCropModalProps {
  imageSrc: string;
  kind: ProfileImageKind;
  onCancel: () => void;
  onConfirm: (blob: Blob, previewUrl: string) => void;
}

const OUTPUT_CONFIG: Record<ProfileImageKind, { width: number; height: number; aspect: number; label: string }> = {
  avatar: { width: 512, height: 512, aspect: 1, label: 'Crop profile photo' },
  cover: { width: 1280, height: 720, aspect: 16 / 9, label: 'Crop cover image' },
};

/**
 * Interactive monochrome crop editor supporting drag-to-reposition, zoom slider,
 * keyboard pan arrows, and optimized WebP/JPEG canvas export.
 */
export function ImageCropModal({ imageSrc, kind, onCancel, onConfirm }: ImageCropModalProps) {
  const cfg = OUTPUT_CONFIG[kind];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; startX: number; startY: number; originX: number; originY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  const [natSize, setNatSize] = useState<{ w: number; h: number } | null>(null);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number }>({ w: 320, h: 320 / cfg.aspect });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Measure crop viewport cleanly on mount & resize
  useEffect(() => {
    const updateFrame = () => {
      const el = containerRef.current;
      if (!el) return;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) setFrameSize({ w, h });
    };
    updateFrame();
    window.addEventListener('resize', updateFrame);
    return () => window.removeEventListener('resize', updateFrame);
  }, []);

  // Compute minimum scale so the image always covers the entire crop frame with zero gaps
  const baseScale = natSize
    ? Math.max(frameSize.w / natSize.w, frameSize.h / natSize.h)
    : 1;
  const effectiveScale = baseScale * zoom;

  const clampOffset = useCallback(
    (x: number, y: number, targetZoom: number) => {
      if (!natSize) return { x: 0, y: 0 };
      const scale = Math.max(frameSize.w / natSize.w, frameSize.h / natSize.h) * targetZoom;
      const drawnW = natSize.w * scale;
      const drawnH = natSize.h * scale;
      const maxX = Math.max(0, (drawnW - frameSize.w) / 2);
      const maxY = Math.max(0, (drawnH - frameSize.h) / 2);
      return {
        x: Math.min(maxX, Math.max(-maxX, x)),
        y: Math.min(maxY, Math.max(-maxY, y)),
      };
    },
    [natSize, frameSize]
  );

  // Re-clamp whenever zoom or frame changes
  useEffect(() => {
    setOffset((prev) => clampOffset(prev.x, prev.y, zoom));
  }, [zoom, clampOffset]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!natSize) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    setOffset(clampOffset(dragStateRef.current.originX + dx, dragStateRef.current.originY + dy, zoom));
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 14;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setOffset((o) => clampOffset(o.x - step, o.y, zoom));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setOffset((o) => clampOffset(o.x + step, o.y, zoom));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setOffset((o) => clampOffset(o.x, o.y - step, zoom));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOffset((o) => clampOffset(o.x, o.y + step, zoom));
    }
  };

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handleConfirm = async () => {
    const img = imgRef.current;
    if (!img || !natSize) return;
    setExporting(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = cfg.width;
      canvas.height = cfg.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not initialize image canvas.');

      // Map visible crop frame rectangle back to source image pixel coordinates
      const drawnW = natSize.w * effectiveScale;
      const drawnH = natSize.h * effectiveScale;
      const imgLeft = frameSize.w / 2 - drawnW / 2 + offset.x;
      const imgTop = frameSize.h / 2 - drawnH / 2 + offset.y;

      const srcX = Math.max(0, -imgLeft / effectiveScale);
      const srcY = Math.max(0, -imgTop / effectiveScale);
      const srcW = Math.min(natSize.w - srcX, frameSize.w / effectiveScale);
      const srcH = Math.min(natSize.h - srcY, frameSize.h / effectiveScale);

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, cfg.width, cfg.height);

      // Prefer optimized WebP; fall back cleanly to JPEG
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => {
            if (b) {
              resolve(b);
            } else {
              canvas.toBlob(
                (fallback) => (fallback ? resolve(fallback) : reject(new Error('Export failed.'))),
                'image/jpeg',
                0.88
              );
            }
          },
          'image/webp',
          0.86
        );
      });

      const previewUrl = URL.createObjectURL(blob);
      onConfirm(blob, previewUrl);
    } catch {
      setLoadError('Could not process this image. Please try another file.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col justify-end bg-[#0B1A16]/80 backdrop-blur-sm sm:items-center sm:justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={cfg.label}
    >
      <div className="animate-modal-pop vr-shadow-modal flex max-h-[96vh] w-full flex-col overflow-hidden border border-[#244438] bg-[#12221B]/90 text-[#F0FDF4] sm:max-w-lg sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#244438] px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold tracking-tight text-[#F8FAFC]">{cfg.label}</h3>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              {kind === 'avatar' ? '1:1 square · drag to reposition' : '16:9 banner · drag to reposition'}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel crop"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] transition-colors hover:bg-[#162821] hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Crop Viewport */}
        <div className="flex flex-1 flex-col items-center justify-center bg-[#0B1A16] px-4 py-6 sm:px-6">
          {loadError ? (
            <div className="py-10 text-center">
              <p className="text-sm text-[#F28B8B]">{loadError}</p>
            </div>
          ) : (
            <div
              ref={containerRef}
              tabIndex={0}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onKeyDown={handleKeyDown}
              aria-label="Image crop area. Drag or use arrow keys to reposition."
              className={`relative w-full cursor-grab select-none overflow-hidden touch-none border border-[#2C5B4D] bg-black active:cursor-grabbing focus:outline-none focus:ring-2 focus:ring-[#10B981]/40 ${
 kind === 'avatar' ? 'max-w-[300px] aspect-square rounded-xl' : 'aspect-video rounded-xl'
 }`}
            >
              {imageSrc?.trim() && (
                <img
                  ref={imgRef}
                  src={imageSrc.trim()}
                  alt="Crop preview"
                  draggable={false}
                onLoad={(e) => {
                  const target = e.currentTarget;
                  if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                    setNatSize({ w: target.naturalWidth, h: target.naturalHeight });
                    const el = containerRef.current;
                    if (el && el.clientWidth > 0 && el.clientHeight > 0) {
                      setFrameSize({ w: el.clientWidth, h: el.clientHeight });
                    }
                  }
                }}
                onError={() => setLoadError('Could not load the selected image.')}
                className="pointer-events-none absolute left-1/2 top-1/2 max-w-none select-none"
                style={{
                  width: natSize ? `${natSize.w * effectiveScale}px` : '100%',
                  height: natSize ? `${natSize.h * effectiveScale}px` : '100%',
                  transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                  opacity: natSize ? 1 : 0,
                }}
              />
              )}

              {/* Subtle crop guide overlay */}
              {kind === 'avatar' ? (
                <div
                  className="pointer-events-none absolute inset-0 rounded-full border border-[#D4AF37]/85"
                  style={{ boxShadow: '0 0 0 9999px rgba(11, 26, 22, 0.62)' }}
                />
              ) : (
                <div className="pointer-events-none absolute inset-0">
                  <div className="absolute inset-x-0 top-1/3 h-px bg-white/20" />
                  <div className="absolute inset-x-0 top-2/3 h-px bg-white/20" />
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/20" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/20" />
                </div>
              )}
            </div>
          )}

          {/* Zoom Controls */}
          {!loadError && (
            <div className="mt-5 flex w-full max-w-xs items-center gap-3">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.15).toFixed(2))))}
                aria-label="Zoom out"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#2C5B4D] text-[#D8EAE0] transition-colors hover:bg-[#17322A] hover:text-white"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <input
                type="range"
                min={1}
                max={3}
                step={0.02}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                aria-label="Zoom level"
                className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-[#2C5B4D] accent-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
                aria-label="Zoom in"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#2C5B4D] text-[#D8EAE0] transition-colors hover:bg-[#17322A] hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleReset}
                aria-label="Reset crop"
                title="Reset"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#2C5B4D] text-[#D8EAE0] transition-colors hover:bg-[#17322A] hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2.5 border-t border-[#244438] bg-[#14271F]/88 px-5 py-4">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] rounded-lg border border-[#244438] px-5 text-xs font-medium text-[#94A3B8] transition-colors hover:bg-[#162821] hover:text-[#F8FAFC]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={!natSize || exporting || Boolean(loadError)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#064E3B] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B] disabled:opacity-45"
          >
            <Check className="h-3.5 w-3.5" />
            {exporting ? 'Processing...' : 'Confirm crop'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface CameraCaptureModalProps {
  kind: ProfileImageKind;
  onCancel: () => void;
  onCapture: (dataUrl: string) => void;
}

/**
 * In-app camera capture modal (works across Android Chrome and desktop webcams)
 * that feeds the captured photo straight into the crop editor.
 */
export function CameraCaptureModal({ kind, onCancel, onCapture }: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(
    kind === 'avatar' ? 'user' : 'environment'
  );
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function start() {
      stopStream();
      setReady(false);
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera capture is not supported in this browser. Please upload from your gallery instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setReady(true);
      } catch {
        setError('Camera permission denied or unavailable. Allow camera access or choose a photo from your gallery.');
      }
    }
    void start();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [facingMode, stopStream]);

  const handleSnap = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopStream();
    onCapture(dataUrl);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col justify-end bg-[#0B1A16]/85 backdrop-blur-sm sm:items-center sm:justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Take photo"
    >
      <div className="animate-modal-pop vr-shadow-modal flex w-full flex-col overflow-hidden border border-[#244438] bg-[#12221B]/90 text-[#F0FDF4] sm:max-w-lg sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#244438] px-5 py-4">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">
            {kind === 'avatar' ? 'Take profile photo' : 'Take cover photo'}
          </h3>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onCancel();
            }}
            aria-label="Close camera"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] hover:bg-[#162821] hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="relative flex aspect-[4/3] w-full items-center justify-center bg-[#0B1A16]">
          {error ? (
            <p className="max-w-xs px-6 text-center text-xs leading-relaxed text-[#D8EAE0]">{error}</p>
          ) : (
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className={`h-full w-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
            />
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#244438] bg-[#14271F]/88 px-5 py-4">
          <button
            type="button"
            onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#244438] px-4 text-xs font-medium text-[#F0FDF4] hover:bg-[#162821]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Flip
          </button>
          <button
            type="button"
            onClick={handleSnap}
            disabled={!ready || Boolean(error)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#064E3B] px-6 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B] disabled:opacity-40"
          >
            <Camera className="h-4 w-4" />
            Capture
          </button>
        </div>
      </div>
    </div>
  );
}
