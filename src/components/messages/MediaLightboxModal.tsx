import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react';
import { buildDownloadUrl } from '../../lib/messagingDb.ts';

export interface LightboxItem {
  url: string;
  type: 'image' | 'video';
  name?: string;
  caption?: string;
}

interface MediaLightboxModalProps {
  items: LightboxItem[];
  index: number;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}

export function MediaLightboxModal({
  items,
  index,
  onChangeIndex,
  onClose,
}: MediaLightboxModalProps) {
  const item = items[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft' && index > 0) onChangeIndex(index - 1);
      if (e.key === 'ArrowRight' && index < items.length - 1) onChangeIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, items.length, onChangeIndex, onClose]);

  if (!item) return null;

  const downloadUrl = buildDownloadUrl(item.url);

  return (
    <div
      className="fixed inset-0 z-[120] flex flex-col bg-black/95 text-[#F8FAFC] backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Media preview"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-[#0B1411]/85 px-4 py-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[#F8FAFC]">
            {item.name || (item.type === 'video' ? 'Shared video' : 'Shared photo')}
          </p>
          {items.length > 1 && (
            <p className="text-[11px] text-[#94A3B8]">
              {index + 1} of {items.length}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href={downloadUrl}
            download={item.name || undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#10B981]/40 bg-[#064E3B] px-3.5 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-[#10B981] hover:text-[#022C22]"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Download</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Media Stage */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center p-3 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {items.length > 1 && index > 0 && (
          <button
            type="button"
            onClick={() => onChangeIndex(index - 1)}
            aria-label="Previous media"
            className="absolute left-3 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        {item.type === 'video' ? (
          <video
            key={item.url}
            src={item.url}
            controls
            autoPlay
            playsInline
            className="max-h-full max-w-full rounded-xl bg-black shadow-2xl"
          />
        ) : (
          <img
            key={item.url}
            src={item.url}
            alt={item.name || 'Shared photo'}
            className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
          />
        )}

        {items.length > 1 && index < items.length - 1 && (
          <button
            type="button"
            onClick={() => onChangeIndex(index + 1)}
            aria-label="Next media"
            className="absolute right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/60 text-white hover:bg-black/80"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Optional caption bar */}
      {item.caption && (
        <div
          className="shrink-0 border-t border-white/10 bg-[#0B1411]/85 px-4 py-3 text-center text-xs text-[#E2E8F0] [overflow-wrap:anywhere]"
          onClick={(e) => e.stopPropagation()}
        >
          {item.caption}
        </div>
      )}
    </div>
  );
}
