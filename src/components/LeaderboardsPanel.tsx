import { useEffect, useState } from 'react';
import { BadgeCheck, Crown, Flame, Gift, Heart, Medal, Trophy, Users } from 'lucide-react';
import { getLeaderboardConfig, getLeaderboardData } from '../lib/db.ts';
import { formatCompactNumber } from '../lib/validation.ts';
import type {
  LeaderboardCategory,
  LeaderboardConfig,
  LeaderboardEntry,
  LeaderboardTimeframe,
} from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { TierBadge } from './TierBadge.tsx';

interface LeaderboardsPanelProps {
  onViewCreator?: (uid: string) => void;
  currentUid?: string;
}

const TIMEFRAMES: Array<{ id: LeaderboardTimeframe; label: string }> = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'monthly', label: 'Monthly' },
];

const CATEGORIES: Array<{
  id: LeaderboardCategory;
  label: string;
  icon: typeof Trophy;
  configKey: keyof Pick<
    LeaderboardConfig,
    'showCreators' | 'showReferrals' | 'showEngagement' | 'showActive' | 'showContributors'
  >;
}> = [
  { id: 'creators', label: 'Top Creators', icon: Crown, configKey: 'showCreators' },
  { id: 'engagement', label: 'Highest Engagement', icon: Heart, configKey: 'showEngagement' },
  { id: 'active', label: 'Most Active', icon: Flame, configKey: 'showActive' },
  { id: 'contributors', label: 'Top Contributors', icon: Gift, configKey: 'showContributors' },
  { id: 'referrals', label: 'Most Referrals', icon: Users, configKey: 'showReferrals' },
];

export function LeaderboardsPanel({ onViewCreator, currentUid }: LeaderboardsPanelProps) {
  const [config, setConfig] = useState<LeaderboardConfig | null>(null);
  const [category, setCategory] = useState<LeaderboardCategory>('creators');
  const [timeframe, setTimeframe] = useState<LeaderboardTimeframe>('monthly');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void getLeaderboardConfig().then((cfg) => {
      if (!active) return;
      setConfig(cfg);
      const firstEnabled = CATEGORIES.find((c) => cfg[c.configKey]);
      if (firstEnabled) setCategory(firstEnabled.id);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (config && !config.enabled) {
      setEntries([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void getLeaderboardData(category, timeframe, config?.topLimit || 25)
      .then((list) => {
        if (active) setEntries(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category, timeframe, config]);

  if (config && !config.enabled) {
    return (
      <div className="vr-card p-10 text-center">
        <Trophy className="mx-auto h-9 w-9 text-[#7C9289]" />
        <h3 className="mt-3 font-display text-base font-bold text-[#F8FAFC]">
          Leaderboards Paused
        </h3>
        <p className="mt-1 text-xs text-[#94A3B8]">
          Rankings are temporarily disabled by administrators. Check back soon!
        </p>
      </div>
    );
  }

  const visibleCategories = CATEGORIES.filter((c) => !config || config[c.configKey]);

  return (
    <div className="space-y-5">
      {/* Header & Timeframe Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#F8FAFC]">
            Community Leaderboards
          </h2>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            Live rankings powered by verified VeloReels activity
          </p>
        </div>

        <div className="inline-flex rounded-full border border-[#244438] bg-[#12221B]/90 p-1">
          {TIMEFRAMES.map((tf) => {
            const active = timeframe === tf.id;
            return (
              <button
                key={tf.id}
                type="button"
                onClick={() => setTimeframe(tf.id)}
                className={`vr-focus rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#064E3B] text-white'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                {tf.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {visibleCategories.map((cat) => {
          const Icon = cat.icon;
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`vr-focus inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'border-[#D4AF37] bg-[#FAF3DC] text-[#F8FAFC]'
                  : 'border-[#244438] bg-[#12221B]/90 text-[#CBD5E1] hover:bg-[#172B23]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#D4AF37]' : 'text-[#94A3B8]'}`} />
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Rankings List */}
      <div className="vr-card overflow-hidden">
        {loading ? (
          <div className="space-y-2.5 p-5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="vr-skeleton h-14 rounded-xl" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Medal className="mx-auto h-8 w-8 text-[#7C9289]" />
            <p className="mt-2.5 text-sm font-semibold text-[#F8FAFC]">
              No rankings yet for this window
            </p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              {category === 'referrals'
                ? 'Referral totals are privacy-scoped for non-admin accounts or no referrals qualified in this timeframe yet.'
                : 'Try switching to Monthly or start creating, engaging, and inviting friends!'}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#244438]">
            {entries.map((entry, idx) => {
              const rank = idx + 1;
              const isMe = currentUid && entry.uid === currentUid;
              const rankStyle =
                rank === 1
                  ? 'border-[#D4AF37] bg-[#FAF3DC] text-[#F3D986]'
                  : rank === 2
                  ? 'border-[#BCC8D4] bg-[#EFF3F7] text-[#4B5A6B]'
                  : rank === 3
                  ? 'border-[#D8B398] bg-[#F7EFE9] text-[#8C532B]'
                  : 'border-[#244438] bg-[#0B1411] text-[#94A3B8]';

              return (
                <li key={entry.uid}>
                  <button
                    type="button"
                    onClick={() => onViewCreator?.(entry.uid)}
                    className={`vr-focus flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-[#0B1411] sm:px-5 ${
                      isMe ? 'bg-[#172B23]' : ''
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-bold tabular-nums ${rankStyle}`}
                    >
                      {rank}
                    </span>

                    <Avatar
                      src={entry.avatarUrl}
                      name={entry.displayName}
                      size="sm"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-[#F8FAFC]">
                          {entry.displayName}
                        </span>
                        {entry.isVerified && (
                          <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" aria-label="Verified" />
                        )}
                        <TierBadge tier={entry.activeTier} size="xs" interactive={false} />
                        {isMe && (
                          <span className="rounded-full bg-[#064E3B] px-2 py-0.5 text-[9.5px] font-semibold text-white">
                            You
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-[#94A3B8]">
                        @{entry.username}
                        {entry.secondaryValue ? ` · ${entry.secondaryValue}` : ''}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p className="font-mono text-sm font-bold tabular-nums text-[#F8FAFC]">
                        {formatCompactNumber(entry.score)}
                      </p>
                      <p className="text-[10.5px] text-[#94A3B8]">{entry.metricLabel}</p>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
