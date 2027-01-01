import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Shield,
  Users,
  Film,
  Coins,
  CheckSquare,
  FileText,
  Check,
  X,
  Trash2,
  Plus,
  Database,
  Gift,
  Crown,
  BadgeCheck,
  Award,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTierCache } from '../contexts/TierCacheContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  adminUpdateReferralStatus,
  DEFAULT_LEADERBOARD_CONFIG,
  getLeaderboardConfig,
  getRewardRulesSafe,
  getTierConfigs,
  grantSpecialBadge,
  listAdminLogs,
  listAllPostsForAdmin,
  listAllReferralsForAdmin,
  listAllTasksForAdmin,
  listAllUserBadges,
  listAllWalletsForAdmin,
  listPublicCreators,
  listReportsForAdmin,
  listUsersForAdmin,
  moderatePost,
  resolveReport,
  revokeSpecialBadge,
  saveLeaderboardConfig,
  saveRewardRules,
  saveTask,
  saveTierConfigs,
  seedDefaultRulesAndTasks,
  setUserVerified,
  toggleTaskActive,
  updateUserStatus,
} from '../lib/db.ts';
import {
  DEFAULT_TIERS,
  SPECIAL_BADGES,
  type SpecialBadgeId,
  type TierDefinition,
} from '../lib/tiers.ts';
import { DEFAULT_REWARD_RULES, formatCompactNumber, formatTimestamp } from '../lib/validation.ts';
import { TierBadgeArtwork } from './TierBadge.tsx';
import { AdminExpansionPanel } from './AdminExpansionPanel.tsx';
import type {
  AdminActivityLog,
  LeaderboardConfig,
  Post,
  PrivateUser,
  PublicProfile,
  ReferralRecord,
  ReportRecord,
  RewardRules,
  TaskItem,
  UserBadgeRecord,
  Wallet,
} from '../types.ts';

type AdminTab = 'overview' | 'users' | 'moderation' | 'rewards' | 'referrals' | 'tiers' | 'tasks' | 'expansion' | 'logs';

export function AdminDashboardView() {
  const { profile, privateUser, isAdmin, isModerator } = useAuth();
  const { reloadTiers } = useTierCache();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<PrivateUser[]>([]);
  const [creators, setCreators] = useState<PublicProfile[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [tierDrafts, setTierDrafts] = useState<TierDefinition[]>(DEFAULT_TIERS);
  const [lbConfig, setLbConfig] = useState<Omit<LeaderboardConfig, 'updatedAt' | 'updatedByUid'>>({
    enabled: DEFAULT_LEADERBOARD_CONFIG.enabled,
    topLimit: DEFAULT_LEADERBOARD_CONFIG.topLimit,
    showCreators: DEFAULT_LEADERBOARD_CONFIG.showCreators,
    showReferrals: DEFAULT_LEADERBOARD_CONFIG.showReferrals,
    showEngagement: DEFAULT_LEADERBOARD_CONFIG.showEngagement,
    showActive: DEFAULT_LEADERBOARD_CONFIG.showActive,
    showContributors: DEFAULT_LEADERBOARD_CONFIG.showContributors,
  });
  const [allBadges, setAllBadges] = useState<UserBadgeRecord[]>([]);
  const [badgeUserSearch, setBadgeUserSearch] = useState('');
  const [selectedBadgeUid, setSelectedBadgeUid] = useState<string>('');
  const [savingTiers, setSavingTiers] = useState(false);
  const [savingLb, setSavingLb] = useState(false);
  const [rules, setRules] = useState<Omit<RewardRules, 'updatedAt' | 'updatedByUid'>>({
    ...DEFAULT_REWARD_RULES,
  });

  const [userSearch, setUserSearch] = useState('');
  const [savingRules, setSavingRules] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Create Task Form
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskCategory, setNewTaskCategory] = useState<TaskItem['category']>('daily');
  const [newTaskTarget, setNewTaskTarget] = useState(1);
  const [newTaskReward, setNewTaskReward] = useState(30);
  const [newTaskDaily, setNewTaskDaily] = useState(true);

  const loadAll = useCallback(async () => {
    if (!isModerator) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [p, r, rr] = await Promise.all([
        listAllPostsForAdmin(80),
        listReportsForAdmin(),
        getRewardRulesSafe(),
      ]);
      setPosts(p);
      setReports(r);
      setRules({
        signupReward: rr.signupReward,
        dailyLoginReward: rr.dailyLoginReward,
        videoWatchReward: rr.videoWatchReward,
        likeReward: rr.likeReward,
        commentReward: rr.commentReward,
        referralReward: rr.referralReward,
        referralsEnabled: rr.referralsEnabled ?? true,
        inviterReward: rr.inviterReward ?? rr.referralReward ?? 100,
        newUserReferralReward: rr.newUserReferralReward ?? 50,
        referralRequireVerified: rr.referralRequireVerified ?? true,
        dailyEarnLimit: rr.dailyEarnLimit,
        minVideoDurationSec: rr.minVideoDurationSec,
        maxVideoDurationSec: rr.maxVideoDurationSec,
      });

      if (isAdmin) {
        const [u, w, t, l, refs, tc, lb, pubCreators, badges] = await Promise.all([
          listUsersForAdmin(80),
          listAllWalletsForAdmin(),
          listAllTasksForAdmin(),
          listAdminLogs(),
          listAllReferralsForAdmin(150).catch(() => []),
          getTierConfigs().catch(() => DEFAULT_TIERS),
          getLeaderboardConfig().catch(() => DEFAULT_LEADERBOARD_CONFIG),
          listPublicCreators(80).catch(() => []),
          listAllUserBadges(200).catch(() => []),
        ]);
        setUsers(u);
        setWallets(w);
        setTasks(t);
        setLogs(l);
        setReferrals(refs);
        setTierDrafts(tc);
        setLbConfig({
          enabled: lb.enabled,
          topLimit: lb.topLimit,
          showCreators: lb.showCreators,
          showReferrals: lb.showReferrals,
          showEngagement: lb.showEngagement,
          showActive: lb.showActive,
          showContributors: lb.showContributors,
        });
        setCreators(pubCreators);
        setAllBadges(badges);
        if (pubCreators.length > 0) {
          setSelectedBadgeUid((prev) => prev || pubCreators[0].uid);
        }
      }
    } catch {
      showToast('Failed to load admin data', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, isModerator, showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const totalViews = useMemo(() => posts.reduce((acc, p) => acc + p.viewsCount, 0), [posts]);
  const totalCoins = useMemo(() => wallets.reduce((acc, w) => acc + w.totalEarned, 0), [wallets]);
  const pendingPosts = useMemo(() => posts.filter((p) => p.moderationStatus === 'pending'), [posts]);

  const chartData = useMemo(() => {
    const counts: Record<string, number> = {
      approved: 0,
      followers: 0,
      private: 0,
      pending: 0,
      rejected: 0,
      removed: 0,
    };
    for (const p of posts) {
      counts[p.moderationStatus] = (counts[p.moderationStatus] || 0) + 1;
    }
    return [
      { status: 'Approved', count: counts.approved },
      { status: 'Followers', count: counts.followers },
      { status: 'Private', count: counts.private },
      { status: 'Pending', count: counts.pending },
      { status: 'Rejected', count: counts.rejected },
      { status: 'Removed', count: counts.removed },
    ];
  }, [posts]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) => u.email.toLowerCase().includes(q) || u.uid.toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  if (!isModerator || !profile) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#244438] bg-[#172B23] text-[#F8FAFC]">
          <Shield className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">Restricted Area</h1>
        <p className="mt-2 text-sm text-[#94A3B8]">
          This dashboard requires Moderator or Administrator privileges.
        </p>
      </div>
    );
  }

  const actorEmail = privateUser?.email || '';

  const handleModerate = async (post: Post, status: Post['moderationStatus']) => {
    await moderatePost(post.id, status, `Set to ${status} by staff`, profile.uid, actorEmail, post.authorUid);
    setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, moderationStatus: status } : p)));
    showToast(`Post ${status}`, 'success');
  };

  const handleUserStatus = async (uid: string, status: PrivateUser['status']) => {
    await updateUserStatus(uid, status, profile.uid, actorEmail);
    setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, status } : u)));
    showToast(`User status updated to ${status}`, 'success');
  };

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      await saveRewardRules(rules, profile.uid, actorEmail);
      showToast('Reward rules saved', 'success');
    } finally {
      setSavingRules(false);
    }
  };

  const handleCreateTask = async () => {
    if (!newTaskTitle.trim() || !newTaskDesc.trim()) {
      showToast('Missing fields', 'error', 'Enter a task title and description.');
      return;
    }
    await saveTask(
      {
        id: '',
        title: newTaskTitle.trim(),
        description: newTaskDesc.trim(),
        category: newTaskCategory,
        targetCount: Math.max(1, Number(newTaskTarget)),
        rewardCoins: Math.max(1, Math.min(2000, Number(newTaskReward))),
        dailyLimit: newTaskDaily,
        isActive: true,
        startDate: '2026-01-01',
        endDate: '2027-12-31',
      },
      profile.uid,
      actorEmail,
      true
    );
    setNewTaskTitle('');
    setNewTaskDesc('');
    showToast('Task created', 'success');
    await loadAll();
  };

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      await seedDefaultRulesAndTasks(profile.uid, actorEmail);
      showToast('Default rules and 6 starter tasks created', 'success');
      await loadAll();
    } catch {
      showToast('Could not initialize defaults', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleReferralStatus = async (referredUid: string, status: ReferralRecord['status']) => {
    await adminUpdateReferralStatus(referredUid, status, profile.uid, actorEmail);
    setReferrals((prev) => prev.map((r) => (r.referredUid === referredUid ? { ...r, status } : r)));
    showToast(`Referral marked ${status}`, 'success');
  };

  const handleSaveTiers = async () => {
    setSavingTiers(true);
    try {
      await saveTierConfigs(tierDrafts, profile.uid, actorEmail);
      await reloadTiers();
      showToast('VIP tiers saved & live', 'success');
    } catch {
      showToast('Could not save VIP tiers', 'error');
    } finally {
      setSavingTiers(false);
    }
  };

  const handleSaveLbConfig = async () => {
    setSavingLb(true);
    try {
      await saveLeaderboardConfig(lbConfig, profile.uid, actorEmail);
      showToast('Leaderboard settings saved', 'success');
    } catch {
      showToast('Could not save leaderboard settings', 'error');
    } finally {
      setSavingLb(false);
    }
  };

  const handleToggleSpecialBadge = async (targetUid: string, badgeId: SpecialBadgeId, badgeName: string, currentlyHas: boolean) => {
    try {
      if (currentlyHas) {
        await revokeSpecialBadge(targetUid, badgeId, profile.uid, actorEmail);
        setAllBadges((prev) => prev.filter((b) => !(b.uid === targetUid && b.badgeId === badgeId)));
        showToast(`Revoked ${badgeName}`, 'info');
      } else {
        await grantSpecialBadge(targetUid, badgeId, badgeName, profile.uid, actorEmail);
        setAllBadges((prev) => [
          ...prev,
          { id: `${targetUid}_${badgeId}`, uid: targetUid, badgeId, grantedByUid: profile.uid },
        ]);
        showToast(`Granted ${badgeName}`, 'success');
      }
    } catch {
      showToast('Could not update badge', 'error');
    }
  };

  const handleToggleVerified = async (target: PublicProfile) => {
    const next = !target.isVerified;
    try {
      await setUserVerified(target.uid, next, profile.uid, actorEmail);
      setCreators((prev) => prev.map((c) => (c.uid === target.uid ? { ...c, isVerified: next } : c)));
      showToast(next ? `Verified @${target.username}` : `Removed verification from @${target.username}`, 'success');
    } catch {
      showToast('Could not update verification', 'error');
    }
  };

  const allTabs: Array<{ id: AdminTab; label: string; icon: typeof Shield; adminOnly?: boolean }> = [
    { id: 'overview', label: 'Overview', icon: Shield },
    { id: 'moderation', label: `Moderation (${pendingPosts.length})`, icon: Film },
    { id: 'users', label: 'Users', icon: Users, adminOnly: true },
    { id: 'rewards', label: 'Rewards', icon: Coins, adminOnly: true },
    { id: 'referrals', label: `Referrals (${referrals.length})`, icon: Gift, adminOnly: true },
    { id: 'tiers', label: 'Tiers & Badges', icon: Crown, adminOnly: true },
    { id: 'tasks', label: 'Tasks', icon: CheckSquare, adminOnly: true },
    { id: 'expansion', label: 'Platform & AI', icon: Award, adminOnly: true },
    { id: 'logs', label: 'Audit Logs', icon: FileText, adminOnly: true },
  ];
  const tabs = allTabs.filter((t) => !t.adminOnly || isAdmin);

  return (
    <div className="animate-view-in mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex flex-col gap-4 border-b border-[#244438] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="vr-page-title sm:text-3xl">
            Admin Console
          </h1>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Moderation, reward rules, challenges, users, and audit logs.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedDefaults()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#D4AF37]/45 bg-[#D4AF37]/14 px-4 text-xs font-semibold text-[#F3D986] transition-colors hover:bg-[#EFE7D2] disabled:opacity-60"
          >
            <Database className="h-3.5 w-3.5" />
            {seeding ? 'Initializing...' : 'Initialize Starter Tasks & Rules'}
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="mt-5 flex flex-wrap items-center gap-1 rounded-xl border border-[#244438] bg-[#162821] p-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
 tab === t.id
 ? 'bg-[#2563EB]/16 text-[#60A5FA] shadow-sm'
 : 'text-[#94A3B8] hover:text-[#F8FAFC]'
 }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="vr-skeleton mt-6 h-48 rounded-2xl" />
      ) : (
        <div className="mt-6 space-y-6">
          {/* OVERVIEW */}
          {tab === 'overview' && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: 'Total Users', value: isAdmin ? users.length : 'Staff', accent: 'text-[#F8FAFC]' },
                  { label: 'Total Posts', value: posts.length, accent: 'text-[#60A5FA]' },
                  { label: 'Total Views', value: formatCompactNumber(totalViews), accent: 'text-[#34D399]' },
                  { label: 'Coins Distributed', value: isAdmin ? formatCompactNumber(totalCoins) : 'Staff', accent: 'text-[#F3D986]' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="vr-card vr-card-interactive vr-card-enter p-5"
                  >
                    <p className="text-xs text-[#94A3B8]">{stat.label}</p>
                    <p className={`mt-2 font-mono text-2xl font-bold tabular-nums ${stat.accent}`}>{stat.value}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6 shadow-[var(--vr-shadow)]">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">Content Moderation Breakdown</h2>
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#10B981" opacity={0.2} />
                      <XAxis dataKey="status" tick={{ fontSize: 12, fill: '#94A3B8' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#94A3B8' }} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #244438',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" fill="#10B981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          )}

          {/* MODERATION */}
          {tab === 'moderation' && (
            <div className="space-y-6">
              <section className="overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 shadow-[var(--vr-shadow)]">
                <div className="border-b border-[#244438] p-5">
                  <h2 className="font-display text-base font-semibold text-[#F8FAFC]">Uploaded Posts Queue</h2>
                </div>
                {posts.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#94A3B8]">No uploads yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#244438] bg-[#14271F]/88 text-xs text-[#94A3B8]">
                        <tr>
                          <th className="px-5 py-3 font-medium">Creator</th>
                          <th className="px-5 py-3 font-medium">Type</th>
                          <th className="px-5 py-3 font-medium">Caption</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          <th className="px-5 py-3 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#244438]">
                        {posts.map((p) => (
                          <tr key={p.id} className="hover:bg-[#0B1411]">
                            <td className="px-5 py-3 font-medium text-[#F8FAFC]">@{p.authorUsername}</td>
                            <td className="px-5 py-3 text-xs capitalize text-[#94A3B8]">
                              {p.mediaType} {p.mediaType === 'reel' ? `(${Math.round(p.durationSec)}s)` : ''}
                            </td>
                            <td className="max-w-xs truncate px-5 py-3 text-xs text-[#94A3B8]">
                              {p.caption || 'No caption'}
                            </td>
                            <td className="px-5 py-3 text-xs font-medium capitalize text-[#F0FDF4]">
                              {p.moderationStatus}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Approve"
                                  onClick={() => void handleModerate(p, 'approved')}
                                  className="rounded-lg bg-[#172B23] p-1.5 text-[#34D399] hover:bg-[#1C382C]"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Reject"
                                  onClick={() => void handleModerate(p, 'rejected')}
                                  className="rounded-lg bg-[#D4AF37]/14 p-1.5 text-[#F3D986] hover:bg-[#EFE7D2]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Remove"
                                  onClick={() => void handleModerate(p, 'removed')}
                                  className="rounded-lg bg-[#C94A4A]/12 p-1.5 text-[#FCA5A5] hover:bg-[#C94A4A]/20"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 shadow-[var(--vr-shadow)]">
                <div className="border-b border-[#244438] p-5">
                  <h2 className="font-display text-base font-semibold text-[#F8FAFC]">User Reports ({reports.length})</h2>
                </div>
                {reports.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#94A3B8]">No reports open.</p>
                ) : (
                  <div className="divide-y divide-[#244438]">
                    {reports.map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                        <div>
                          <p className="text-sm font-medium text-[#F0FDF4]">
                            {r.reason} · <span className="text-xs text-[#94A3B8]">{r.targetType} {r.targetId}</span>
                          </p>
                          <p className="text-xs text-[#94A3B8]">
                            {r.details || 'No additional details'} · Status: {r.status}
                          </p>
                        </div>
                        {r.status === 'open' && (
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await resolveReport(r.id, 'resolved', profile.uid, actorEmail);
                                setReports((prev) =>
                                  prev.map((x) => (x.id === r.id ? { ...x, status: 'resolved' } : x))
                                );
                                showToast('Report resolved', 'success');
                              }}
                              className="rounded-lg bg-[#10B981] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E6D4E]"
                            >
                              Resolve
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await resolveReport(r.id, 'dismissed', profile.uid, actorEmail);
                                setReports((prev) =>
                                  prev.map((x) => (x.id === r.id ? { ...x, status: 'dismissed' } : x))
                                );
                                showToast('Report dismissed', 'info');
                              }}
                              className="rounded-lg border border-[#244438] px-3 py-1.5 text-xs font-medium text-[#F0FDF4] hover:bg-[#0B1411]"
                            >
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* USERS */}
          {tab === 'users' && isAdmin && (
            <section className="overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 shadow-[var(--vr-shadow)]">
              <div className="flex flex-col gap-3 border-b border-[#244438] p-5 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">Registered Users ({users.length})</h2>
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search email or UID..."
                  className="vr-input px-3 py-2 text-xs"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#244438] bg-[#14271F]/88 text-xs text-[#94A3B8]">
                    <tr>
                      <th className="px-5 py-3 font-medium">Email</th>
                      <th className="px-5 py-3 font-medium">Verified</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#244438]">
                    {filteredUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-[#0B1411]">
                        <td className="px-5 py-3 font-medium text-[#F0FDF4]">{u.email}</td>
                        <td className="px-5 py-3 text-xs text-[#94A3B8]">{u.emailVerified ? 'Yes' : 'No'}</td>
                        <td className="px-5 py-3 text-xs capitalize text-[#94A3B8]">{u.status}</td>
                        <td className="px-5 py-3 text-right">
                          <select
                            value={u.status}
                            onChange={(e) => void handleUserStatus(u.uid, e.target.value as PrivateUser['status'])}
                            className="rounded-lg border border-[#244438] bg-[#0B1411] px-2.5 py-1 text-xs text-[#F0FDF4] focus:border-[#10B981] focus:outline-none"
                          >
                            <option value="active">Active</option>
                            <option value="suspended">Suspended</option>
                            <option value="blocked">Blocked</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* REWARDS CONFIG */}
          {tab === 'rewards' && isAdmin && (
            <section className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6 shadow-[var(--vr-shadow)]">
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">Reward Amounts & Limits</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {([
                  ['signupReward', 'Welcome Signup Reward'],
                  ['dailyLoginReward', 'Daily Login Reward'],
                  ['videoWatchReward', 'Eligible Watch Reward'],
                  ['likeReward', 'Like Reward'],
                  ['commentReward', 'Comment Reward'],
                  ['referralReward', 'Referral Reward'],
                  ['dailyEarnLimit', 'Daily Earn Cap'],
                ] as const).map(([key, label]) => (
                  <label key={key} className="block text-xs font-medium text-[#94A3B8]">
                    {label}
                    <input
                      type="number"
                      min={0}
                      value={rules[key]}
                      onChange={(e) =>
                        setRules((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value)) }))
                      }
                      className="vr-input mt-1 w-full px-3.5 py-2.5 font-mono text-sm tabular-nums"
                    />
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={savingRules}
                onClick={() => void handleSaveRules()}
                className="mt-6 min-h-[42px] rounded-xl bg-[#064E3B] px-6 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B] disabled:opacity-60"
              >
                {savingRules ? 'Saving...' : 'Save Reward Rules'}
              </button>
            </section>
          )}

          {/* REFERRALS MANAGEMENT */}
          {tab === 'referrals' && isAdmin && (
            <div className="space-y-6">
              <section className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6 shadow-[var(--vr-shadow)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                      Referral Program Settings
                    </h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Configure dual rewards for both the inviter and the new member.
                    </p>
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-[#244438] bg-[#0B1411] px-3.5 py-1.5 text-xs font-semibold text-[#F8FAFC]">
                    <input
                      type="checkbox"
                      checked={rules.referralsEnabled ?? true}
                      onChange={(e) =>
                        setRules((prev) => ({ ...prev, referralsEnabled: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#10B981]"
                    />
                    Referrals Enabled
                  </label>
                </div>

                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="block text-xs font-medium text-[#94A3B8]">
                    Inviter Reward Coins
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={rules.inviterReward ?? 100}
                      onChange={(e) => {
                        const v = Math.min(2000, Math.max(0, Number(e.target.value)));
                        setRules((prev) => ({ ...prev, inviterReward: v, referralReward: v }));
                      }}
                      className="vr-input mt-1 w-full px-3.5 py-2.5 font-mono text-sm tabular-nums"
                    />
                  </label>
                  <label className="block text-xs font-medium text-[#94A3B8]">
                    New Member Welcome Coins
                    <input
                      type="number"
                      min={0}
                      max={2000}
                      value={rules.newUserReferralReward ?? 50}
                      onChange={(e) =>
                        setRules((prev) => ({
                          ...prev,
                          newUserReferralReward: Math.min(2000, Math.max(0, Number(e.target.value))),
                        }))
                      }
                      className="vr-input mt-1 w-full px-3.5 py-2.5 font-mono text-sm tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-2 self-end rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-3 text-xs font-medium text-[#F8FAFC]">
                    <input
                      type="checkbox"
                      checked={rules.referralRequireVerified ?? true}
                      onChange={(e) =>
                        setRules((prev) => ({ ...prev, referralRequireVerified: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    Require verified email
                  </label>
                </div>

                <button
                  type="button"
                  disabled={savingRules}
                  onClick={() => void handleSaveRules()}
                  className="mt-5 min-h-[42px] rounded-xl bg-[#064E3B] px-6 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B] disabled:opacity-60"
                >
                  {savingRules ? 'Saving...' : 'Save Referral Settings'}
                </button>
              </section>

              <section className="overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 shadow-[var(--vr-shadow)]">
                <div className="border-b border-[#244438] p-5">
                  <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                    Referral Records ({referrals.length})
                  </h2>
                </div>
                {referrals.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#94A3B8]">No referral records yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#244438] bg-[#14271F]/88 text-xs text-[#94A3B8]">
                        <tr>
                          <th className="px-5 py-3 font-medium">Invited User</th>
                          <th className="px-5 py-3 font-medium">Code / Source</th>
                          <th className="px-5 py-3 font-medium">Rewards</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          <th className="px-5 py-3 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#244438]">
                        {referrals.map((r) => (
                          <tr key={r.referredUid} className="hover:bg-[#0B1411]">
                            <td className="px-5 py-3">
                              <p className="font-medium text-[#F8FAFC]">@{r.referredUsername}</p>
                              <p className="text-[11px] text-[#7C9289]">{formatTimestamp(r.createdAt)}</p>
                            </td>
                            <td className="px-5 py-3 text-xs text-[#94A3B8]">
                              <span className="font-mono font-semibold text-[#F0FDF4]">{r.referralCode}</span>
                              {r.source && <span className="block capitalize">{r.source}</span>}
                            </td>
                            <td className="px-5 py-3 font-mono text-xs tabular-nums text-[#F3D986]">
                              <div>Inviter: {r.inviterRewardCoins ?? r.rewardCoins} {r.inviterClaimed ? '(Claimed)' : ''}</div>
                              <div>Friend: {r.referredRewardCoins ?? 0} {r.referredClaimed ? '(Claimed)' : ''}</div>
                            </td>
                            <td className="px-5 py-3 text-xs font-semibold capitalize text-[#F8FAFC]">
                              {r.status}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Approve as Eligible"
                                  onClick={() => void handleReferralStatus(r.referredUid, 'eligible')}
                                  className="rounded-lg bg-[#172B23] px-2.5 py-1 text-[11px] font-semibold text-[#34D399] hover:bg-[#1C382C]"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  title="Flag as Suspicious"
                                  onClick={() => void handleReferralStatus(r.referredUid, 'flagged')}
                                  className="rounded-lg bg-[#D4AF37]/14 px-2.5 py-1 text-[11px] font-semibold text-[#F3D986] hover:bg-[#EFE7D2]"
                                >
                                  Flag
                                </button>
                                <button
                                  type="button"
                                  title="Reject"
                                  onClick={() => void handleReferralStatus(r.referredUid, 'rejected')}
                                  className="rounded-lg bg-[#C94A4A]/12 px-2.5 py-1 text-[11px] font-semibold text-[#FCA5A5] hover:bg-[#C94A4A]/20"
                                >
                                  Reject
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TIERS, BADGES & LEADERBOARD */}
          {tab === 'tiers' && isAdmin && (
            <div className="space-y-6">
              {/* 7-Tier Editor */}
              <section className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6 shadow-[var(--vr-shadow)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                      VIP Membership Tiers (7 Levels)
                    </h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Customize thresholds, upgrade bonus coins, and benefits across Bronze through Legend.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingTiers}
                    onClick={() => void handleSaveTiers()}
                    className="min-h-[40px] rounded-xl bg-[#064E3B] px-5 text-xs font-semibold text-white hover:bg-[#064E3B] disabled:opacity-60"
                  >
                    {savingTiers ? 'Saving...' : 'Save All Tiers'}
                  </button>
                </div>

                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  {tierDrafts.map((t, idx) => (
                    <div
                      key={t.id}
                      className="rounded-2xl border border-[#244438] bg-[#FAFBF9] p-4"
                    >
                      <div className="flex items-center gap-3">
                        <TierBadgeArtwork tier={t.id} className="h-9 w-9 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[#94A3B8]">
                            Tier {idx + 1} · {t.id}
                          </p>
                          <input
                            type="text"
                            value={t.name}
                            onChange={(e) =>
                              setTierDrafts((prev) =>
                                prev.map((x) => (x.id === t.id ? { ...x, name: e.target.value } : x))
                              )
                            }
                            className="vr-input mt-0.5 w-full bg-[#12221B]/90 px-2.5 py-1 text-xs font-semibold text-[#F8FAFC]"
                          />
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        <label className="text-[11px] text-[#94A3B8]">
                          Min Coins
                          <input
                            type="number"
                            min={0}
                            value={t.minCoinsEarned}
                            onChange={(e) =>
                              setTierDrafts((prev) =>
                                prev.map((x) =>
                                  x.id === t.id ? { ...x, minCoinsEarned: Math.max(0, Number(e.target.value)) } : x
                                )
                              )
                            }
                            className="vr-input mt-0.5 w-full bg-[#12221B]/90 px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </label>
                        <label className="text-[11px] text-[#94A3B8]">
                          Min Referrals
                          <input
                            type="number"
                            min={0}
                            value={t.minReferrals}
                            onChange={(e) =>
                              setTierDrafts((prev) =>
                                prev.map((x) =>
                                  x.id === t.id ? { ...x, minReferrals: Math.max(0, Number(e.target.value)) } : x
                                )
                              )
                            }
                            className="vr-input mt-0.5 w-full bg-[#12221B]/90 px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </label>
                        <label className="text-[11px] text-[#94A3B8]">
                          Min Posts
                          <input
                            type="number"
                            min={0}
                            value={t.minPosts}
                            onChange={(e) =>
                              setTierDrafts((prev) =>
                                prev.map((x) =>
                                  x.id === t.id ? { ...x, minPosts: Math.max(0, Number(e.target.value)) } : x
                                )
                              )
                            }
                            className="vr-input mt-0.5 w-full bg-[#12221B]/90 px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </label>
                        <label className="text-[11px] text-[#94A3B8]">
                          Min Likes
                          <input
                            type="number"
                            min={0}
                            value={t.minLikesReceived}
                            onChange={(e) =>
                              setTierDrafts((prev) =>
                                prev.map((x) =>
                                  x.id === t.id ? { ...x, minLikesReceived: Math.max(0, Number(e.target.value)) } : x
                                )
                              )
                            }
                            className="vr-input mt-0.5 w-full bg-[#12221B]/90 px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </label>
                        <label className="text-[11px] text-[#94A3B8] sm:col-span-2">
                          Upgrade Bonus Coins
                          <input
                            type="number"
                            min={0}
                            max={1500}
                            value={t.bonusCoins}
                            onChange={(e) =>
                              setTierDrafts((prev) =>
                                prev.map((x) =>
                                  x.id === t.id
                                    ? { ...x, bonusCoins: Math.min(1500, Math.max(0, Number(e.target.value))) }
                                    : x
                                )
                              )
                            }
                            className="vr-input mt-0.5 w-full bg-[#12221B]/90 px-2 py-1 font-mono text-xs tabular-nums"
                          />
                        </label>
                      </div>

                      <label className="mt-2.5 block text-[11px] text-[#94A3B8]">
                        Benefits (one per line)
                        <textarea
                          rows={2}
                          value={t.benefits.join('\n')}
                          onChange={(e) =>
                            setTierDrafts((prev) =>
                              prev.map((x) =>
                                x.id === t.id
                                  ? { ...x, benefits: e.target.value.split('\n').slice(0, 8) }
                                  : x
                              )
                            )
                          }
                          className="vr-input mt-0.5 w-full bg-[#12221B]/90 px-2.5 py-1.5 text-[11px]"
                        />
                      </label>
                    </div>
                  ))}
                </div>
              </section>

              {/* Special Badges & Verification Assignment */}
              <section className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6 shadow-[var(--vr-shadow)]">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-base font-semibold text-[#F8FAFC]">
                      <Award className="h-4 w-4 text-[#D4AF37]" />
                      Grant Special Badges &amp; Verification
                    </h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Select a member to award or revoke official recognition badges.
                    </p>
                  </div>
                  <input
                    type="search"
                    value={badgeUserSearch}
                    onChange={(e) => setBadgeUserSearch(e.target.value)}
                    placeholder="Filter member username..."
                    className="vr-input px-3 py-1.5 text-xs sm:w-56"
                  />
                </div>

                {(() => {
                  const q = badgeUserSearch.trim().toLowerCase();
                  const filtered = q
                    ? creators.filter(
                        (c) =>
                          c.username.toLowerCase().includes(q) ||
                          c.displayName.toLowerCase().includes(q)
                      )
                    : creators;
                  const target =
                    filtered.find((c) => c.uid === selectedBadgeUid) ||
                    creators.find((c) => c.uid === selectedBadgeUid) ||
                    filtered[0];
                  const targetBadges = new Set(
                    target ? allBadges.filter((b) => b.uid === target.uid).map((b) => b.badgeId) : []
                  );

                  return (
                    <div className="mt-4 grid gap-4 lg:grid-cols-[260px_1fr]">
                      <div className="max-h-72 space-y-1 overflow-y-auto rounded-xl border border-[#244438] bg-[#FAFBF9] p-2">
                        {filtered.length === 0 ? (
                          <p className="p-4 text-center text-xs text-[#94A3B8]">No members found.</p>
                        ) : (
                          filtered.map((c) => (
                            <button
                              key={c.uid}
                              type="button"
                              onClick={() => setSelectedBadgeUid(c.uid)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                                target?.uid === c.uid
                                  ? 'bg-[#2563EB]/16 font-semibold text-[#60A5FA]'
                                  : 'text-[#F0FDF4] hover:bg-[#12221B]/90'
                              }`}
                            >
                              <span className="truncate">
                                {c.displayName} <span className="text-[#94A3B8]">@{c.username}</span>
                              </span>
                              {c.isVerified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />}
                            </button>
                          ))
                        )}
                      </div>

                      {target ? (
                        <div className="rounded-xl border border-[#244438] bg-[#FAFBF9] p-4">
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#244438] pb-3">
                            <div>
                              <p className="text-sm font-bold text-[#F8FAFC]">{target.displayName}</p>
                              <p className="text-xs text-[#94A3B8]">@{target.username}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleToggleVerified(target)}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                                target.isVerified
                                  ? 'border-[#2563EB] bg-[#2563EB]/16 text-[#60A5FA]'
                                  : 'border-[#244438] bg-[#12221B]/90 text-[#F8FAFC] hover:bg-[#2563EB]/16'
                              }`}
                            >
                              <BadgeCheck className="h-3.5 w-3.5" />
                              {target.isVerified ? 'Verified ✓' : 'Verify Account'}
                            </button>
                          </div>

                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            {SPECIAL_BADGES.map((b) => {
                              const has = targetBadges.has(b.id);
                              return (
                                <button
                                  key={b.id}
                                  type="button"
                                  onClick={() => void handleToggleSpecialBadge(target.uid, b.id, b.name, has)}
                                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                                    has
                                      ? 'border-[#10B981] bg-[#172B23] text-[#F8FAFC]'
                                      : 'border-[#244438] bg-[#12221B]/90 text-[#CBD5E1] hover:border-[#10B981]/45'
                                  }`}
                                >
                                  <span className="truncate font-semibold">{b.name}</span>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      has ? 'bg-[#10B981] text-white' : 'bg-[#162821] text-[#94A3B8]'
                                    }`}
                                  >
                                    {has ? 'Granted' : 'Grant'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : (
                        <p className="p-6 text-center text-xs text-[#94A3B8]">Select a user to manage badges.</p>
                      )}
                    </div>
                  );
                })()}
              </section>

              {/* Leaderboard Settings */}
              <section className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6 shadow-[var(--vr-shadow)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                      Leaderboard Settings
                    </h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Control visibility of public rankings and how many creators appear.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingLb}
                    onClick={() => void handleSaveLbConfig()}
                    className="min-h-[40px] rounded-xl bg-[#064E3B] px-5 text-xs font-semibold text-white hover:bg-[#064E3B] disabled:opacity-60"
                  >
                    {savingLb ? 'Saving...' : 'Save Leaderboard Config'}
                  </button>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <label className="flex items-center gap-2 rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-xs font-semibold text-[#F8FAFC]">
                    <input
                      type="checkbox"
                      checked={lbConfig.enabled}
                      onChange={(e) => setLbConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
                      className="h-4 w-4 accent-[#10B981]"
                    />
                    Leaderboards Enabled
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-xs text-[#F0FDF4]">
                    <input
                      type="checkbox"
                      checked={lbConfig.showCreators}
                      onChange={(e) => setLbConfig((prev) => ({ ...prev, showCreators: e.target.checked }))}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    Show Top Creators
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-xs text-[#F0FDF4]">
                    <input
                      type="checkbox"
                      checked={lbConfig.showReferrals}
                      onChange={(e) => setLbConfig((prev) => ({ ...prev, showReferrals: e.target.checked }))}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    Show Most Referrals
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-xs text-[#F0FDF4]">
                    <input
                      type="checkbox"
                      checked={lbConfig.showEngagement}
                      onChange={(e) => setLbConfig((prev) => ({ ...prev, showEngagement: e.target.checked }))}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    Show Top Engagement
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-xs text-[#F0FDF4]">
                    <input
                      type="checkbox"
                      checked={lbConfig.showActive}
                      onChange={(e) => setLbConfig((prev) => ({ ...prev, showActive: e.target.checked }))}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    Show Most Active
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-xs text-[#F0FDF4]">
                    <input
                      type="checkbox"
                      checked={lbConfig.showContributors}
                      onChange={(e) => setLbConfig((prev) => ({ ...prev, showContributors: e.target.checked }))}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    Show Top Contributors
                  </label>
                  <label className="text-xs font-medium text-[#94A3B8]">
                    Max Ranked Entries (5–100)
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={lbConfig.topLimit}
                      onChange={(e) =>
                        setLbConfig((prev) => ({
                          ...prev,
                          topLimit: Math.min(100, Math.max(5, Number(e.target.value))),
                        }))
                      }
                      className="vr-input mt-1 w-full px-3 py-2 font-mono text-sm tabular-nums"
                    />
                  </label>
                </div>
              </section>
            </div>
          )}

          {/* TASKS */}
          {tab === 'tasks' && isAdmin && (
            <div className="space-y-6">
              <section className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6 shadow-[var(--vr-shadow)]">
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-[#F8FAFC]">
                  <Plus className="h-4 w-4 text-[#34D399]" />
                  Create Challenge
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Task title"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    className="rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-sm text-[#F0FDF4] placeholder:text-[#7C9289] focus:border-[#10B981] focus:outline-none"
                  />
                  <select
                    value={newTaskCategory}
                    onChange={(e) => setNewTaskCategory(e.target.value as TaskItem['category'])}
                    className="rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-sm text-[#F0FDF4] focus:border-[#10B981] focus:outline-none"
                  >
                    <option value="daily">Daily</option>
                    <option value="profile">Profile</option>
                    <option value="watch">Watch</option>
                    <option value="like">Like</option>
                    <option value="comment">Comment</option>
                    <option value="follow">Follow</option>
                    <option value="referral">Referral</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Short description"
                    value={newTaskDesc}
                    onChange={(e) => setNewTaskDesc(e.target.value)}
                    className="rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2.5 text-sm text-[#F0FDF4] placeholder:text-[#7C9289] focus:border-[#10B981] focus:outline-none sm:col-span-2"
                  />
                  <label className="text-xs text-[#94A3B8]">
                    Target Count
                    <input
                      type="number"
                      min={1}
                      value={newTaskTarget}
                      onChange={(e) => setNewTaskTarget(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2 font-mono text-sm text-[#F0FDF4] focus:border-[#10B981] focus:outline-none"
                    />
                  </label>
                  <label className="text-xs text-[#94A3B8]">
                    Reward Coins
                    <input
                      type="number"
                      min={1}
                      value={newTaskReward}
                      onChange={(e) => setNewTaskReward(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2 font-mono text-sm text-[#F0FDF4] focus:border-[#10B981] focus:outline-none"
                    />
                  </label>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-[#F0FDF4]">
                    <input
                      type="checkbox"
                      checked={newTaskDaily}
                      onChange={(e) => setNewTaskDaily(e.target.checked)}
                      className="h-4 w-4 accent-[#2563EB]"
                    />
                    Repeatable daily
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleCreateTask()}
                    className="rounded-xl bg-[#064E3B] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#064E3B]"
                  >
                    Create Task
                  </button>
                </div>
              </section>

              <section className="divide-y divide-[#244438] overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 shadow-[var(--vr-shadow)]">
                {tasks.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#94A3B8]">No tasks created yet.</p>
                ) : (
                  tasks.map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="text-sm font-semibold text-[#F8FAFC]">{t.title}</p>
                        <p className="text-xs text-[#94A3B8]">
                          {t.category} · <span className="text-[#F3D986]">+{t.rewardCoins} coins</span> · Target {t.targetCount}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await toggleTaskActive(t.id, !t.isActive, profile.uid, actorEmail);
                          setTasks((prev) =>
                            prev.map((x) => (x.id === t.id ? { ...x, isActive: !x.isActive } : x))
                          );
                        }}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
 t.isActive
 ? 'bg-[#172B23] text-[#34D399]'
 : 'bg-[#162821] text-[#94A3B8]'
 }`}
                      >
                        {t.isActive ? 'Active' : 'Inactive'}
                      </button>
                    </div>
                  ))
                )}
              </section>
            </div>
          )}

          {/* PLATFORM EXPANSION, ECONOMY, GIFTS & INTEGRATIONS */}
          {tab === 'expansion' && isAdmin && <AdminExpansionPanel />}

          {/* AUDIT LOGS */}
          {tab === 'logs' && isAdmin && (
            <section className="overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90 shadow-[var(--vr-shadow)]">
              <div className="border-b border-[#244438] p-5">
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">Admin Activity Logs</h2>
              </div>
              {logs.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#94A3B8]">No admin actions recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#244438]">
                  {logs.map((l) => (
                    <div key={l.id} className="px-5 py-3.5">
                      <p className="text-sm font-medium capitalize text-[#F0FDF4]">{l.action.replace(/_/g, ' ')}</p>
                      <p className="text-xs text-[#94A3B8]">
                        {l.details} · {l.actorEmail} · {formatTimestamp(l.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
