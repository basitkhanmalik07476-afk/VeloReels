import { useEffect, useState } from 'react';
import { CheckCircle2, Coins, Sparkles, X } from 'lucide-react';
import { ModalPortal } from './ModalPortal.tsx';

interface CoinSuccessModalProps {
  open: boolean;
  onClose: () => void;
  amount: number;
  newBalance?: number;
  title?: string;
  subtitle?: string;
}

function useCountUp(target: number, startFrom: number, active: boolean, duration = 680) {
  const [value, setValue] = useState(startFrom);

  useEffect(() => {
    if (!active) {
      setValue(startFrom);
      return;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || startFrom === target) {
      setValue(target);
      return;
    }
    const begin = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - begin) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(startFrom + (target - startFrom) * eased));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, startFrom, active, duration]);

  return value;
}

const BURST_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

export function CoinSuccessModal({
  open,
  onClose,
  amount,
  newBalance,
  title = 'Congratulations! 🎉',
  subtitle = "You've successfully collected your rewards!",
}: CoinSuccessModalProps) {
  const animatedAmount = useCountUp(amount, 0, open && amount > 0, 620);
  const startBalance =
    typeof newBalance === 'number' ? Math.max(0, newBalance - amount) : 0;
  const animatedBalance = useCountUp(
    typeof newBalance === 'number' ? newBalance : 0,
    startBalance,
    open && typeof newBalance === 'number',
    760
  );

  if (!open || amount <= 0) return null;

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel="Coins collected confirmation"
      align="center"
      zIndexClass="z-[120]"
    >
      <div
        className="animate-modal-pop vr-shadow-modal relative w-full max-w-sm overflow-hidden rounded-2xl border border-[#D4AF37]/80 bg-[#12221B]/90"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative overflow-hidden bg-gradient-to-br from-[#064E3B] via-[#175142] to-[#10B981] px-6 pb-8 pt-9 text-center text-white">
          {/* Soft golden ambient glow */}
          <span
            aria-hidden="true"
            className="vr-coin-glow-pulse pointer-events-none absolute left-1/2 top-16 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#D4AF37]/35 blur-2xl"
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close popup"
            className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </button>

          {/* 3D Rotating Golden Coin + Particle Burst */}
          <div className="vr-coin-stage relative mx-auto flex h-24 w-24 items-center justify-center">
            {BURST_SLOTS.map((slot) => (
              <span
                key={slot}
                aria-hidden="true"
                className={`vr-burst-particle vr-burst-${slot}`}
              />
            ))}
            <span
              aria-hidden="true"
              className="vr-coin-glow-pulse absolute inset-0 rounded-full bg-[#F5E0A3]/30 blur-md"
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
          <p className="relative mt-1.5 text-xs leading-relaxed text-[#DCEBE3]">
            {subtitle}
          </p>
        </div>

        <div className="space-y-4 px-6 py-6 text-center">
          <div className="rounded-2xl border border-[#D4AF37]/60 bg-gradient-to-b from-[#FFF9E6] to-[#F7F0DB] px-4 py-4 shadow-inner">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#F3D986]">
              Coins Collected
            </p>
            <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#F8FAFC]">
              +{animatedAmount.toLocaleString()}
              <span className="ml-1.5 font-sans text-sm font-semibold text-[#D4AF37]">
                coins
              </span>
            </p>
          </div>

          {typeof newBalance === 'number' && (
            <div className="flex items-center justify-between rounded-xl border border-[#244438] bg-[#0B1411] px-4 py-3 text-left">
              <span className="flex items-center gap-2 text-xs font-medium text-[#CBD5E1]">
                <CheckCircle2 className="h-4 w-4 text-[#34D399]" />
                Updated total balance
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-[#F8FAFC]">
                {animatedBalance.toLocaleString()} coins
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="vr-btn-gold-shimmer min-h-[46px] w-full rounded-full text-sm font-bold text-[#F8FAFC]"
          >
            Close
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
