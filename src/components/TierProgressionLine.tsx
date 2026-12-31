import { Check, Lock } from 'lucide-react';
import {
  DEFAULT_TIERS,
  type EvaluatedTier,
  type TierDefinition,
} from '../lib/tiers.ts';
import { formatCompactNumber } from '../lib/validation.ts';
import { TierBadgeArtwork } from './TierBadge.tsx';

interface TierProgressionLineProps {
  evaluated: EvaluatedTier;
  tierConfigs?: TierDefinition[];
  onSelectTier?: (tier: TierDefinition) => void;
  compact?: boolean;
}

/**
 * Horizontal 7-Tier VIP Membership Progression Line:
 * BRONZE -> SILVER -> GOLD -> PLATINUM -> DIAMOND -> ELITE -> LEGEND
 */
export function TierProgressionLine({
  evaluated,
  tierConfigs = DEFAULT_TIERS,
  onSelectTier,
  compact = false,
}: TierProgressionLineProps) {
  const totalSteps = Math.max(1, tierConfigs.length - 1);
  const completedSegmentPct = Math.min(
    100,
    ((evaluated.currentIndex + (evaluated.next ? evaluated.progressPct / 100 : 0)) /
      totalSteps) *
      100
  );

  return (
    <div className="w-full">
      <div className="no-scrollbar overflow-x-auto pb-2 pt-1">
        <div className={`relative mx-auto ${compact ? 'min-w-[600px]' : 'min-w-[680px]'} px-4`}>
          {/* Connecting baseline track */}
          <div
            aria-hidden="true"
            className="absolute left-12 right-12 top-[28px] h-1.5 -translate-y-1/2 rounded-full bg-[#DCE5DF]"
          />
          {/* Animated filled emerald-to-gold progress connector */}
          <div
            aria-hidden="true"
            className="absolute left-12 top-[28px] h-1.5 -translate-y-1/2 rounded-full bg-gradient-to-r from-[#26845F] via-[#D6B76A] to-[#B89446] transition-all duration-700 ease-out"
            style={{ width: `calc((100% - 6rem) * ${completedSegmentPct / 100})` }}
          />

          <div className="relative grid grid-cols-7 gap-2">
            {tierConfigs.map((tier, idx) => {
              const isCompleted = idx < evaluated.currentIndex || (idx === evaluated.currentIndex && !evaluated.next);
              const isCurrent = idx === evaluated.currentIndex;
              const isLocked = idx > evaluated.currentIndex;

              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => onSelectTier?.(tier)}
                  className="vr-focus group flex flex-col items-center rounded-2xl px-1 py-0.5 text-center transition-transform hover:-translate-y-0.5"
                >
                  {/* Node emblem */}
                  <div
                    className={`relative flex h-14 w-14 items-center justify-center rounded-full border-2 transition-all ${
                      isCurrent
                        ? 'scale-105 border-[#D6B76A] bg-white shadow-[0_6px_22px_rgba(214,183,106,0.42)] ring-4 ring-[#D6B76A]/22'
                        : isCompleted
                        ? 'border-[#26845F] bg-[#EAF2ED] shadow-xs'
                        : 'border-[#DCE5DF] bg-[#F5F7F5] opacity-65 grayscale-[0.55]'
                    }`}
                  >
                    <TierBadgeArtwork
                      tier={tier.id}
                      className={isCurrent ? 'h-9 w-9' : 'h-7 w-7'}
                    />

                    {/* Completed checkmark or locked indicator */}
                    {isCompleted && !isCurrent && (
                      <span
                        aria-label="Completed"
                        className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#26845F] text-white ring-2 ring-white"
                      >
                        <Check className="h-3 w-3" strokeWidth={3} />
                      </span>
                    )}
                    {isLocked && (
                      <span
                        aria-label="Locked"
                        className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-[#68756E] text-white ring-2 ring-white"
                      >
                        <Lock className="h-2.5 w-2.5" strokeWidth={2.5} />
                      </span>
                    )}
                  </div>

                  {/* Tier label */}
                  <span
                    className={`mt-2 text-[11px] font-bold uppercase tracking-wide ${
                      isCurrent
                        ? 'text-[#123C32]'
                        : isCompleted
                        ? 'text-[#26845F]'
                        : 'text-[#84928B]'
                    }`}
                  >
                    {tier.shortName}
                  </span>

                  {/* Status / Requirement caption */}
                  {isCurrent ? (
                    <span className="mt-1 inline-block rounded-full border border-[#D6B76A]/70 bg-[#FAF3DC] px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-[#8E6D28]">
                      Current Tier
                    </span>
                  ) : isCompleted ? (
                    <span className="mt-0.5 text-[10px] font-semibold text-[#26845F]">
                      Completed
                    </span>
                  ) : (
                    <span className="mt-0.5 font-mono text-[9.5px] tabular-nums text-[#84928B]">
                      {formatCompactNumber(tier.minCoinsEarned)}c
                      {tier.minReferrals > 0 ? ` · ${tier.minReferrals}r` : ''}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scroll hint on narrow screens */}
      <p className="mt-1 text-center text-[10.5px] text-[#84928B] sm:hidden">
        Swipe horizontally to view all 7 tiers
      </p>
    </div>
  );
}
