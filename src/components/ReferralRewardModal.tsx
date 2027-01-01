import { useEffect, useState } from 'react';
import { Coins, Loader2, Sparkles, X } from 'lucide-react';
import { ModalPortal } from './ModalPortal.tsx';

interface ReferralRewardModalProps {
  open: boolean;
  role: 'inviter' | 'referred';
  amount: number;
  friendUsername?: string;
  claiming?: boolean;
  onCollect: () => void | Promise<void>;
  onClose: () => void;
}

const BURST_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

function useCountUp(target: number, active: boolean, duration = 700) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!active) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || target <= 0) {
      setVal(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, duration]);
  return val;
}

export function ReferralRewardModal({
  open,
  role,
  amount,
  friendUsername,
  claiming = false,
  onCollect,
  onClose,
}: ReferralRewardModalProps) {
  const [reducedMotion, setReducedMotion] = useState(false);
  const animatedCoins = useCountUp(amount, open && amount > 0);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  if (!open || amount <= 0) return null;

  const isInviter = role === 'inviter';
  const title = isInviter ? 'Congratulations! 🎉' : 'Welcome to VeloReels! 🎉';
  const message = isInviter
    ? `Your invitation was successful! ${friendUsername ? `@${friendUsername}` : 'Your friend'} has joined VeloReels. You've earned ${amount.toLocaleString()} Coins as a referral reward!`
    : `Congratulations! You joined through a friend's invitation and earned ${amount.toLocaleString()} Welcome Coins!`;

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel={isInviter ? 'Referral reward earned' : 'Welcome referral bonus'}
      align="center"
      zIndexClass="z-[135]"
    >
      <div
        className="animate-modal-pop vr-shadow-modal relative w-full max-w-sm overflow-hidden rounded-3xl border border-[#D4AF37]/85 bg-[#12221B]/90"
        onClick={(e) => e.stopPropagation()}
      >
        {!reducedMotion && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {Array.from({ length: 10 }, (_, idx) => (
              <span
                key={idx}
                className={`vr-falling-coin-wrap vr-fall-slot-${idx}`}
                style={{ opacity: 0.5 }}
              >
                <span className="vr-falling-coin">
                  <span className="vr-falling-coin-core" />
                </span>
              </span>
            ))}
          </div>
        )}

        <div className="relative overflow-hidden bg-gradient-to-br from-[#064E3B] via-[#175142] to-[#10B981] px-6 pb-8 pt-9 text-center text-white">
          <button
            type="button"
            onClick={onClose}
            aria-label="Collect later"
            className="absolute right-3.5 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="vr-coin-stage relative mx-auto flex h-24 w-24 items-center justify-center">
            {!reducedMotion &&
              BURST_SLOTS.map((slot) => (
                <span
                  key={slot}
                  aria-hidden="true"
                  className={`vr-burst-particle vr-burst-${slot}`}
                />
              ))}
            <span
              aria-hidden="true"
              className="vr-coin-glow-pulse absolute inset-0 rounded-full bg-[#F5E0A3]/35 blur-md"
            />
            <div className="vr-coin-float relative">
              <div className="vr-hero-coin-3d vr-hero-coin-3d-fast h-20 w-20">
                <div className="vr-hero-coin-inner">
                  <Coins className="h-8 w-8" />
                </div>
              </div>
            </div>
            <Sparkles className="absolute -right-2 -top-1 h-5 w-5 text-[#FFEBA3]" />
            <Sparkles className="absolute -left-2 bottom-1 h-4 w-4 text-[#F5E0A3]" />
          </div>

          <h2 className="relative mt-4 font-display text-2xl font-bold tracking-tight text-white">
            {title}
          </h2>
          <p className="relative mt-2 text-xs leading-relaxed text-[#DCEBE3]">
            {message}
          </p>
        </div>

        <div className="relative space-y-4 px-6 py-6 text-center">
          <div className="rounded-2xl border border-[#D4AF37]/65 bg-gradient-to-b from-[#FFF9E6] to-[#F7F0DB] px-4 py-4 shadow-inner">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F3D986]">
              {isInviter ? 'Referral Bonus Ready' : 'Welcome Coins Ready'}
            </p>
            <p className="mt-1 font-mono text-4xl font-bold tabular-nums text-[#F8FAFC]">
              +{animatedCoins.toLocaleString()}
              <span className="ml-1.5 font-sans text-sm font-semibold text-[#D4AF37]">
                coins
              </span>
            </p>
          </div>

          <button
            type="button"
            disabled={claiming}
            onClick={() => void onCollect()}
            className="vr-btn-gold-shimmer inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full text-sm font-bold text-[#F8FAFC] disabled:opacity-70"
          >
            {claiming ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Coins className="h-4 w-4" />
            )}
            {claiming ? 'Collecting...' : 'Collect My Coins'}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            Remind me later
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
