import { useEffect, useMemo, useState } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, Eye, Gift, Share2, Users } from 'lucide-react';
import { listCreatorEvents } from '../lib/expansionDb.ts';
import type { CreatorEventRecord } from '../lib/expansionTypes.ts';

interface CreatorAnalyticsPanelProps {
  creatorUid: string;
}

export function CreatorAnalyticsPanel({ creatorUid }: CreatorAnalyticsPanelProps) {
  const [events, setEvents] = useState<CreatorEventRecord[]>([]);
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    listCreatorEvents(creatorUid)
      .then(setEvents)
      .catch(() => setEvents([]))
      .finally(() => setLoading(false));
  }, [creatorUid]);

  const stats = useMemo(() => {
    const daysBack = range === 'daily' ? 1 : range === 'weekly' ? 7 : 30;
    const cutoff = new Date(Date.now() - daysBack * 86400_000).toISOString().slice(0, 10);
    const filtered = events.filter((e) => e.dayKey >= cutoff);
    const totalViews = filtered.filter((e) => e.eventType === 'post_view' || e.eventType === 'reel_view' || e.eventType === 'profile_view').length;
    const uniqueViewers = new Set(
      filtered
        .filter((e) => e.eventType === 'post_view' || e.eventType === 'reel_view' || e.eventType === 'profile_view')
        .map((e) => e.viewerHash || 'anon')
    ).size;
    const shares = filtered.filter((e) => e.eventType === 'share').length;
    const gifts = filtered.filter((e) => e.eventType === 'gift').length;

    const byDay = new Map<string, number>();
    for (const e of filtered) {
      byDay.set(e.dayKey, (byDay.get(e.dayKey) || 0) + 1);
    }
    const chart = Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, count]) => ({ day: day.slice(5), count }));

    return { totalViews, uniqueViewers, shares, gifts, chart };
  }, [events, range]);

  return (
    <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-5 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-[#6EE7B7]" />
          <div>
            <h3 className="text-sm font-semibold text-[#6EE7B7]">Creator & Profile Analytics</h3>
            <p className="text-[11px] text-[#94A3B8]">Real recorded events · Private visitor identities hidden</p>
          </div>
        </div>
        <div className="flex gap-1 rounded-xl bg-[#0B1411] p-1">
          {(['daily', 'weekly', 'monthly'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize ${
                range === r ? 'bg-[#064E3B] text-white' : 'text-[#94A3B8]'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Total Views', value: stats.totalViews, Icon: Eye },
          { label: 'Unique Viewers', value: stats.uniqueViewers, Icon: Users },
          { label: 'Shares', value: stats.shares, Icon: Share2 },
          { label: 'Gifts Received', value: stats.gifts, Icon: Gift },
        ].map(({ label, value, Icon }) => (
          <div key={label} className="rounded-xl border border-[#244438] bg-[#0B1411] p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
              <Icon className="h-3.5 w-3.5 text-[#10B981]" /> {label}
            </div>
            <p className="mt-1 font-mono text-lg font-bold text-[#6EE7B7]">{loading ? '—' : value}</p>
          </div>
        ))}
      </div>

      {stats.chart.length === 0 ? (
        <p className="rounded-xl bg-[#0B1411] py-8 text-center text-xs text-[#94A3B8]">
          No events recorded in this timeframe yet. Real activity will appear as viewers engage with your profile and posts.
        </p>
      ) : (
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stats.chart}>
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#94A3B8' }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} width={28} />
              <Tooltip />
              <Bar dataKey="count" fill="#064E3B" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
