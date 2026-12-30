import { useEffect, useState } from 'react';
import { AtSign, Check, Loader2, X } from 'lucide-react';
import {
  changeOwnUsername,
  checkUsernameAvailability,
  UsernameChangeError,
} from '../lib/db.ts';
import {
  formatEligibleDate,
  validateUsernameInput,
} from '../lib/username.ts';
import type { PublicProfile } from '../types.ts';
import {
  ConfirmUsernameModal,
  UsernameCooldownModal,
  UsernameSuccessModal,
} from './UsernameDialogs.tsx';

interface UsernameSetupModalProps {
  open: boolean;
  profile: PublicProfile;
  onComplete: () => Promise<void>;
  onSkip: () => void;
}

/**
 * Optional onboarding dialog shown after a new account is created so the user
 * can choose a unique preferred username immediately. Skipping leaves the account
 * eligible for its first change later without starting the 30-day cooldown.
 */
export function UsernameSetupModal({
  open,
  profile,
  onComplete,
  onSkip,
}: UsernameSetupModalProps) {
  const [usernameInput, setUsernameInput] = useState(profile.username);
  const [checking, setChecking] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [isAvailable, setIsAvailable] = useState<boolean | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [successInfo, setSuccessInfo] = useState<{ username: string; nextDate: Date } | null>(null);
  const [cooldownInfo, setCooldownInfo] = useState<{
    currentUsername: string;
    remainingDays: number;
    nextDate: Date | null;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setUsernameInput(profile.username);
      setStatusError(null);
      setIsAvailable(null);
      setConfirmOpen(false);
      setSuccessInfo(null);
      setCooldownInfo(null);
    }
  }, [open, profile.username]);

  // Debounced live uniqueness & format validation
  useEffect(() => {
    if (!open) return;
    const raw = usernameInput.trim().replace(/^@+/, '');
    const normalized = raw.toLowerCase();

    if (!raw || normalized === profile.username.toLowerCase()) {
      setChecking(false);
      setStatusError(null);
      setIsAvailable(null);
      return;
    }

    const local = validateUsernameInput(raw);
    if (!local.valid) {
      setChecking(false);
      setStatusError(local.error || 'Invalid username.');
      setIsAvailable(false);
      return;
    }

    let cancelled = false;
    setChecking(true);
    setStatusError(null);
    const timer = window.setTimeout(async () => {
      const res = await checkUsernameAvailability(raw, profile.username);
      if (cancelled) return;
      setChecking(false);
      if (res.valid && res.available) {
        setIsAvailable(true);
        setStatusError(null);
      } else {
        setIsAvailable(false);
        setStatusError(res.error || 'Username is not available.');
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, usernameInput, profile.username]);

  if (!open) return null;

  const trimmedLower = usernameInput.trim().replace(/^@+/, '').toLowerCase();
  const isChanged = trimmedLower !== profile.username.toLowerCase();

  const handleContinue = async () => {
    if (!isChanged) {
      onSkip();
      return;
    }
    const local = validateUsernameInput(usernameInput);
    if (!local.valid) {
      setStatusError(local.error || 'Please choose a valid username.');
      setIsAvailable(false);
      return;
    }
    setChecking(true);
    const res = await checkUsernameAvailability(usernameInput, profile.username);
    setChecking(false);
    if (!res.valid || !res.available) {
      setStatusError(res.error || 'Username is not available.');
      setIsAvailable(false);
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmSave = async () => {
    setSaving(true);
    setStatusError(null);
    try {
      const result = await changeOwnUsername(profile.uid, usernameInput);
      setConfirmOpen(false);
      setSuccessInfo({
        username: result.username,
        nextDate: new Date(result.nextChangeAtMs),
      });
    } catch (err) {
      setConfirmOpen(false);
      if (err instanceof UsernameChangeError && err.code === 'COOLDOWN_ACTIVE') {
        setCooldownInfo({
          currentUsername: err.currentUsername || profile.username,
          remainingDays: err.remainingDays || 30,
          nextDate: err.nextEligibleDate || null,
        });
      } else {
        setStatusError(
          err instanceof Error ? err.message : 'Could not update username. Please try again.'
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {!successInfo && (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-[#0B1A16]/75 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="setup-username-title"
        >
          <div
            className="animate-view-in w-full max-w-md rounded-t-2xl border border-[#DCE5DF] bg-white p-6 text-[#17251F] shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="setup-username-title" className="text-lg font-semibold tracking-tight text-[#123C32]">
                  Choose Your Username
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#68756E]">
                  Pick a unique handle for your VeloReels profile. You can also skip and change it later.
                </p>
              </div>
              <button
                type="button"
                onClick={onSkip}
                aria-label="Skip username setup"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#DCE5DF] text-[#68756E] transition-colors hover:bg-[#EEF2EF] hover:text-[#123C32]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5">
              <label htmlFor="setup-username-input" className="text-xs font-medium text-[#68756E]">
                Username
              </label>
              <div className="relative mt-1.5 flex items-center">
                <AtSign className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#84928B]" />
                <input
                  id="setup-username-input"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={24}
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  placeholder="your_username"
                  className="w-full rounded-lg border border-[#DCE5DF] bg-[#F5F7F5] py-2.5 pl-9 pr-10 font-mono text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
                />
                {checking && (
                  <Loader2 className="absolute right-3 h-4 w-4 animate-spin text-[#1769E8]" />
                )}
                {!checking && isChanged && isAvailable && (
                  <Check className="absolute right-3 h-4 w-4 text-[#26845F]" />
                )}
              </div>

              {statusError ? (
                <p className="mt-1.5 text-xs text-[#C94A4A]">{statusError}</p>
              ) : isChanged && isAvailable ? (
                <p className="mt-1.5 text-xs text-[#26845F]">
                  @{trimmedLower} is available.
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-[#84928B]">
                  3–24 characters · Letters, numbers, and underscores only.
                </p>
              )}

              <p className="mt-3 rounded-lg border border-[#DCE5DF] bg-[#FAF9F5] px-3 py-2.5 text-xs leading-relaxed text-[#68756E]">
                You can change your username once every 30 days. Skipping keeps your handle unlocked until your first change.
              </p>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onSkip}
                disabled={saving}
                className="min-h-[42px] flex-1 rounded-lg border border-[#DCE5DF] px-4 text-xs font-medium text-[#68756E] transition-colors hover:bg-[#EEF2EF] hover:text-[#123C32] disabled:opacity-40 sm:flex-none"
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={() => void handleContinue()}
                disabled={saving || checking || (isChanged && Boolean(statusError))}
                className="min-h-[42px] flex-1 rounded-lg bg-[#123C32] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D] disabled:opacity-40 sm:flex-none"
              >
                {isChanged ? 'Save Username' : `Keep @${profile.username}`}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmUsernameModal
        open={confirmOpen}
        newUsername={trimmedLower}
        confirming={saving}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSave()}
      />

      <UsernameSuccessModal
        open={Boolean(successInfo)}
        newUsername={successInfo?.username || ''}
        nextEligibleDate={successInfo?.nextDate || null}
        onDone={() => {
          setSuccessInfo(null);
          void onComplete();
        }}
      />

      <UsernameCooldownModal
        open={Boolean(cooldownInfo)}
        currentUsername={cooldownInfo?.currentUsername || profile.username}
        remainingDays={cooldownInfo?.remainingDays || 30}
        nextEligibleDate={cooldownInfo?.nextDate || null}
        onClose={() => setCooldownInfo(null)}
      />

      {successInfo && (
        <span className="sr-only">
          Next eligible username change date: {formatEligibleDate(successInfo.nextDate)}
        </span>
      )}
    </>
  );
}
