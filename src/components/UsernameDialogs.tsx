import { AlertCircle, Calendar, CheckCircle2, Lock } from 'lucide-react';
import { formatDaysLabel, formatEligibleDate } from '../lib/username.ts';

interface ConfirmUsernameModalProps {
  open: boolean;
  newUsername: string;
  confirming?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmUsernameModal({
  open,
  newUsername,
  confirming = false,
  onCancel,
  onConfirm,
}: ConfirmUsernameModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0B1A16]/75 p-4 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-username-title"
      aria-describedby="confirm-username-desc"
      onClick={() => {
        if (!confirming) onCancel();
      }}
    >
      <div
        className="animate-modal-pop vr-shadow-modal w-full max-w-sm rounded-2xl border border-[#DCE5DF] bg-white p-6 text-[#17251F]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D6B76A]/45 bg-[#F5F0E4]">
          <AlertCircle className="h-5 w-5 text-[#9A782C]" />
        </div>
        <h3 id="confirm-username-title" className="mt-4 text-base font-semibold tracking-tight text-[#123C32]">
          Change Your Username?
        </h3>
        <p id="confirm-username-desc" className="mt-2 text-sm leading-relaxed text-[#68756E]">
          Your username will be updated to{' '}
          <span className="font-mono font-semibold text-[#123C32]">@{newUsername}</span>. After
          changing it, you can change your username again only after 30 days.
        </p>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={confirming}
            onClick={onCancel}
            className="min-h-[42px] flex-1 rounded-lg border border-[#DCE5DF] px-4 text-xs font-medium text-[#68756E] transition-colors hover:bg-[#EEF2EF] hover:text-[#123C32] disabled:opacity-40 sm:flex-none"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={confirming}
            onClick={onConfirm}
            className="min-h-[42px] flex-1 rounded-lg bg-[#123C32] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D] disabled:opacity-40 sm:flex-none"
          >
            {confirming ? 'Updating...' : 'Confirm Change'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface UsernameSuccessModalProps {
  open: boolean;
  newUsername: string;
  nextEligibleDate: Date | null;
  onDone: () => void;
}

export function UsernameSuccessModal({
  open,
  newUsername,
  nextEligibleDate,
  onDone,
}: UsernameSuccessModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0B1A16]/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="username-success-title"
      onClick={onDone}
    >
      <div
        className="animate-modal-pop vr-shadow-modal w-full max-w-sm rounded-2xl border border-[#DCE5DF] bg-white p-6 text-[#17251F]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#26845F]/35 bg-[#EAF2ED]">
          <CheckCircle2 className="h-5 w-5 text-[#26845F]" />
        </div>
        <h3 id="username-success-title" className="mt-4 text-base font-semibold tracking-tight text-[#123C32]">
          Username Updated Successfully!
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-[#68756E]">
          Your new username is{' '}
          <span className="font-mono font-semibold text-[#123C32]">@{newUsername}</span>. You can
          change it again after 30 days.
        </p>

        {nextEligibleDate && (
          <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-[#DCE5DF] bg-[#FAF9F5] px-3.5 py-2.5 text-xs">
            <Calendar className="h-4 w-4 shrink-0 text-[#9A782C]" />
            <div>
              <p className="text-[#68756E]">Next eligible change date</p>
              <p className="mt-0.5 font-semibold text-[#123C32]">
                {formatEligibleDate(nextEligibleDate)}
              </p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onDone}
          className="mt-6 min-h-[42px] w-full rounded-lg bg-[#123C32] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Done
        </button>
      </div>
    </div>
  );
}

interface UsernameCooldownModalProps {
  open: boolean;
  currentUsername: string;
  remainingDays: number;
  nextEligibleDate: Date | null;
  onClose: () => void;
}

export function UsernameCooldownModal({
  open,
  currentUsername,
  remainingDays,
  nextEligibleDate,
  onClose,
}: UsernameCooldownModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0B1A16]/75 p-4 backdrop-blur-sm"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="username-cooldown-title"
      aria-describedby="username-cooldown-desc"
      onClick={onClose}
    >
      <div
        className="animate-modal-pop vr-shadow-modal w-full max-w-sm rounded-2xl border border-[#DCE5DF] bg-white p-6 text-[#17251F]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#D6B76A]/40 bg-[#F5F0E4]">
          <Lock className="h-4 w-4 text-[#9A782C]" />
        </div>
        <h3 id="username-cooldown-title" className="mt-4 text-base font-semibold tracking-tight text-[#123C32]">
          Username Change Not Available
        </h3>
        <p id="username-cooldown-desc" className="mt-2 text-sm leading-relaxed text-[#68756E]">
          You recently changed your username. You can change it again after your 30-day waiting
          period.
        </p>

        <dl className="mt-4 space-y-2.5 rounded-lg border border-[#DCE5DF] bg-[#FAF9F5] p-3.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-[#68756E]">Current username</dt>
            <dd className="font-mono font-semibold text-[#123C32]">@{currentUsername}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-[#DCE5DF] pt-2.5">
            <dt className="text-[#68756E]">Remaining time</dt>
            <dd className="font-semibold text-[#9A782C]">{formatDaysLabel(remainingDays)}</dd>
          </div>
          {nextEligibleDate && (
            <div className="flex items-center justify-between gap-3 border-t border-[#DCE5DF] pt-2.5">
              <dt className="text-[#68756E]">Next available date</dt>
              <dd className="font-semibold text-[#123C32]">
                {formatEligibleDate(nextEligibleDate)}
              </dd>
            </div>
          )}
        </dl>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 min-h-[42px] w-full rounded-lg bg-[#123C32] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Got It
        </button>
      </div>
    </div>
  );
}
