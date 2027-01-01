import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, Coins, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_TIERS,
  getTierById,
  type MembershipTierId,
  type TierDefinition,
} from '../lib/tiers.ts';
import { ModalPortal } from './ModalPortal.tsx';
import { TierBadgeArtwork } from './TierBadge.tsx';

interface TierUpgradeModalProps {
  open: boolean;
  previousTier: MembershipTierId;
  newTier: MembershipTierId;
  bonusCoins?: number;
  tierConfigs?: TierDefinition[];
  onContinue: () => void;
  onClose: () => void;
}

const BURST_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

export function TierUpgradeModal({
  open,
  previousTier,
  newTier,
  bonusCoins = 0,
  tierConfigs = DEFAULT_TIERS,
  onContinue,
  onClose,
}: TierUpgradeModalProps) {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = () => setReducedMotion(mq.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  if (!open) return null;

  const prevDef = getTierById(previousTier, tierConfigs);
  const nextDef = getTierById(newTier, tierConfigs);

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel={`Upgraded to ${nextDef.name}`}
      align="center"
      zIndexClass="z-[130]"
    >
      <div
        className="animate-modal-pop vr-shadow-modal relative w-full max-w-md overflow-hidden rounded-3xl border border-[#D4AF37]/85 bg-[#12221B]/90"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Falling mini celebration coins inside modal overlay */}
        {!reducedMotion && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {Array.from({ length: 10 }, (_, idx) => (
              <span
                key={idx}
                className={`vr-falling-coin-wrap vr-fall-slot-${idx}`}
                style={{ opacity: 0.55 }}
              >
                <span className="vr-falling-coin">
                  <span className="vr-falling-coin-core" />
                </span>
              </span>
            ))}
          </div>
        )}

        {/* Emerald & Gold Celebration Header */}
        <div className="relative overflow-hidden bg-gradient-to-br from-[#064E3B] via-[#064E3B] to-[#1F6A50] px-6 pb-8 pt-9 text-center text-white">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tier celebration"
            className="absolute right-3.5 top-3.5 z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </button>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/55 bg-[#D4AF37]/18 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#FFE8A3]">
            <Sparkles className="h-3 w-3" />
            Membership Tier Upgrade
          </span>

          {/* Previous Badge -> Arrow -> New Large Glowing Badge */}
          <div className="relative mx-auto mt-6 flex items-center justify-center gap-4">
            <div className="flex flex-col items-center opacity-80">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-white/10">
                <TierBadgeArtwork tier={prevDef.id} className="h-8 w-8" />
              </div>
              <span className="mt-1.5 text-[10px] font-medium text-[#D8EAE0]">
                {prevDef.shortName}
              </span>
            </div>

            <ArrowRight
              className={`h-6 w-6 text-[#FFE8A3] ${!reducedMotion ? 'animate-pulse' : ''}`}
              strokeWidth={2.5}
            />

            <div className="relative flex flex-col items-center">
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
                className="vr-coin-glow-pulse pointer-events-none absolute -inset-3 rounded-full bg-[#D4AF37]/40 blur-lg"
              />
              <div className="relative flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#FFE8A3] bg-gradient-to-b from-[#12221B]/20 to-[#12221B]/5 shadow-[0_12px_32px_rgba(214,183,106,0.45)]">
                <TierBadgeArtwork tier={nextDef.id} className="h-16 w-16" />
              </div>
              <span className="relative mt-2 text-xs font-bold uppercase tracking-wider text-[#FFE8A3]">
                {nextDef.name}
              </span>
            </div>
          </div>

          <h2 className="relative mt-5 font-display text-2xl font-bold tracking-tight text-white">
            {nextDef.celebrationTitle}
          </h2>
          <p className="relative mt-1.5 text-xs leading-relaxed text-[#DCEBE3]">
            {nextDef.celebrationMessage}
          </p>
        </div>

        <div className="relative space-y-4 px-6 py-6">
          {bonusCoins > 0 && (
            <div className="flex items-center justify-between rounded-2xl border border-[#D4AF37]/65 bg-gradient-to-r from-[#FFF9E6] to-[#F7F0DB] px-4 py-3.5">
              <span className="flex items-center gap-2 text-xs font-semibold text-[#F8FAFC]">
                <Coins className="h-4.5 w-4.5 text-[#D4AF37]" />
                Tier Upgrade Bonus
              </span>
              <span className="font-mono text-lg font-bold tabular-nums text-[#F3D986]">
                +{bonusCoins.toLocaleString()} coins
              </span>
            </div>
          )}

          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
              Unlocked Benefits
            </p>
            <ul className="mt-2.5 space-y-2">
              {nextDef.benefits.map((b) => (
                <li
                  key={b}
                  className="flex items-start gap-2.5 text-xs leading-relaxed text-[#F0FDF4]"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>

          <button
            type="button"
            onClick={onContinue}
            className="vr-btn-gold-shimmer min-h-[46px] w-full rounded-full text-sm font-bold text-[#F8FAFC]"
          >
            Continue
          </button>
        </div>
      </div>
    </ModalPortal>
  );
}
