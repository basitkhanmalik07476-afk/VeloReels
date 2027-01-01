import { useMemo, useState } from 'react';
import {
  BarChart3,
  Coins,
  Eye,
  Film,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Share2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ModalPortal } from './ModalPortal.tsx';
import { formatCompactNumber } from '../lib/validation.ts';
import type { Post, PublicProfile } from '../types.ts';

type RangeFilter = '7d' | '30d' | 'all';

interface CreatorAnalyticsModalProps {
  open: boolean;
  onClose: () => void;
  profile: PublicProfile;
  posts: Post[];
}

function getTimestampMs(val: unknown): number {
  if (!val || typeof val !== 'object') return 0;
  const obj = val as { toMillis?: () => number; seconds?: number; nanoseconds?: number };
  if (typeof obj.toMillis === 'function') return obj.toMillis();
  if (typeof obj.seconds === 'number') {
    return obj.seconds * 1000 + Math.floor((obj.nanoseconds || 0) / 1e6);
  }
  return 0;
}

export function CreatorAnalyticsModal({
  open,
  onClose,
  profile,
  posts,
}: CreatorAnalyticsModalProps) {
  const [range, setRange] = useState<RangeFilter>('30d');

  const filteredPosts = useMemo(() => {
    if (range === 'all') return posts;
    const now = Date.now();
    const windowMs = (range === '7d' ? 7 : 30) * 24 * 60 * 60 * 1000;
    return posts.filter((p) => {
      const ts = getTimestampMs(p.createdAt);
      return ts === 0 ? true : now - ts <= windowMs;
    });
  }, [posts, range]);

  const metrics = useMemo(() => {
    let reelViews = 0;
    let postViews = 0;
    let likes = 0;
    let comments = 0;
    let shares = 0;
    let tipsCoins = 0;

    for (const p of filteredPosts) {
      if (p.mediaType === 'reel') reelViews += p.viewsCount || 0;
      else postViews += p.viewsCount || 0;
      likes += p.likesCount || 0;
      comments += p.commentsCount || 0;
      shares += p.sharesCount || 0;
      tipsCoins += p.tipsTotalCoins || 0;
    }

    const totalViews = reelViews + postViews;
    const totalEngagement = likes + comments + shares;
    const engagementRate = totalViews > 0 ? (totalEngagement / totalViews) * 100 : 0;

    return {
      reelViews,
      postViews,
      totalViews,
      likes,
      comments,
      shares,
      tipsCoins,
      engagementRate,
    };
  }, [filteredPosts]);

  const chartData = useMemo(() => {
    return [...filteredPosts]
      .sort((a, b) => (b.viewsCount || 0) - (a.viewsCount || 0))
      .slice(0, 6)
      .map((p, idx) => ({
        label: (p.overlayText || p.caption || `Post ${idx + 1}`).slice(0, 14),
        Views: p.viewsCount || 0,
        Interactions: (p.likesCount || 0) + (p.commentsCount || 0) + (p.sharesCount || 0),
      }));
  }, [filteredPosts]);

  const topPosts = useMemo(() => {
    return [...filteredPosts]
      .sort(
        (a, b) =>
          (b.viewsCount || 0) +
          (b.likesCount || 0) * 3 -
          ((a.viewsCount || 0) + (a.likesCount || 0) * 3)
      )
      .slice(0, 5);
  }, [filteredPosts]);

  if (!open) return null;

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel="Creator analytics"
      align="center"
      zIndexClass="z-[110]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-modal-pop vr-shadow-modal flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] text-[#0F172A]">
              <BarChart3 className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold text-[#0F172A]">
                Creator Analytics
              </h2>
              <p className="text-xs text-[#64748B]">
                Live performance for @{profile.username}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-full border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
              {(
                [
                  { id: '7d', label: '7D' },
                  { id: '30d', label: '30D' },
                  { id: 'all', label: 'All' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRange(r.id)}
                  className={`rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors ${
                    range === r.id
                      ? 'bg-[#064E3B] text-white'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close analytics"
              className="vr-focus flex h-8 w-8 items-center justify-center rounded-full bg-[#F8FAFC] text-[#334155] hover:bg-[#F1F5F9]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {/* Primary KPIs */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              {
                label: 'Followers',
                value: formatCompactNumber(profile.followersCount),
                icon: Users,
                tone: 'text-[#0F172A] bg-[#F1F5F9]',
              },
              {
                label: 'Total Views',
                value: formatCompactNumber(metrics.totalViews),
                icon: Eye,
                tone: 'text-[#2563EB] bg-[#EFF6FF]',
              },
              {
                label: 'Engagement',
                value: `${metrics.engagementRate.toFixed(1)}%`,
                icon: TrendingUp,
                tone: 'text-[#059669] bg-[#F1F5F9]',
              },
              {
                label: 'Tips Earned',
                value: `${formatCompactNumber(metrics.tipsCoins)}`,
                icon: Coins,
                tone: 'text-[#92400E] bg-[#F1F5F9]',
              },
            ].map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div
                  key={kpi.label}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#64748B]">{kpi.label}</span>
                    <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${kpi.tone}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                  </div>
                  <p className="mt-2 font-mono text-xl font-bold tabular-nums text-[#0F172A]">
                    {kpi.value}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Secondary Breakdown */}
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#E2E8F0] bg-white px-4 py-3 text-xs text-[#334155]">
            <span className="inline-flex items-center gap-1.5">
              <Film className="h-3.5 w-3.5 text-[#2563EB]" />
              <strong className="font-mono text-[#0F172A]">{formatCompactNumber(metrics.reelViews)}</strong> reel views
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5 text-[#059669]" />
              <strong className="font-mono text-[#0F172A]">{formatCompactNumber(metrics.postViews)}</strong> post views
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Heart className="h-3.5 w-3.5 text-[#D63649]" />
              <strong className="font-mono text-[#0F172A]">{formatCompactNumber(metrics.likes)}</strong> likes
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <MessageCircle className="h-3.5 w-3.5 text-[#2563EB]" />
              <strong className="font-mono text-[#0F172A]">{formatCompactNumber(metrics.comments)}</strong> comments
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Share2 className="h-3.5 w-3.5 text-[#0F172A]" />
              <strong className="font-mono text-[#0F172A]">{formatCompactNumber(metrics.shares)}</strong> shares
            </span>
          </div>

          {/* Chart */}
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4">
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Views vs Interactions (Top Content)
            </h3>
            {chartData.length === 0 ? (
              <p className="py-10 text-center text-xs text-[#64748B]">
                No posts published in this date range yet.
              </p>
            ) : (
              <div className="mt-3 h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E6ECE8" />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94A3B8' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#94A3B8' }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '12px',
                        fontSize: '12px',
                        color: '#0F172A',
                        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.08)',
                      }}
                    />
                    <Bar dataKey="Views" fill="#10B981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Interactions" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Top Content Table */}
          {topPosts.length > 0 && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white">
              <div className="border-b border-[#E2E8F0] px-4 py-3">
                <h3 className="text-xs font-semibold text-[#0F172A]">Top Performing Posts</h3>
              </div>
              <div className="divide-y divide-[#E2E8F0]">
                {topPosts.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {p.mediaType === 'reel' ? (
                        <Film className="h-3.5 w-3.5 shrink-0 text-[#2563EB]" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[#059669]" />
                      )}
                      <span className="truncate font-medium text-[#0F172A]">
                        {p.overlayText || p.caption || 'Untitled post'}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#64748B]">
                      {formatCompactNumber(p.viewsCount)}v · {formatCompactNumber(p.likesCount)}l ·{' '}
                      {formatCompactNumber(p.commentsCount)}c
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-[#64748B]">
            Metrics reflect real recorded activity from your VeloReels posts and wallet tips in the selected window.
          </p>
        </div>
      </div>
    </ModalPortal>
  );
}
