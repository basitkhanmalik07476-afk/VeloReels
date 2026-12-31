import { useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Coins,
  Loader2,
  Lock,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  ACHIEVEMENT_DEFS,
  SPECIAL_BADGES,
  type AchievementDef,
} from '../lib/tiers.ts';
import type { UserAchievementRecord, UserBadgeRecord } from '../types.ts';
import { SpecialBadgeIcon } from './TierBadge.tsx';

interface AchievementsPanelProps {
  metrics: {
    postsCount: number;
    referralsCount: number;
    likesReceived: number;
    totalCoinsEarned: number;
    streak: number;
    commentsCount?: number;
    followersCount?: number;
  };
  claimedRecords: UserAchievementRecord[];
  onClaim: (ach: AchievementDef) => Promise<void>;
}

export function AchievementsPanel({
  metrics,
  claimedRecords,
  onClaim,
}: AchievementsPanelProps) {
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const claimedSet = new Set(claimedRecords.map((r) => r.achievementId));

  const getValue = (ach: AchievementDef): number => {
    switch (ach.id) {
      case 'first_upload':
      case 'active_creator_5':
      case 'prolific_creator_15':
        return metrics.postsCount;
      case 'first_referral':
      case 'referral_pro_5':
        return metrics.referralsCount;
      case 'likes_50':
      case 'likes_200':
        return metrics.likesReceived;
      case 'streak_7':
        return metrics.streak;
      case 'engagement_10':
        return metrics.commentsCount || 0;
      case 'followers_10':
      case 'followers_100':
        return metrics.followersCount || 0;
      default:
        return 0;
    }
  };

  const handleClaim = async (ach: AchievementDef) => {
    setClaimingId(ach.id);
    try {
      await onClaim(ach);
    } finally {
      setClaimingId(null);
    }
  };

  const unlockedCount = ACHIEVEMENT_DEFS.filter(
    (a) => getValue(a) >= a.target
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-[#123C32]">
            Achievements &amp; Milestones
          </h2>
          <p className="mt-0.5 text-xs text-[#68756E]">
            Complete real platform milestones to collect bonus Coins
          </p>
        </div>
        <span className="rounded-full border border-[#D6B76A]/55 bg-[#FAF3DC] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[#8E6D28]">
          {unlockedCount} / {ACHIEVEMENT_DEFS.length} Unlocked
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ACHIEVEMENT_DEFS.map((ach) => {
          const val = getValue(ach);
          const pct = Math.min(100, Math.round((val / Math.max(1, ach.target)) * 100));
          const isUnlocked = val >= ach.target;
          const isClaimed = claimedSet.has(ach.id);
          const isBusy = claimingId === ach.id;

          return (
            <div
              key={ach.id}
              className={`vr-card flex flex-col justify-between p-4 transition-all ${
                isClaimed
                  ? 'border-[#26845F]/40 bg-[#EAF2ED]/45'
                  : isUnlocked
                  ? 'border-[#D6B76A] bg-[#FAF3DC]/75 shadow-xs'
                  : 'bg-white'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                      isUnlocked
                        ? 'border-[#D6B76A]/60 bg-white text-[#B89446]'
                        : 'border-[#DCE5DF] bg-[#F5F7F5] text-[#68756E]'
                    }`}
                  >
                    <Trophy className="h-4 w-4" />
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#D6B76A]/45 bg-white px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#8E6D28]">
                    <Coins className="h-3 w-3 text-[#B89446]" />+{ach.rewardCoins}
                  </span>
                </div>

                <h3 className="mt-3 text-sm font-bold text-[#123C32]">{ach.title}</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-[#68756E]">
                  {ach.description}
                </p>

                <div className="mt-3">
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span className="text-[#68756E]">Progress</span>
                    <span className="font-mono tabular-nums text-[#123C32]">
                      {Math.min(val, ach.target).toLocaleString()} / {ach.target.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#DCE5DF]/70">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isClaimed
                          ? 'bg-[#26845F]'
                          : isUnlocked
                          ? 'bg-gradient-to-r from-[#26845F] to-[#D6B76A]'
                          : 'bg-[#123C32]/40'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-2">
                {isClaimed ? (
                  <div className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#EAF2ED] py-2 text-xs font-semibold text-[#26845F]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Reward Collected
                  </div>
                ) : isUnlocked ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleClaim(ach)}
                    className="vr-btn-gold-shimmer vr-focus inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold text-[#123C32] disabled:opacity-60"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    Claim +{ach.rewardCoins} Coins
                  </button>
                ) : (
                  <div className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] py-2 text-xs font-medium text-[#84928B]">
                    <Lock className="h-3.5 w-3.5" />
                    {pct}% complete
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface BadgesGalleryPanelProps {
  earnedBadges: UserBadgeRecord[];
  isVerified?: boolean;
}

export function BadgesGalleryPanel({
  earnedBadges,
  isVerified,
}: BadgesGalleryPanelProps) {
  const earnedSet = new Set<string>(earnedBadges.map((b) => b.badgeId));
  if (isVerified) earnedSet.add('verified');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-[#123C32]">
            Special Recognition Badges
          </h2>
          <p className="mt-0.5 text-xs text-[#68756E]">
            Prestigious badges awarded by VeloReels administrators for outstanding community impact
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1769E8]/25 bg-[#EAF1FF] px-3 py-1 font-mono text-xs font-bold tabular-nums text-[#1769E8]">
          <Award className="h-3.5 w-3.5" />
          {earnedSet.size} / {SPECIAL_BADGES.length} Earned
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SPECIAL_BADGES.map((badge) => {
          const earned = earnedSet.has(badge.id);
          return (
            <div
              key={badge.id}
              className={`vr-card flex items-start gap-3.5 p-4 transition-all ${
                earned
                  ? 'border-[#D6B76A]/65 bg-white shadow-xs'
                  : 'border-[#DCE5DF] bg-[#F5F7F5]/75 opacity-78'
              }`}
            >
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border"
                style={{
                  backgroundColor: earned ? badge.bgHex : '#EEF2EF',
                  borderColor: earned ? badge.borderHex : '#DCE5DF',
                }}
              >
                <SpecialBadgeIcon
                  badgeId={badge.id}
                  className={`h-5 w-5 ${earned ? '' : 'opacity-45 grayscale'}`}
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="truncate text-sm font-bold text-[#123C32]">
                    {badge.name}
                  </h3>
                  {earned ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#EAF2ED] px-2 py-0.5 text-[10px] font-bold text-[#26845F]">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      Earned
                    </span>
                  ) : (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#84928B]" />
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#68756E]">
                  {badge.description}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
