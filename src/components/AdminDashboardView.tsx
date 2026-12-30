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
import { useToast } from '../contexts/ToastContext.tsx';
import {
  getRewardRulesSafe,
  listAdminLogs,
  listAllPostsForAdmin,
  listAllTasksForAdmin,
  listAllWalletsForAdmin,
  listReportsForAdmin,
  listUsersForAdmin,
  moderatePost,
  resolveReport,
  saveRewardRules,
  saveTask,
  seedDefaultRulesAndTasks,
  toggleTaskActive,
  updateUserStatus,
} from '../lib/db.ts';
import { DEFAULT_REWARD_RULES, formatCompactNumber, formatTimestamp } from '../lib/validation.ts';
import type {
  AdminActivityLog,
  Post,
  PrivateUser,
  ReportRecord,
  RewardRules,
  TaskItem,
  Wallet,
} from '../types.ts';

type AdminTab = 'overview' | 'users' | 'moderation' | 'rewards' | 'tasks' | 'logs';

export function AdminDashboardView() {
  const { profile, privateUser, isAdmin, isModerator } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<PrivateUser[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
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
        dailyEarnLimit: rr.dailyEarnLimit,
        minVideoDurationSec: rr.minVideoDurationSec,
        maxVideoDurationSec: rr.maxVideoDurationSec,
      });

      if (isAdmin) {
        const [u, w, t, l] = await Promise.all([
          listUsersForAdmin(80),
          listAllWalletsForAdmin(),
          listAllTasksForAdmin(),
          listAdminLogs(),
        ]);
        setUsers(u);
        setWallets(w);
        setTasks(t);
        setLogs(l);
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
    const counts = { approved: 0, pending: 0, rejected: 0, removed: 0 };
    for (const p of posts) {
      counts[p.moderationStatus] = (counts[p.moderationStatus] || 0) + 1;
    }
    return [
      { status: 'Approved', count: counts.approved },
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
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#DCE5DF] bg-[#EAF2ED] text-[#123C32]">
          <Shield className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#123C32]">Restricted Area</h1>
        <p className="mt-2 text-sm text-[#68756E]">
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

  const allTabs: Array<{ id: AdminTab; label: string; icon: typeof Shield; adminOnly?: boolean }> = [
    { id: 'overview', label: 'Overview', icon: Shield },
    { id: 'moderation', label: `Moderation (${pendingPosts.length})`, icon: Film },
    { id: 'users', label: 'Users', icon: Users, adminOnly: true },
    { id: 'rewards', label: 'Rewards', icon: Coins, adminOnly: true },
    { id: 'tasks', label: 'Tasks', icon: CheckSquare, adminOnly: true },
    { id: 'logs', label: 'Audit Logs', icon: FileText, adminOnly: true },
  ];
  const tabs = allTabs.filter((t) => !t.adminOnly || isAdmin);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex flex-col gap-4 border-b border-[#DCE5DF] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#123C32] sm:text-3xl">
            Admin Console
          </h1>
          <p className="mt-1 text-sm text-[#68756E]">
            Moderation, reward rules, challenges, users, and audit logs.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedDefaults()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#D6B76A]/45 bg-[#F5F0E4] px-4 text-xs font-semibold text-[#9A782C] transition-colors hover:bg-[#EFE7D2] disabled:opacity-60"
          >
            <Database className="h-3.5 w-3.5" />
            {seeding ? 'Initializing...' : 'Initialize Starter Tasks & Rules'}
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="mt-5 flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5DF] bg-[#EEF2EF] p-1">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex min-h-[38px] items-center gap-2 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
 tab === t.id
 ? 'bg-[#EAF1FF] text-[#1769E8] shadow-sm'
 : 'text-[#68756E] hover:text-[#123C32]'
 }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="mt-6 h-48 animate-pulse rounded-2xl bg-[#EEF2EF]" />
      ) : (
        <div className="mt-6 space-y-6">
          {/* OVERVIEW */}
          {tab === 'overview' && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: 'Total Users', value: isAdmin ? users.length : 'Staff', accent: 'text-[#123C32]' },
                  { label: 'Total Posts', value: posts.length, accent: 'text-[#1769E8]' },
                  { label: 'Total Views', value: formatCompactNumber(totalViews), accent: 'text-[#26845F]' },
                  { label: 'Coins Distributed', value: isAdmin ? formatCompactNumber(totalCoins) : 'Staff', accent: 'text-[#9A782C]' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-2xl border border-[#DCE5DF] bg-white p-5 shadow-[var(--vr-shadow)]"
                  >
                    <p className="text-xs text-[#68756E]">{stat.label}</p>
                    <p className={`mt-2 font-mono text-2xl font-bold tabular-nums ${stat.accent}`}>{stat.value}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-[#DCE5DF] bg-white p-6 shadow-[var(--vr-shadow)]">
                <h2 className="font-display text-base font-semibold text-[#123C32]">Content Moderation Breakdown</h2>
                <div className="mt-4 h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#26845F" opacity={0.2} />
                      <XAxis dataKey="status" tick={{ fontSize: 12, fill: '#68756E' }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#68756E' }} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #DCE5DF',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="count" fill="#26845F" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </>
          )}

          {/* MODERATION */}
          {tab === 'moderation' && (
            <div className="space-y-6">
              <section className="overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-[var(--vr-shadow)]">
                <div className="border-b border-[#DCE5DF] p-5">
                  <h2 className="font-display text-base font-semibold text-[#123C32]">Uploaded Posts Queue</h2>
                </div>
                {posts.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#68756E]">No uploads yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#DCE5DF] bg-[#FAF9F5] text-xs text-[#68756E]">
                        <tr>
                          <th className="px-5 py-3 font-medium">Creator</th>
                          <th className="px-5 py-3 font-medium">Type</th>
                          <th className="px-5 py-3 font-medium">Caption</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          <th className="px-5 py-3 text-right font-medium">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE5DF]">
                        {posts.map((p) => (
                          <tr key={p.id} className="hover:bg-[#F5F7F5]">
                            <td className="px-5 py-3 font-medium text-[#123C32]">@{p.authorUsername}</td>
                            <td className="px-5 py-3 text-xs capitalize text-[#68756E]">
                              {p.mediaType} {p.mediaType === 'reel' ? `(${Math.round(p.durationSec)}s)` : ''}
                            </td>
                            <td className="max-w-xs truncate px-5 py-3 text-xs text-[#68756E]">
                              {p.caption || 'No caption'}
                            </td>
                            <td className="px-5 py-3 text-xs font-medium capitalize text-[#17251F]">
                              {p.moderationStatus}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="Approve"
                                  onClick={() => void handleModerate(p, 'approved')}
                                  className="rounded-lg bg-[#EAF2ED] p-1.5 text-[#26845F] hover:bg-[#D8EAE0]"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Reject"
                                  onClick={() => void handleModerate(p, 'rejected')}
                                  className="rounded-lg bg-[#F5F0E4] p-1.5 text-[#9A782C] hover:bg-[#EFE7D2]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="Remove"
                                  onClick={() => void handleModerate(p, 'removed')}
                                  className="rounded-lg bg-[#C94A4A]/12 p-1.5 text-[#C94A4A] hover:bg-[#C94A4A]/20"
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

              <section className="overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-[var(--vr-shadow)]">
                <div className="border-b border-[#DCE5DF] p-5">
                  <h2 className="font-display text-base font-semibold text-[#123C32]">User Reports ({reports.length})</h2>
                </div>
                {reports.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#68756E]">No reports open.</p>
                ) : (
                  <div className="divide-y divide-[#DCE5DF]">
                    {reports.map((r) => (
                      <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                        <div>
                          <p className="text-sm font-medium text-[#17251F]">
                            {r.reason} · <span className="text-xs text-[#68756E]">{r.targetType} {r.targetId}</span>
                          </p>
                          <p className="text-xs text-[#68756E]">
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
                              className="rounded-lg bg-[#26845F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E6D4E]"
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
                              className="rounded-lg border border-[#DCE5DF] px-3 py-1.5 text-xs font-medium text-[#17251F] hover:bg-[#F5F7F5]"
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
            <section className="overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-[var(--vr-shadow)]">
              <div className="flex flex-col gap-3 border-b border-[#DCE5DF] p-5 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="font-display text-base font-semibold text-[#123C32]">Registered Users ({users.length})</h2>
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search email or UID..."
                  className="rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3 py-2 text-xs text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#DCE5DF] bg-[#FAF9F5] text-xs text-[#68756E]">
                    <tr>
                      <th className="px-5 py-3 font-medium">Email</th>
                      <th className="px-5 py-3 font-medium">Verified</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE5DF]">
                    {filteredUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-[#F5F7F5]">
                        <td className="px-5 py-3 font-medium text-[#17251F]">{u.email}</td>
                        <td className="px-5 py-3 text-xs text-[#68756E]">{u.emailVerified ? 'Yes' : 'No'}</td>
                        <td className="px-5 py-3 text-xs capitalize text-[#68756E]">{u.status}</td>
                        <td className="px-5 py-3 text-right">
                          <select
                            value={u.status}
                            onChange={(e) => void handleUserStatus(u.uid, e.target.value as PrivateUser['status'])}
                            className="rounded-lg border border-[#DCE5DF] bg-[#F5F7F5] px-2.5 py-1 text-xs text-[#17251F] focus:border-[#26845F] focus:outline-none"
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
            <section className="rounded-2xl border border-[#DCE5DF] bg-white p-6 shadow-[var(--vr-shadow)]">
              <h2 className="font-display text-base font-semibold text-[#123C32]">Reward Amounts & Limits</h2>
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
                  <label key={key} className="block text-xs font-medium text-[#68756E]">
                    {label}
                    <input
                      type="number"
                      min={0}
                      value={rules[key]}
                      onChange={(e) =>
                        setRules((prev) => ({ ...prev, [key]: Math.max(0, Number(e.target.value)) }))
                      }
                      className="mt-1 w-full rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2.5 font-mono text-sm tabular-nums text-[#17251F] focus:border-[#26845F] focus:outline-none"
                    />
                  </label>
                ))}
              </div>
              <button
                type="button"
                disabled={savingRules}
                onClick={() => void handleSaveRules()}
                className="mt-6 min-h-[42px] rounded-xl bg-[#123C32] px-6 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D] disabled:opacity-60"
              >
                {savingRules ? 'Saving...' : 'Save Reward Rules'}
              </button>
            </section>
          )}

          {/* TASKS */}
          {tab === 'tasks' && isAdmin && (
            <div className="space-y-6">
              <section className="rounded-2xl border border-[#DCE5DF] bg-white p-6 shadow-[var(--vr-shadow)]">
                <h2 className="flex items-center gap-2 font-display text-base font-semibold text-[#123C32]">
                  <Plus className="h-4 w-4 text-[#26845F]" />
                  Create Challenge
                </h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Task title"
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    className="rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2.5 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none"
                  />
                  <select
                    value={newTaskCategory}
                    onChange={(e) => setNewTaskCategory(e.target.value as TaskItem['category'])}
                    className="rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2.5 text-sm text-[#17251F] focus:border-[#26845F] focus:outline-none"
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
                    className="rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2.5 text-sm text-[#17251F] placeholder:text-[#84928B] focus:border-[#26845F] focus:outline-none sm:col-span-2"
                  />
                  <label className="text-xs text-[#68756E]">
                    Target Count
                    <input
                      type="number"
                      min={1}
                      value={newTaskTarget}
                      onChange={(e) => setNewTaskTarget(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2 font-mono text-sm text-[#17251F] focus:border-[#26845F] focus:outline-none"
                    />
                  </label>
                  <label className="text-xs text-[#68756E]">
                    Reward Coins
                    <input
                      type="number"
                      min={1}
                      value={newTaskReward}
                      onChange={(e) => setNewTaskReward(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2 font-mono text-sm text-[#17251F] focus:border-[#26845F] focus:outline-none"
                    />
                  </label>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-[#17251F]">
                    <input
                      type="checkbox"
                      checked={newTaskDaily}
                      onChange={(e) => setNewTaskDaily(e.target.checked)}
                      className="h-4 w-4 accent-[#1769E8]"
                    />
                    Repeatable daily
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleCreateTask()}
                    className="rounded-xl bg-[#123C32] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
                  >
                    Create Task
                  </button>
                </div>
              </section>

              <section className="divide-y divide-[#DCE5DF] overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-[var(--vr-shadow)]">
                {tasks.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#68756E]">No tasks created yet.</p>
                ) : (
                  tasks.map((t) => (
                    <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                      <div>
                        <p className="text-sm font-semibold text-[#123C32]">{t.title}</p>
                        <p className="text-xs text-[#68756E]">
                          {t.category} · <span className="text-[#9A782C]">+{t.rewardCoins} coins</span> · Target {t.targetCount}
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
 ? 'bg-[#EAF2ED] text-[#26845F]'
 : 'bg-[#EEF2EF] text-[#68756E]'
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

          {/* AUDIT LOGS */}
          {tab === 'logs' && isAdmin && (
            <section className="overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-[var(--vr-shadow)]">
              <div className="border-b border-[#DCE5DF] p-5">
                <h2 className="font-display text-base font-semibold text-[#123C32]">Admin Activity Logs</h2>
              </div>
              {logs.length === 0 ? (
                <p className="p-8 text-center text-sm text-[#68756E]">No admin actions recorded yet.</p>
              ) : (
                <div className="divide-y divide-[#DCE5DF]">
                  {logs.map((l) => (
                    <div key={l.id} className="px-5 py-3.5">
                      <p className="text-sm font-medium capitalize text-[#17251F]">{l.action.replace(/_/g, ' ')}</p>
                      <p className="text-xs text-[#68756E]">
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
