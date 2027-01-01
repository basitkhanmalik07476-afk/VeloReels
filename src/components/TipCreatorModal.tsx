import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Film,
  Loader2,
  Sparkles,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  CoinTipError,
  MAX_TIP_COINS,
  MIN_TIP_COINS,
  sendCoinTip,
} from '../lib/db.ts';
import type { Post } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { ModalPortal } from './ModalPortal.tsx';

const TIP_PRESETS = [5, 10, 25, 50, 100, 250] as const;

interface TipCreatorModalProps {
  open: boolean;
  onClose: () => void;
  post: Post | null;
  onOpenAuth: () => void;
  onOpenRewards?: () => void;
  onTipped?: (result: {
    postId: string;
    amount: number;
    newSenderBalance: number;
    tipsCount: number;
    tipsTotalCoins: number;
  }) => void;
}

export function TipCreatorModal({
  open,
  onClose,
  post,
  onOpenAuth,
  onOpenRewards,
  onTipped,
}: TipCreatorModalProps) {
  const { profile, wallet, refreshWallet } = useAuth();

  const [selectedPreset, setSelectedPreset] = useState<number | null>(10);
  const [customAmount, setCustomAmount] = useState('10');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{
    amount: number;
    newSenderBalance: number;
    recipientUsername: string;
  } | null>(null);

  const availableCoins = Math.max(0, Math.floor(wallet?.availableCoins || 0));

  useEffect(() => {
    if (open) {
      const defaultPreset =
        TIP_PRESETS.find((v) => v <= availableCoins && v === 10) ??
        TIP_PRESETS.find((v) => v <= availableCoins) ??
        10;
      setSelectedPreset(defaultPreset);
      setCustomAmount(String(defaultPreset));
      setMessage('');
      setError(null);
      setSuccess(null);
      setSubmitting(false);
    }
  }, [open, post?.id, availableCoins]);

  if (!post) return null;

  const parsedAmount = Math.floor(Number(customAmount));
  const isAmountValid =
    customAmount.trim() !== '' &&
    Number.isFinite(parsedAmount) &&
    parsedAmount >= MIN_TIP_COINS &&
    parsedAmount <= MAX_TIP_COINS;
  const hasEnoughBalance = isAmountValid && availableCoins >= parsedAmount;
  const isSelf = Boolean(profile && profile.uid === post.authorUid);
  const postLabel = post.mediaType === 'reel' ? 'reel' : 'video post';
  const remainingAfter = hasEnoughBalance ? availableCoins - parsedAmount : availableCoins;

  const handleSelectPreset = (amount: number) => {
    setSelectedPreset(amount);
    setCustomAmount(String(amount));
    setError(null);
  };

  const handleCustomChange = (val: string) => {
    const cleaned = val.replace(/[^0-9]/g, '').slice(0, 3);
    setCustomAmount(cleaned);
    const num = Number(cleaned);
    setSelectedPreset(
      TIP_PRESETS.includes(num as (typeof TIP_PRESETS)[number]) ? num : null
    );
    setError(null);
  };

  const handleSubmit = async () => {
    if (!profile) {
      onClose();
      onOpenAuth();
      return;
    }
    if (isSelf) {
      setError('You cannot tip your own reel or video post.');
      return;
    }
    if (!isAmountValid) {
      setError(`Enter a whole amount between ${MIN_TIP_COINS} and ${MAX_TIP_COINS} coins.`);
      return;
    }
    if (availableCoins < parsedAmount) {
      setError(`You need ${parsedAmount - availableCoins} more coins to send this tip.`);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const result = await sendCoinTip({
        sender: profile,
        post,
        amount: parsedAmount,
        message,
      });
      await refreshWallet().catch(() => undefined);
      setSuccess({
        amount: result.amount,
        newSenderBalance: result.newSenderBalance,
        recipientUsername: post.authorUsername,
      });
      onTipped?.({
        postId: post.id,
        amount: result.amount,
        newSenderBalance: result.newSenderBalance,
        tipsCount: result.tipsCount,
        tipsTotalCoins: result.tipsTotalCoins,
      });
    } catch (err) {
      if (err instanceof CoinTipError) {
        setError(err.message);
      } else {
        setError('Could not send your tip right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal
      open={open}
      onClose={submitting ? () => undefined : onClose}
      ariaLabel={`Send virtual coin tip to @${post.authorUsername}`}
      align="bottom-sheet"
      zIndexClass="z-[115]"
    >
      <div
        className="animate-modal-pop vr-shadow-modal flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#D4AF37]/65 bg-[#12221B]/90 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-[#244438] sm:hidden" />

        {success ? (
          <>
            <div className="relative bg-gradient-to-br from-[#064E3B] via-[#175142] to-[#10B981] px-6 pb-8 pt-8 text-center text-white">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close tip confirmation"
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
              >
                <X className="h-4 w-4" />
              </button>

              <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-[#D4AF37]/30" />
                <div className="relative flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#D4AF37] bg-gradient-to-br from-[#F7E7B8] via-[#D4AF37] to-[#B89124] text-[#F8FAFC] shadow-lg">
                  <Coins className="h-9 w-9" />
                </div>
                <Sparkles className="absolute -right-1 -top-1 h-5 w-5 text-[#F7E7B8]" />
              </div>

              <h2 className="mt-4 font-display text-2xl font-bold tracking-tight">
                Tip Sent!
              </h2>
              <p className="mt-1 text-xs text-[#DCEBE3]">
                You supported @{success.recipientUsername}&apos;s {postLabel}.
              </p>
            </div>

            <div className="space-y-4 px-6 py-6 text-center">
              <div className="rounded-2xl border border-[#D4AF37]/45 bg-[#172B23]/85 px-4 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F3D986]">
                  Coins Tipped
                </p>
                <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#F8FAFC]">
                  {success.amount.toLocaleString()}
                  <span className="ml-1.5 font-sans text-sm font-semibold text-[#D4AF37]">
                    coins
                  </span>
                </p>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#244438] bg-[#0B1411] px-4 py-3 text-left">
                <span className="flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
                  <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
                  Updated wallet balance
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-[#F8FAFC]">
                  {success.newSenderBalance.toLocaleString()} coins
                </span>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] w-full rounded-full bg-gradient-to-r from-[#064E3B] to-[#10B981] text-sm font-semibold text-white shadow-sm transition-transform hover:brightness-105 active:scale-[0.99]"
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Header */}
            <div className="relative flex items-center justify-between bg-gradient-to-r from-[#064E3B] to-[#1E5C4B] px-5 py-4 text-white">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/60 bg-gradient-to-br from-[#F7E7B8] to-[#D4AF37] text-[#F8FAFC] shadow-sm">
                  <Coins className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate font-display text-base font-bold leading-tight">
                    Send Virtual Coins
                  </h2>
                  <p className="truncate text-[11px] text-[#DCEBE3]">
                    Support this creator&apos;s {postLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                aria-label="Close tipping modal"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* Creator + Video Summary */}
              <div className="flex items-center gap-3 rounded-2xl border border-[#244438] bg-[#0B1411] p-3">
                <Avatar
                  src={post.authorAvatarUrl}
                  name={post.authorDisplayName}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#F8FAFC]">
                    {post.authorDisplayName}
                  </p>
                  <p className="truncate text-xs text-[#94A3B8]">
                    @{post.authorUsername}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-[#CBD5E1]">
                    <Film className="h-3 w-3 shrink-0 text-[#34D399]" />
                    <span className="truncate">
                      {post.overlayText || post.caption || `Original ${postLabel}`}
                    </span>
                  </p>
                </div>
              </div>

              {/* Balance Card */}
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#D4AF37]/50 bg-[#172B23]/85 px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <WalletIcon className="h-4 w-4 text-[#F3D986]" />
                  <div>
                    <p className="text-[11px] font-medium text-[#F3D986]">
                      Your available balance
                    </p>
                    <p className="font-mono text-base font-bold tabular-nums text-[#F8FAFC]">
                      {profile ? `${availableCoins.toLocaleString()} coins` : 'Sign in to tip'}
                    </p>
                  </div>
                </div>
                {profile && onOpenRewards && availableCoins < 10 && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRewards();
                    }}
                    className="shrink-0 rounded-full border border-[#D4AF37] bg-[#12221B]/90 px-3 py-1.5 text-[11px] font-semibold text-[#F3D986] transition-colors hover:bg-[#D4AF37]/14"
                  >
                    Earn coins
                  </button>
                )}
              </div>

              {/* Preset Amount Chips */}
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#F8FAFC]">
                    Choose tip amount
                  </label>
                  <span className="text-[11px] text-[#94A3B8]">
                    {MIN_TIP_COINS}–{MAX_TIP_COINS} coins
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {TIP_PRESETS.map((preset) => {
                    const active = selectedPreset === preset;
                    const cantAfford = Boolean(profile && availableCoins < preset);
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        className={`flex min-h-[46px] flex-col items-center justify-center rounded-xl border text-sm font-bold transition-all ${
                          active
                            ? 'border-[#10B981]/35 bg-gradient-to-br from-[#064E3B] to-[#10B981] text-white shadow-sm'
                            : cantAfford
                            ? 'border-[#244438] bg-[#0B1411] text-[#7C9289] hover:border-[#2F5A4A]'
                            : 'border-[#244438] bg-[#12221B]/90 text-[#F8FAFC] hover:border-[#D4AF37] hover:bg-[#172B23]/85'
                        }`}
                      >
                        <span className="flex items-center gap-1 font-mono tabular-nums">
                          <Coins
                            className={`h-3.5 w-3.5 ${
                              active ? 'text-[#F7E7B8]' : 'text-[#D4AF37]'
                            }`}
                          />
                          {preset}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Amount Input */}
              <div>
                <label
                  htmlFor="vr-custom-tip-amount"
                  className="text-xs font-semibold text-[#F8FAFC]"
                >
                  Custom amount
                </label>
                <div className="relative mt-1.5">
                  <Coins className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#D4AF37]" />
                  <input
                    id="vr-custom-tip-amount"
                    type="text"
                    inputMode="numeric"
                    value={customAmount}
                    onChange={(e) => handleCustomChange(e.target.value)}
                    placeholder="Enter coins (1 - 500)"
                    className="vr-input w-full py-2.5 pl-10 pr-16 font-mono text-sm font-semibold tabular-nums text-[#F8FAFC] placeholder:font-sans placeholder:font-normal"
                  />
                  <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-medium text-[#94A3B8]">
                    coins
                  </span>
                </div>
              </div>

              {/* Optional Appreciation Note */}
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="vr-tip-message"
                    className="text-xs font-semibold text-[#F8FAFC]"
                  >
                    Add a note <span className="font-normal text-[#7C9289]">(optional)</span>
                  </label>
                  <span className="font-mono text-[10px] tabular-nums text-[#7C9289]">
                    {message.length}/140
                  </span>
                </div>
                <textarea
                  id="vr-tip-message"
                  rows={2}
                  maxLength={140}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Say something encouraging to the creator..."
                  className="vr-input mt-1.5 w-full resize-none px-3.5 py-2 text-xs"
                />
              </div>

              {/* Balance Projection */}
              {profile && isAmountValid && (
                <div className="flex items-center justify-between rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-xs">
                  <span className="text-[#CBD5E1]">Balance after tip</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      hasEnoughBalance ? 'text-[#F8FAFC]' : 'text-[#FCA5A5]'
                    }`}
                  >
                    {hasEnoughBalance
                      ? `${remainingAfter.toLocaleString()} coins`
                      : 'Insufficient balance'}
                  </span>
                </div>
              )}

              {/* Validation / Transaction Error */}
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#C94A4A]/30 bg-[#EF4444]/16 px-3.5 py-2.5 text-xs text-[#A63535]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>

            {/* Footer CTA */}
            <div className="border-t border-[#244438] bg-[#12221B]/90 px-5 py-4">
              {!profile ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth();
                  }}
                  className="min-h-[46px] w-full rounded-full bg-[#2563EB] text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8]"
                >
                  Sign in to send tip
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting || isSelf || !hasEnoughBalance}
                  onClick={() => void handleSubmit()}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#064E3B] to-[#10B981] text-sm font-semibold text-white shadow-sm transition-transform hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending tip...
                    </>
                  ) : (
                    <>
                      <Coins className="h-4 w-4 text-[#F7E7B8]" />
                      {isAmountValid
                        ? `Send ${parsedAmount.toLocaleString()} ${parsedAmount === 1 ? 'coin' : 'coins'}`
                        : 'Send Tip'}
                    </>
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </ModalPortal>
  );
}
