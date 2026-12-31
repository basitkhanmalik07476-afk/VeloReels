import { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { ModalPortal } from '../ModalPortal.tsx';
import { submitReport } from '../../lib/messagingDb.ts';

const REASONS = [
  'Spam or scam',
  'Harassment or bullying',
  'Hate speech or abuse',
  'Inappropriate content',
  'Impersonation',
  'Other safety concern',
];

interface MessengerReportModalProps {
  open: boolean;
  reporterUid: string;
  targetType: 'user' | 'message';
  targetId: string;
  targetLabel: string;
  onClose: () => void;
  onSubmitted: () => void;
}

export function MessengerReportModal({
  open,
  reporterUid,
  targetType,
  targetId,
  targetLabel,
  onClose,
  onSubmitted,
}: MessengerReportModalProps) {
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetId || busy) return;
    setBusy(true);
    try {
      await submitReport({
        reporterUid,
        targetType: targetType === 'message' ? 'user' : 'user',
        targetId,
        reason,
        details: `[${targetType}] ${details}`.trim().slice(0, 400),
      });
      setDetails('');
      onSubmitted();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalPortal
      open={open}
      onClose={busy ? () => {} : onClose}
      ariaLabel={`Report ${targetLabel}`}
      align="center"
      zIndexClass="z-[130]"
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-pop w-full max-w-sm overflow-hidden rounded-2xl border border-[#10B981]/25 bg-[#12221B] text-[#F8FAFC] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/10 bg-[#064E3B]/60 px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Flag className="h-4 w-4 shrink-0 text-amber-300" />
            <h3 className="truncate font-display text-sm font-bold">Report {targetLabel}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close report modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#94A3B8] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Reason
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-[#0B1411] px-3 py-2.5 text-xs text-[#F8FAFC] focus:border-[#10B981] focus:outline-none"
            >
              {REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Details (optional)
            </label>
            <textarea
              rows={3}
              maxLength={350}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Tell our safety team what happened..."
              className="w-full resize-none rounded-xl border border-white/10 bg-[#0B1411] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8] focus:border-[#10B981] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/10 bg-[#0B1411]/60 px-5 py-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-white/15 px-3.5 py-2 text-xs font-semibold text-[#F8FAFC] hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-[#022C22] hover:bg-amber-300 disabled:opacity-50"
          >
            {busy ? 'Submitting...' : 'Submit Report'}
          </button>
        </div>
      </form>
    </ModalPortal>
  );
}
