import { AlertTriangle, X } from 'lucide-react';
import { ModalPortal } from '../ModalPortal.tsx';

interface MessengerConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'danger' | 'primary' | 'gold';
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}

export function MessengerConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onClose,
}: MessengerConfirmDialogProps) {
  const btnClass =
    tone === 'danger'
      ? 'bg-rose-600 text-white hover:bg-rose-500'
      : tone === 'gold'
      ? 'bg-[#D4AF37] text-[#022C22] hover:bg-[#E2C258]'
      : 'bg-[#10B981] text-[#022C22] hover:bg-[#34D399]';

  return (
    <ModalPortal
      open={open}
      onClose={busy ? () => {} : onClose}
      ariaLabel={title}
      align="center"
      zIndexClass="z-[130]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-pop w-full max-w-sm overflow-hidden rounded-2xl border border-[#10B981]/25 bg-[#12221B] text-[#F8FAFC] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                tone === 'danger'
                  ? 'bg-rose-500/15 text-rose-400'
                  : 'bg-[#10B981]/15 text-[#10B981]'
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
            </span>
            <h3 className="truncate font-display text-sm font-bold text-[#F8FAFC]">{title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close confirmation dialog"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#94A3B8] transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="px-5 py-4 text-xs leading-relaxed text-[#94A3B8] [overflow-wrap:anywhere]">
          {description}
        </p>

        <div className="flex items-center justify-end gap-2 border-t border-white/10 bg-[#0B1411]/60 px-5 py-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${btnClass}`}
          >
            {busy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
