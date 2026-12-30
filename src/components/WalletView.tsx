import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  Coins,
  Calendar,
  CheckCircle2,
  Check,
  Copy,
  Share2,
  Users,
  Lock,
  ChevronDown,
  ChevronUp,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  Award,
  Eye,
  Heart,
  MessageCircle,
  UserPlus,
  UserCheck,
  Upload,
  Flame,
  ShieldCheck,
  Palette,
  Zap,
  Sparkles,
  X,
  Trophy,
  Target,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  claimDailyLoginReward,
  claimTaskReward,
  getRewardRulesSafe,
  listActiveTasks,
  listMyReferrals,
  listTransactions,
  listUserTaskCompletions,
} from '../lib/db.ts';
import {
  DEFAULT_REWARD_RULES,
  formatCompactNumber,
  formatTimestamp,
  getDayKey,
} from '../lib/validation.ts';
import type {
  AppView,
  CoinTransaction,
  ReferralRecord,
  TaskCompletion,
  TaskItem,
} from '../types.ts';
import { ModalPortal } from './ModalPortal.tsx';

interface WalletViewProps {
  onOpenAuth: () => void;
  onNavigateTasks: () => void;
  onNavigate?: (view: AppView) => void;
}

interface TierSpec {
  id: 'standard' | 'silver' | 'gold' | 'platinum' | 'diamond';
  name: string;
  minEarned: number;
  maxEarned: number | null;
  tagline: string;
  accentClass: string;
  ringClass: string;
}

const VIP_TIERS: TierSpec[] = [
  {
    id: 'standard',
    name: 'Standard',
    minEarned: 0,
    maxEarned: 249,
    tagline: 'Entry member tier with daily check-in and mission access.',
    accentClass: 'text-[#26845F]',
    ringClass: 'border-[#DCE5DF]',
  },
  {
    id: 'silver',
    name: 'Silver',
    minEarned: 250,
    maxEarned: 749,
    tagline: 'Consistent creator and active community contributor.',
    accentClass: 'text-[#1769E8]',
    ringClass: 'border-[#1769E8]/35',
  },
  {
    id: 'gold',
    name: 'Gold',
    minEarned: 750,
    maxEarned: 1999,
    tagline: 'Established member with refined champagne gold recognition.',
    accentClass: 'text-[#9A782C]',
    ringClass: 'border-[#D6B76A]/65',
  },
  {
    id: 'platinum',
    name: 'Platinum',
    minEarned: 2000,
    maxEarned: 4999,
    tagline: 'High-engagement creator approaching top club status.',
    accentClass: 'text-[#124DAA]',
    ringClass: 'border-[#1769E8]/55',
  },
  {
    id: 'diamond',
    name: 'Diamond',
    minEarned: 5000,
    maxEarned: null,
    tagline: 'Highest club standing earned through sustained contribution.',
    accentClass: 'text-[#123C32]',
    ringClass: 'border-[#D6B76A]',
  },
];

interface AchievementItem {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  unlocked: boolean;
  icon: typeof Award;
  criteria: string;
}

function getTierForTotal(totalEarned: number): {
  current: TierSpec;
  next: TierSpec | null;
  progressPct: number;
  remaining: number;
} {
  let idx = 0;
  for (let i = 0; i < VIP_TIERS.length; i++) {
    if (totalEarned >= VIP_TIERS[i].minEarned) idx = i;
  }
  const current = VIP_TIERS[idx];
  const next = idx < VIP_TIERS.length - 1 ? VIP_TIERS[idx + 1] : null;
  if (!next) {
    return { current, next: null, progressPct: 100, remaining: 0 };
  }
  const span = Math.max(1, next.minEarned - current.minEarned);
  const earnedInTier = Math.max(0, totalEarned - current.minEarned);
  return {
    current,
    next,
    progressPct: Math.min(100, Math.round((earnedInTier / span) * 100)),
    remaining: Math.max(0, next.minEarned - totalEarned),
  };
}

function computeCheckInStreak(transactions: CoinTransaction[], todayKey: string): {
  streak: number;
  claimedToday: boolean;
} {
  const days = new Set(
    transactions.filter((t) => t.type === 'daily_login' && t.dayKey).map((t) => t.dayKey)
  );
  const claimedToday = days.has(todayKey);

  const cursor = new Date(`${todayKey}T00:00:00Z`);
  if (!claimedToday) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const key = cursor.toISOString().slice(0, 10);
    if (days.has(key)) {
      streak += 1;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    } else {
      break;
    }
  }
  return { streak, claimedToday };
}

function useAnimatedNumber(target: number) {
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(target);

  useEffect(() => {
    const start = prevRef.current;
    prevRef.current = target;
    if (start === target) {
      setDisplay(target);
      return;
    }
    const startTime = performance.now();
    const duration = 380;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + (target - start) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return display;
}

export function WalletView({ onOpenAuth, onNavigate }: WalletViewProps) {
  const { profile, privateUser, wallet, refreshWallet } = useAuth();
  const { showToast } = useToast();

  const historySectionRef = useRef<HTMLElement | null>(null);

  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [completions, setCompletions] = useState<TaskCompletion[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [dailyLoginReward, setDailyLoginReward] = useState(
    Math.min(DEFAULT_REWARD_RULES.dailyLoginReward, 50)
  );
  const [dailyLimit, setDailyLimit] = useState(DEFAULT_REWARD_RULES.dailyEarnLimit);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Interactive UI states
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [dailyClaiming, setDailyClaiming] = useState(false);
  const [justCheckedIn, setJustCheckedIn] = useState(false);
  const [copied, setCopied] = useState<'code' | 'link' | 'summary' | null>(null);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [expandedChallengeId, setExpandedChallengeId] = useState<string | null>(null);
  const [membershipModalOpen, setMembershipModalOpen] = useState(false);
  const [selectedAchievement, setSelectedAchievement] = useState<AchievementItem | null>(null);
  const [txTab, setTxTab] = useState<'all' | 'earned' | 'spent'>('all');
  const [txVisibleCount, setTxVisibleCount] = useState(8);

  const today = getDayKey();

  const loadRewardsData = useCallback(async () => {
    if (!profile) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      await refreshWallet();
      const [txs, activeTasks, done, refs, rules] = await Promise.all([
        listTransactions(profile.uid, 100),
        listActiveTasks(),
        listUserTaskCompletions(profile.uid),
        listMyReferrals(profile.uid),
        getRewardRulesSafe(),
      ]);
      setTransactions(txs);
      setTasks(activeTasks);
      setCompletions(done);
      setReferrals(refs);
      setDailyLoginReward(Math.min(rules.dailyLoginReward || 25, 50));
      setDailyLimit(rules.dailyEarnLimit || 500);
    } catch {
      setLoadError('Could not load rewards data. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [profile, refreshWallet]);

  useEffect(() => {
    void loadRewardsData();
  }, [loadRewardsData]);

  const animatedBalance = useAnimatedNumber(wallet?.availableCoins || 0);

  const tierInfo = useMemo(() => getTierForTotal(wallet?.totalEarned || 0), [wallet?.totalEarned]);

  const { streak, claimedToday: claimedFromTx } = useMemo(
    () => computeCheckInStreak(transactions, today),
    [transactions, today]
  );
  const dailyClaimedToday = claimedFromTx || privateUser?.dailyLoginLastClaim === today;

  const isTaskCompleted = useCallback(
    (task: TaskItem) =>
      completions.some((c) => c.taskId === task.id && (!task.dailyLimit || c.dayKey === today)),
    [completions, today]
  );

  const getTaskProgress = useCallback(
    (task: TaskItem): number => {
      if (isTaskCompleted(task)) return task.targetCount;
      if (!profile) return 0;
      switch (task.category) {
        case 'profile':
          return profile.displayName && profile.bio?.trim() ? task.targetCount : 0;
        case 'follow':
          return Math.min(task.targetCount, profile.followingCount);
        case 'referral':
          return Math.min(task.targetCount, referrals.filter((r) => r.status === 'rewarded').length);
        case 'watch':
          return Math.min(
            task.targetCount,
            transactions.filter((t) => t.type === 'watch_video' && (!task.dailyLimit || t.dayKey === today)).length
          );
        case 'like':
          return Math.min(
            task.targetCount,
            transactions.filter((t) => t.type === 'like_reward' && (!task.dailyLimit || t.dayKey === today)).length
          );
        case 'comment':
          return Math.min(
            task.targetCount,
            transactions.filter((t) => t.type === 'comment_reward' && (!task.dailyLimit || t.dayKey === today)).length
          );
        case 'daily':
          return dailyClaimedToday ? task.targetCount : 0;
        default:
          return 0;
      }
    },
    [isTaskCompleted, profile, referrals, transactions, today, dailyClaimedToday]
  );

  const dailyMissions = useMemo(() => tasks.filter((t) => t.dailyLimit), [tasks]);
  const weeklyChallenges = useMemo(() => tasks.filter((t) => !t.dailyLimit), [tasks]);

  const engagementActionsCount = useMemo(
    () =>
      transactions.filter((t) => t.type === 'like_reward' || t.type === 'comment_reward').length,
    [transactions]
  );

  const achievements = useMemo<AchievementItem[]>(() => {
    const posts = profile?.postsCount || 0;
    const likes = profile?.likesCount || 0;
    const followers = profile?.followersCount || 0;
    return [
      {
        id: 'first_upload',
        title: 'First Upload',
        description: 'Publish your first approved reel or photo.',
        progress: Math.min(1, posts),
        target: 1,
        unlocked: posts >= 1,
        icon: Upload,
        criteria: 'Upload 1 video or photo from Creator Studio.',
      },
      {
        id: 'first_100_likes',
        title: 'First 100 Likes',
        description: 'Earn 100 total likes across your published posts.',
        progress: Math.min(100, likes),
        target: 100,
        unlocked: likes >= 100,
        icon: Heart,
        criteria: 'Reach 100 cumulative likes on your creator profile.',
      },
      {
        id: 'followers_100',
        title: '100 Followers',
        description: 'Build a community of 100 followers.',
        progress: Math.min(100, followers),
        target: 100,
        unlocked: followers >= 100,
        icon: Users,
        criteria: 'Grow your profile audience to 100 followers.',
      },
      {
        id: 'followers_1000',
        title: '1,000 Followers',
        description: 'Recognized creator milestone of 1,000 followers.',
        progress: Math.min(1000, followers),
        target: 1000,
        unlocked: followers >= 1000,
        icon: Trophy,
        criteria: 'Reach 1,000 total followers on your public profile.',
      },
      {
        id: 'seven_day_streak',
        title: '7-Day Streak',
        description: 'Check in for seven consecutive days.',
        progress: Math.min(7, streak),
        target: 7,
        unlocked: streak >= 7,
        icon: Flame,
        criteria: 'Claim your daily check-in reward 7 days in a row.',
      },
      {
        id: 'active_creator',
        title: 'Active Creator',
        description: 'Share five posts with the community.',
        progress: Math.min(5, posts),
        target: 5,
        unlocked: posts >= 5,
        icon: Zap,
        criteria: 'Publish 5 videos or photos to your profile.',
      },
      {
        id: 'community_contributor',
        title: 'Community Contributor',
        description: 'Record 10 eligible like or comment interactions.',
        progress: Math.min(10, engagementActionsCount),
        target: 10,
        unlocked: engagementActionsCount >= 10,
        icon: MessageCircle,
        criteria: 'Support creators with 10 rewarded likes or comments.',
      },
    ];
  }, [profile, streak, engagementActionsCount]);

  const filteredTransactions = useMemo(() => {
    if (txTab === 'all') return transactions;
    if (txTab === 'earned') return transactions.filter((t) => t.amount > 0);
    return transactions.filter((t) => t.amount < 0);
  }, [transactions, txTab]);

  const visibleTransactions = filteredTransactions.slice(0, txVisibleCount);
  const dailyEarned = wallet?.dailyEarnedDate === today ? wallet.dailyEarnedToday : 0;
  const dailyLimitPct = Math.min(100, Math.round((dailyEarned / Math.max(1, dailyLimit)) * 100));
  const rewardedReferrals = referrals.filter((r) => r.status === 'rewarded').length;
  const completedStreakSteps = streak === 0 ? 0 : ((streak - 1) % 7) + 1;

  const handleDailyClaim = async () => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    setDailyClaiming(true);
    try {
      const res = await claimDailyLoginReward(profile.uid);
      if (res.awarded) {
        setJustCheckedIn(true);
        window.setTimeout(() => setJustCheckedIn(false), 1200);
        await loadRewardsData();
        showToast('Daily check-in claimed', 'success', `+${res.amount} virtual coins added.`);
      } else {
        showToast('Already checked in today', 'info', res.reason);
      }
    } catch {
      showToast('Check-in failed', 'error', 'Please try again.');
    } finally {
      setDailyClaiming(false);
    }
  };

  const handleClaimTask = async (task: TaskItem) => {
    if (!profile) {
      onOpenAuth();
      return;
    }
    setClaimingId(task.id);
    try {
      const res = await claimTaskReward(task, profile.uid);
      if (res.claimed) {
        await loadRewardsData();
        showToast('Reward claimed', 'success', `+${task.rewardCoins} coins added to your ledger.`);
      } else {
        showToast('Could not claim reward', 'info', res.reason);
      }
    } finally {
      setClaimingId(null);
    }
  };

  const handleTaskContinue = (task: TaskItem) => {
    if (!onNavigate) return;
    if (task.category === 'profile') onNavigate('profile');
    else if (task.category === 'follow') onNavigate('discover');
    else if (task.category === 'referral') onNavigate('referrals');
    else onNavigate('feed');
  };

  const copyText = async (text: string, kind: 'code' | 'link' | 'summary') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      showToast(
        kind === 'code'
          ? 'Referral code copied'
          : kind === 'link'
          ? 'Invite link copied'
          : 'Summary copied',
        'success'
      );
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      showToast('Copy failed', 'error');
    }
  };

  const scrollToHistory = () => {
    historySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const getCategoryIcon = (category: TaskItem['category']) => {
    switch (category) {
      case 'watch':
        return Eye;
      case 'like':
        return Heart;
      case 'comment':
        return MessageCircle;
      case 'follow':
        return UserPlus;
      case 'profile':
        return UserCheck;
      case 'referral':
        return Users;
      default:
        return Calendar;
    }
  };

  if (!profile || !wallet) {
    return (
      <div className="animate-view-in mx-auto max-w-md px-4 py-20 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D6B76A]/55 bg-[#F5F0E4]">
          <Crown className="h-6 w-6 text-[#B89446]" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-[#123C32]">
          VIP Rewards Club
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#68756E]">
          Sign in to track your membership tier, daily check-in streak, missions, achievements, referrals, and virtual coin ledger.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-full bg-[#123C32] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Sign in to access Rewards
        </button>
      </div>
    );
  }

  const inviteLink = `${window.location.origin}/?ref=${profile.referralCode}`;

  const vipBenefits = [
    {
      title: 'Membership Tier Tracking',
      desc: 'Automatic progression from Standard to Diamond based on total verified coins.',
      active: true,
      icon: Crown,
    },
    {
      title: 'Append-Only Coin Ledger',
      desc: 'Every earned reward is recorded permanently with deduplication checks.',
      active: true,
      icon: ShieldCheck,
    },
    {
      title: 'Daily Check-In Streak',
      desc: 'Earn daily promotional coins while building a continuous 7-day cycle.',
      active: true,
      icon: Calendar,
    },
    {
      title: 'Exclusive Profile Badge',
      desc: 'Display a refined metallic tier mark beside your profile name.',
      active: false,
      icon: Award,
    },
    {
      title: 'Special Profile Themes',
      desc: 'Unlock curated monochrome editorial cover patterns for your profile.',
      active: false,
      icon: Palette,
    },
    {
      title: 'Priority Creator Features',
      desc: 'Early access to upcoming editing tools and private community circles.',
      active: false,
      icon: Sparkles,
    },
  ];

  return (
    <div className="animate-view-in mx-auto max-w-4xl space-y-10 px-4 py-6 lg:px-8 lg:py-10">
      {/* Page Title */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#DCE5DF] pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#123C32]">
            Rewards
          </h1>
          <p className="mt-0.5 text-sm text-[#68756E]">
            Membership status, daily missions, and verified coin activity
          </p>
        </div>
        <span className="text-xs font-medium text-[#9A782C]">
          Virtual promotional points
        </span>
      </div>

      {loadError && (
        <div className="flex items-center justify-between rounded-xl border border-[#C94A4A]/30 bg-[#C94A4A]/10 px-4 py-3 text-xs text-[#C94A4A]">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadRewardsData()}
            className="font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* SECTION 1 — VIP Membership Hero */}
      <section aria-labelledby="vip-membership-heading">
        <div
          className="vr-shadow overflow-hidden rounded-2xl border border-[#D6B76A]/65 bg-gradient-to-br from-[#F5F0E4] via-[#FAF9F5] to-[#EAF2ED] p-6 sm:p-7"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#8E6D28]">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#D6B76A]/20">
                  <Crown className="h-3.5 w-3.5 text-[#B89446]" />
                </span>
                <span className="font-semibold">
                  {tierInfo.current.name} Member · {tierInfo.current.id === 'standard' ? 'Active' : 'VIP Standing'}
                </span>
              </div>
              <h2
                id="vip-membership-heading"
                className="font-display text-2xl font-bold tracking-tight text-[#123C32]"
              >
                {profile.displayName}
              </h2>
              <p className="max-w-lg text-sm text-[#4F6159]">
                {tierInfo.current.tagline}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setMembershipModalOpen(true)}
              className="inline-flex min-h-[40px] w-fit shrink-0 items-center gap-2 rounded-full border border-[#123C32]/20 bg-white px-5 text-xs font-semibold text-[#1769E8] shadow-xs transition-colors hover:border-[#1769E8]/50 hover:bg-[#EAF1FF]"
            >
              View Membership Details
            </button>
          </div>

          <div className="mt-6 border-t border-[#D6B76A]/30 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#4F6159]">
                {tierInfo.next
                  ? `${formatCompactNumber(tierInfo.remaining)} coins to ${tierInfo.next.name}`
                  : 'Highest tier achieved'}
              </span>
              <span className="font-mono font-semibold tabular-nums text-[#123C32]">
                {wallet.totalEarned.toLocaleString()}
                {tierInfo.next ? ` / ${tierInfo.next.minEarned.toLocaleString()} earned` : ' total earned'}
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#123C32]/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#26845F] to-[#D6B76A] transition-all duration-500"
                style={{ width: `${tierInfo.progressPct}%` }}
              />
            </div>
            <div className="mt-2 flex justify-between text-[11px] font-medium text-[#68756E]">
              <span>{tierInfo.current.name}</span>
              <span>{tierInfo.next ? tierInfo.next.name : 'Diamond'}</span>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2 — My Coin Balance */}
      <section aria-labelledby="my-coins-heading">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="my-coins-heading" className="text-base font-bold text-[#123C32]">
            My Coin Balance
          </h2>
          <button
            type="button"
            onClick={scrollToHistory}
            className="text-xs font-semibold text-[#1769E8] hover:underline"
          >
            View History
          </button>
        </div>

        <div className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-medium text-[#68756E]">
                <Coins className="h-3.5 w-3.5 text-[#B89446]" />
                Available balance
              </p>
              <p className="mt-1.5 font-mono text-4xl font-bold tabular-nums tracking-tight text-[#123C32] sm:text-[42px]">
                {animatedBalance.toLocaleString()}
                <span className="ml-2 font-sans text-sm font-medium text-[#9A782C]">
                  coins
                </span>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={scrollToHistory}
                className="min-h-[40px] rounded-full border border-[#DCE5DF] bg-[#FAF9F5] px-4 text-xs font-semibold text-[#1769E8] transition-colors hover:bg-[#EAF1FF]"
              >
                Transactions
              </button>
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    `VeloReels ${tierInfo.current.name} Member · @${profile.username} · ${wallet.availableCoins} coins`,
                    'summary'
                  )
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#DCE5DF] bg-white px-4 text-xs font-semibold text-[#123C32] transition-colors hover:bg-[#EAF2ED]"
              >
                {copied === 'summary' ? <Check className="h-3.5 w-3.5 text-[#26845F]" /> : <Share2 className="h-3.5 w-3.5" />}
                Share summary
              </button>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-3 gap-4 border-t border-[#DCE5DF] pt-5">
            <div>
              <p className="text-xs text-[#68756E]">Total earned</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#123C32]">
                {wallet.totalEarned.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#68756E]">Earned today</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#26845F]">
                +{dailyEarned.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#68756E]">Pending</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#9A782C]">
                {wallet.pendingCoins.toLocaleString()}
              </p>
            </div>
          </div>

          <div className="mt-5 border-t border-[#DCE5DF] pt-4">
            <div className="flex items-center justify-between text-xs text-[#68756E]">
              <span>Daily earning cap progress</span>
              <span className="font-mono font-medium tabular-nums text-[#123C32]">
                {dailyEarned} / {dailyLimit} ({dailyLimitPct}%)
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EAF2ED]">
              <div
                className="h-full rounded-full bg-[#26845F] transition-all duration-500"
                style={{ width: `${dailyLimitPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3 — Daily Check-in (7-Day Journey) */}
      <section aria-labelledby="checkin-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="checkin-heading" className="text-base font-bold text-[#123C32]">
              Daily Check-in
            </h2>
            <p className="mt-0.5 text-xs text-[#68756E]">
              Current streak: <span className="font-mono font-semibold tabular-nums text-[#9A782C]">{streak}</span> {streak === 1 ? 'day' : 'days'} · Server-verified once per UTC day
            </p>
          </div>

          <button
            type="button"
            disabled={dailyClaiming || dailyClaimedToday}
            onClick={() => void handleDailyClaim()}
            className={`inline-flex min-h-[42px] items-center gap-2 rounded-full px-6 text-xs font-semibold transition-all whitespace-nowrap ${
 dailyClaimedToday
 ? 'border border-[#26845F]/35 bg-[#EAF2ED] text-[#26845F]'
 : 'bg-[#123C32] text-white hover:bg-[#164B3D] active:scale-[0.98]'
 }`}
          >
            {dailyClaimedToday ? (
              <CheckCircle2 className="h-4 w-4" />
            ) : (
              <Calendar className="h-4 w-4" />
            )}
            {dailyClaimedToday
              ? 'Checked In Today'
              : dailyClaiming
              ? 'Checking in...'
              : `Check In (+${dailyLoginReward})`}
          </button>
        </div>

        <div className="grid grid-cols-7 gap-2">
          {[1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
            const isCompleted = dayNum <= completedStreakSteps;
            const isCurrent = !dailyClaimedToday && dayNum === completedStreakSteps + 1;
            const highlightPop = justCheckedIn && dayNum === completedStreakSteps;
            return (
              <div
                key={dayNum}
                className={`flex flex-col items-center justify-between rounded-xl border px-1.5 py-3 text-center transition-colors ${
 highlightPop ? 'animate-checkin-pop' : ''
 } ${
 isCompleted
 ? 'border-[#D6B76A]/70 bg-[#F5F0E4]'
 : isCurrent
 ? 'border-[#1769E8]/60 bg-[#EAF1FF]'
 : 'border-[#DCE5DF] bg-white'
 }`}
              >
                <span className="text-[10px] font-semibold text-[#68756E]">
                  D{dayNum}
                </span>
                <div className="my-1.5 flex h-6 w-6 items-center justify-center">
                  {isCompleted ? (
                    <Check className="h-4 w-4 text-[#B89446]" />
                  ) : (
                    <Coins
                      className={`h-3.5 w-3.5 ${
 isCurrent ? 'text-[#1769E8]' : 'text-[#84928B]/70'
 }`}
                    />
                  )}
                </div>
                <span className="font-mono text-[10px] font-semibold tabular-nums text-[#123C32]">
                  +{dailyLoginReward}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 4 — Daily Missions */}
      <section aria-labelledby="daily-missions-heading">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 id="daily-missions-heading" className="text-base font-bold text-[#123C32]">
              Daily Missions
            </h2>
            <p className="mt-0.5 text-xs text-[#68756E]">
              Verified repeatable tasks that reset daily
            </p>
          </div>
          <span className="font-mono text-xs font-medium tabular-nums text-[#68756E]">
            {dailyMissions.filter(isTaskCompleted).length}/{dailyMissions.length} done
          </span>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-[#EAF2ED]" />
            ))}
          </div>
        ) : dailyMissions.length === 0 ? (
          <div className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white px-6 py-8 text-center">
            <Target className="mx-auto h-5 w-5 text-[#26845F]" />
            <p className="mt-2 text-sm font-semibold text-[#123C32]">
              No active daily missions
            </p>
            <p className="mt-1 text-xs text-[#68756E]">
              Watch, like, and comment on reels in the feed to keep earning daily engagement rewards.
            </p>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('feed')}
                className="mt-4 min-h-[38px] rounded-full border border-[#DCE5DF] px-5 text-xs font-semibold text-[#1769E8] hover:bg-[#EAF1FF]"
              >
                Open feed
              </button>
            )}
          </div>
        ) : (
          <div className="vr-shadow divide-y divide-[#DCE5DF] overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white">
            {dailyMissions.map((task) => {
              const Icon = getCategoryIcon(task.category);
              const done = isTaskCompleted(task);
              const progress = getTaskProgress(task);
              const pct = Math.min(100, Math.round((progress / Math.max(1, task.targetCount)) * 100));
              const expanded = expandedTaskId === task.id;
              return (
                <div key={task.id} className="p-4 sm:p-5">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE5DF] bg-[#EAF2ED] text-[#123C32]">
                      <Icon className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedTaskId(expanded ? null : task.id)}
                          className="flex items-center gap-1.5 text-left"
                        >
                          <span className="text-sm font-semibold text-[#123C32]">
                            {task.title}
                          </span>
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5 text-[#68756E]" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 text-[#68756E]" />
                          )}
                        </button>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#9A782C]">
                          +{task.rewardCoins} coins
                        </span>
                      </div>

                      <p className="mt-1 text-xs text-[#68756E]">
                        {task.description}
                      </p>

                      <div className="mt-3 flex items-center gap-3">
                        <div className="flex-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EAF2ED]">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
 done ? 'bg-[#26845F]' : 'bg-[#D6B76A]'
 }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="mt-1 flex justify-between text-[11px] text-[#68756E]">
                            <span>{done ? 'Claimed' : progress >= task.targetCount ? 'Ready to claim' : 'In progress'}</span>
                            <span className="font-mono tabular-nums">
                              {progress} / {task.targetCount}
                            </span>
                          </div>
                        </div>

                        {done ? (
                          <span className="inline-flex min-h-[34px] shrink-0 items-center gap-1 text-xs font-semibold text-[#26845F]">
                            <Check className="h-3.5 w-3.5" />
                            Done
                          </span>
                        ) : progress >= task.targetCount ? (
                          <button
                            type="button"
                            disabled={claimingId === task.id}
                            onClick={() => void handleClaimTask(task)}
                            className="min-h-[34px] shrink-0 rounded-full bg-[#123C32] px-4 text-xs font-semibold text-white hover:bg-[#164B3D] disabled:opacity-50"
                          >
                            {claimingId === task.id ? 'Claiming...' : 'Claim'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleTaskContinue(task)}
                            className="min-h-[34px] shrink-0 rounded-full border border-[#1769E8]/30 bg-[#EAF1FF] px-4 text-xs font-semibold text-[#1769E8] hover:bg-[#DCE9FF]"
                          >
                            Continue
                          </button>
                        )}
                      </div>

                      {expanded && (
                        <div className="mt-3 border-t border-[#DCE5DF] pt-3 text-xs text-[#68756E]">
                          Category: {task.category} · Valid through {task.endDate} · Verified against duplicate daily claims.
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 5 — VIP Benefits */}
      <section aria-labelledby="vip-benefits-heading">
        <div className="mb-4">
          <h2 id="vip-benefits-heading" className="text-base font-bold text-[#123C32]">
            VIP Benefits
          </h2>
          <p className="mt-0.5 text-xs text-[#68756E]">
            Active features and upcoming membership perks
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {vipBenefits.map((benefit) => {
            const Icon = benefit.icon;
            return (
              <div
                key={benefit.title}
                className={`vr-shadow rounded-xl border p-4 ${
 benefit.active
 ? 'border-[#D6B76A]/45 bg-[#FAF9F5]'
 : 'border-[#DCE5DF] bg-white'
 }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon
                    className={`h-4 w-4 ${
 benefit.active
 ? 'text-[#B89446]'
 : 'text-[#84928B]'
 }`}
                  />
                  <span
                    className={`text-[11px] font-semibold ${
 benefit.active
 ? 'text-[#26845F]'
 : 'text-[#84928B]'
 }`}
                  >
                    {benefit.active ? 'Active' : 'Coming Soon'}
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-semibold text-[#123C32]">
                  {benefit.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#68756E]">
                  {benefit.desc}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 6 — Achievements & Badges */}
      <section aria-labelledby="achievements-heading">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 id="achievements-heading" className="text-base font-bold text-[#123C32]">
              Achievements & Badges
            </h2>
            <p className="mt-0.5 text-xs text-[#68756E]">
              Select any badge to inspect unlock criteria
            </p>
          </div>
          <span className="font-mono text-xs font-medium tabular-nums text-[#68756E]">
            {achievements.filter((a) => a.unlocked).length} / {achievements.length} unlocked
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {achievements.map((item) => {
            const Icon = item.icon;
            const pct = Math.min(100, Math.round((item.progress / Math.max(1, item.target)) * 100));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedAchievement(item)}
                className={`vr-shadow rounded-xl border p-4 text-left transition-colors ${
 item.unlocked
 ? 'border-[#D6B76A]/65 bg-[#F5F0E4]/65 hover:border-[#B89446]'
 : 'border-[#DCE5DF] bg-white hover:border-[#1769E8]/40'
 }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-full border ${
 item.unlocked
 ? 'border-[#D6B76A]/65 bg-[#F5F0E4] text-[#B89446]'
 : 'border-[#DCE5DF] bg-[#EAF2ED] text-[#68756E]'
 }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  {item.unlocked ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#26845F]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-[#84928B]" />
                  )}
                </div>
                <p className="mt-3 text-sm font-semibold text-[#123C32]">
                  {item.title}
                </p>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-[#68756E]">
                  {item.progress} / {item.target}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EAF2ED]">
                  <div
                    className={`h-full rounded-full ${item.unlocked ? 'bg-[#D6B76A]' : 'bg-[#26845F]/50'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 7 — Weekly Challenges */}
      <section aria-labelledby="weekly-challenges-heading">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 id="weekly-challenges-heading" className="text-base font-bold text-[#123C32]">
              Weekly Challenges
            </h2>
            <p className="mt-0.5 text-xs text-[#68756E]">
              Milestone goals for higher coin rewards
            </p>
          </div>
          <span className="font-mono text-xs font-medium tabular-nums text-[#68756E]">
            {weeklyChallenges.filter(isTaskCompleted).length}/{weeklyChallenges.length} done
          </span>
        </div>

        {weeklyChallenges.length === 0 ? (
          <div className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white px-6 py-8 text-center text-xs text-[#68756E]">
            No weekly challenges are currently active. Administrators can publish challenges from the Admin Console.
          </div>
        ) : (
          <div className="space-y-3">
            {weeklyChallenges.map((ch) => {
              const done = isTaskCompleted(ch);
              const progress = getTaskProgress(ch);
              const pct = Math.min(100, Math.round((progress / Math.max(1, ch.targetCount)) * 100));
              const expanded = expandedChallengeId === ch.id;
              return (
                <div
                  key={ch.id}
                  className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setExpandedChallengeId(expanded ? null : ch.id)}
                        className="flex items-center gap-1.5 text-left"
                      >
                        <h3 className="text-sm font-semibold text-[#123C32]">
                          {ch.title}
                        </h3>
                        {expanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-[#68756E]" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-[#68756E]" />
                        )}
                      </button>
                      <p className="mt-1 text-xs text-[#68756E]">
                        {ch.description}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#9A782C]">
                      +{ch.rewardCoins} coins
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-4">
                    <div className="min-w-[160px] flex-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EAF2ED]">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
 done ? 'bg-[#26845F]' : 'bg-[#D6B76A]'
 }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[11px] text-[#68756E]">
                        <span>Ends {ch.endDate}</span>
                        <span className="font-mono tabular-nums">
                          {progress} / {ch.targetCount}
                        </span>
                      </div>
                    </div>

                    {done ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#26845F]">
                        <Check className="h-3.5 w-3.5" />
                        Claimed
                      </span>
                    ) : progress >= ch.targetCount ? (
                      <button
                        type="button"
                        disabled={claimingId === ch.id}
                        onClick={() => void handleClaimTask(ch)}
                        className="min-h-[36px] rounded-full bg-[#123C32] px-5 text-xs font-semibold text-white hover:bg-[#164B3D] disabled:opacity-50"
                      >
                        {claimingId === ch.id ? 'Claiming...' : 'Claim Reward'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleTaskContinue(ch)}
                        className="min-h-[36px] rounded-full border border-[#1769E8]/30 bg-[#EAF1FF] px-4 text-xs font-semibold text-[#1769E8] hover:bg-[#DCE9FF]"
                      >
                        Go to {ch.category === 'profile' ? 'Profile' : ch.category === 'follow' ? 'Explore' : ch.category === 'referral' ? 'Referrals' : 'Feed'}
                      </button>
                    )}
                  </div>

                  {expanded && (
                    <div className="mt-3 border-t border-[#DCE5DF] pt-3 text-xs leading-relaxed text-[#68756E]">
                      Window: {ch.startDate} to {ch.endDate} · One-time milestone reward · Verified server-side before crediting coins to your ledger.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 8 — Referral Rewards */}
      <section aria-labelledby="referrals-heading">
        <div className="mb-4">
          <h2 id="referrals-heading" className="text-base font-bold text-[#123C32]">
            Referral Rewards
          </h2>
          <p className="mt-0.5 text-xs text-[#68756E]">
            Invite creators using your unique code; self-referrals are blocked server-side
          </p>
        </div>

        <div className="vr-shadow rounded-2xl border border-[#DCE5DF] bg-white p-6">
          <div className="grid gap-6 md:grid-cols-12">
            <div className="space-y-3 md:col-span-7">
              <p className="text-xs font-medium text-[#68756E]">Personal referral code</p>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D6B76A]/55 bg-[#F5F0E4] px-4 py-3">
                <span className="font-mono text-xl font-bold tracking-widest text-[#123C32]">
                  {profile.referralCode}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(profile.referralCode, 'code')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#123C32] px-4 text-xs font-semibold text-white hover:bg-[#164B3D]"
                >
                  {copied === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied === 'code' ? 'Copied' : 'Copy Code'}
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  readOnly
                  value={inviteLink}
                  aria-label="Referral invite link"
                  className="min-w-0 flex-1 rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2 font-mono text-xs text-[#4F6159]"
                />
                <button
                  type="button"
                  onClick={() => void copyText(inviteLink, 'link')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[#1769E8]/30 bg-[#EAF1FF] px-4 text-xs font-semibold text-[#1769E8] hover:bg-[#DCE9FF]"
                >
                  {copied === 'link' ? <Check className="h-3.5 w-3.5 text-[#26845F]" /> : <Share2 className="h-3.5 w-3.5" />}
                  Share Link
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 border-t border-[#DCE5DF] pt-5 md:col-span-5 md:border-l md:border-t-0 md:pl-6 md:pt-0">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-[#68756E]">Invited</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#123C32]">
                    {referrals.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#68756E]">Rewarded</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#26845F]">
                    {rewardedReferrals}
                  </p>
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-[#68756E]">
                  <span>Conversion</span>
                  <span className="font-mono font-medium tabular-nums">
                    {referrals.length > 0 ? Math.round((rewardedReferrals / referrals.length) * 100) : 0}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EAF2ED]">
                  <div
                    className="h-full rounded-full bg-[#26845F]"
                    style={{
                      width: `${referrals.length > 0 ? Math.round((rewardedReferrals / referrals.length) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {referrals.length > 0 && (
            <div className="mt-5 border-t border-[#DCE5DF] pt-4">
              <p className="mb-2 text-xs font-semibold text-[#123C32]">
                Referral history
              </p>
              <div className="divide-y divide-[#DCE5DF]">
                {referrals.slice(0, 5).map((r) => (
                  <div key={r.referredUid} className="flex items-center justify-between py-2.5 text-xs">
                    <span className="font-semibold text-[#123C32]">
                      @{r.referredUsername}
                    </span>
                    <div className="flex items-center gap-3 text-[#68756E]">
                      <span className="capitalize">{r.status}</span>
                      <span className="font-mono font-semibold tabular-nums text-[#9A782C]">
                        +{r.rewardCoins}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 9 — Transaction History */}
      <section ref={historySectionRef} aria-labelledby="tx-history-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="tx-history-heading" className="text-base font-bold text-[#123C32]">
            Transaction History
          </h2>

          <div className="flex items-center gap-1 rounded-full border border-[#DCE5DF] bg-white p-0.5">
            {([
              { id: 'all', label: 'All' },
              { id: 'earned', label: 'Earned' },
              { id: 'spent', label: 'Spent' },
            ] as const).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTxTab(item.id);
                  setTxVisibleCount(8);
                }}
                className={`min-h-[30px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
 txTab === item.id
 ? 'bg-[#1769E8] text-white'
 : 'text-[#68756E] hover:text-[#123C32]'
 }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="vr-shadow overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white">
          {visibleTransactions.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Clock className="mx-auto h-6 w-6 text-[#84928B]" />
              <p className="mt-2.5 text-sm font-semibold text-[#123C32]">
                No transactions to display
              </p>
              <p className="mt-1 text-xs text-[#68756E]">
                {txTab === 'spent'
                  ? 'No coin spending events recorded yet.'
                  : 'Complete your daily check-in or watch reels to see ledger activity.'}
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-[#DCE5DF]">
                {visibleTransactions.map((tx) => {
                  const isPositive = tx.amount >= 0;
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#EAF2ED]/40"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
 isPositive
 ? 'border-[#26845F]/30 bg-[#EAF2ED]'
 : 'border-[#C94A4A]/30 bg-[#C94A4A]/10'
 }`}
                        >
                          {isPositive ? (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-[#26845F]" />
                          ) : (
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#C94A4A]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#123C32]">
                            {tx.description}
                          </p>
                          <p className="text-xs text-[#68756E]">
                            {tx.type.replace(/_/g, ' ')} · {formatTimestamp(tx.createdAt)} · <span className="capitalize">{tx.status}</span>
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-sm font-semibold tabular-nums ${
 isPositive ? 'text-[#26845F]' : 'text-[#C94A4A]'
 }`}
                      >
                        {isPositive ? `+${tx.amount}` : tx.amount}
                      </span>
                    </div>
                  );
                })}
              </div>

              {filteredTransactions.length > txVisibleCount && (
                <div className="border-t border-[#DCE5DF] p-3 text-center">
                  <button
                    type="button"
                    onClick={() => setTxVisibleCount((n) => n + 10)}
                    className="min-h-[36px] rounded-full border border-[#DCE5DF] px-5 text-xs font-semibold text-[#1769E8] hover:bg-[#EAF1FF]"
                  >
                    Load More ({filteredTransactions.length - txVisibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* Promotional Points Disclosure */}
      <footer className="flex items-start gap-3 border-t border-[#DCE5DF] pt-6 text-xs leading-relaxed text-[#68756E]">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B89446]" />
        <p>
          Coins are virtual promotional points only. Cash withdrawals and guaranteed monetary value are not active in this release. All reward transactions are validated against duplicate claims.
        </p>
      </footer>

      {/* VIP Membership Details Modal (portaled above header & bottom nav) */}
      <ModalPortal
        open={membershipModalOpen}
        onClose={() => setMembershipModalOpen(false)}
        ariaLabel="VIP Membership Details"
        align="bottom-sheet"
        zIndexClass="z-[100]"
      >
        <div
          className="animate-sheet-up flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#DCE5DF] bg-white text-[#17251F] shadow-2xl sm:max-h-[85dvh] sm:max-w-xl sm:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mobile sheet handle */}
          <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#DCE5DF] sm:hidden" />

          {/* Sticky Modal Header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#DCE5DF] bg-[#FAF9F5] px-5 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D6B76A]/60 bg-[#F5F0E4]">
                <Crown className="h-4 w-4 text-[#B89446]" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold tracking-tight text-[#123C32]">
                  Membership Details
                </h2>
                <p className="truncate text-[11px] font-medium text-[#68756E]">
                  {tierInfo.current.name} Member · @{profile.username}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMembershipModalOpen(false)}
              aria-label="Close membership details"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#DCE5DF] text-[#68756E] transition-colors hover:bg-[#EAF2ED] hover:text-[#123C32]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
            {/* Current Member Standing & Progress */}
            <section className="rounded-xl border border-[#D6B76A]/65 bg-gradient-to-br from-[#F5F0E4] to-[#EAF2ED] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#9A782C]">
                    Current Tier
                  </p>
                  <p className="mt-1 font-display text-xl font-bold text-[#123C32]">
                    {tierInfo.current.name}
                  </p>
                  <p className="mt-0.5 text-xs text-[#4F6159]">
                    {profile.displayName} · @{profile.username}
                  </p>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-[11px] text-[#68756E]">Total earned coins</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#123C32]">
                    {wallet.totalEarned.toLocaleString()}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#68756E]">
                    {wallet.availableCoins.toLocaleString()} available
                  </p>
                </div>
              </div>

              <div className="mt-4 border-t border-[#D6B76A]/35 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#4F6159]">
                    {tierInfo.next
                      ? `${tierInfo.remaining.toLocaleString()} more earned coins for ${tierInfo.next.name}`
                      : 'Highest membership tier achieved'}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-[#123C32]">
                    {tierInfo.progressPct}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#123C32]/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#26845F] to-[#D6B76A] transition-all duration-500"
                    style={{ width: `${tierInfo.progressPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#68756E]">
                  <span>{tierInfo.current.name} ({tierInfo.current.minEarned.toLocaleString()}+)</span>
                  <span>
                    {tierInfo.next
                      ? `${tierInfo.next.name} (${tierInfo.next.minEarned.toLocaleString()})`
                      : 'Diamond Max'}
                  </span>
                </div>
              </div>
            </section>

            {/* All Membership Levels */}
            <section aria-labelledby="modal-levels-heading">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 id="modal-levels-heading" className="text-sm font-bold text-[#123C32]">
                  All Membership Levels
                </h3>
                <span className="text-[11px] text-[#68756E]">
                  {VIP_TIERS.length} tiers
                </span>
              </div>

              <div className="space-y-2.5">
                {VIP_TIERS.map((tier) => {
                  const isCurrent = tier.id === tierInfo.current.id;
                  const isUnlocked = wallet.totalEarned >= tier.minEarned;
                  return (
                    <div
                      key={tier.id}
                      className={`rounded-xl border p-3.5 sm:p-4 ${
 isCurrent
 ? 'border-[#D6B76A]/80 bg-[#F5F0E4]/70'
 : isUnlocked
 ? 'border-[#26845F]/40 bg-[#EAF2ED]/60'
 : 'border-[#DCE5DF] bg-white'
 }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[#123C32]">
                            {tier.name}
                          </span>
                          {isCurrent ? (
                            <span className="rounded-md border border-[#D6B76A]/70 bg-white/80 px-1.5 py-0.5 text-[10px] font-bold text-[#9A782C]">
                              Current
                            </span>
                          ) : isUnlocked ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#26845F]">
                              <Check className="h-3 w-3" />
                              Unlocked
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-[#84928B]">
                              <Lock className="h-2.5 w-2.5" />
                              Locked
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-xs tabular-nums text-[#68756E]">
                          {tier.minEarned.toLocaleString()}
                          {tier.maxEarned ? ` – ${tier.maxEarned.toLocaleString()}` : '+'} coins
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#68756E]">
                        {tier.tagline}
                      </p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Active Benefits */}
            <section aria-labelledby="modal-active-benefits-heading">
              <h3 id="modal-active-benefits-heading" className="mb-3 text-sm font-bold text-[#123C32]">
                Active Benefits
              </h3>
              <div className="space-y-2">
                {vipBenefits
                  .filter((b) => b.active)
                  .map((benefit) => {
                    const Icon = benefit.icon;
                    return (
                      <div
                        key={benefit.title}
                        className="flex items-start gap-3 rounded-xl border border-[#D6B76A]/40 bg-[#FAF9F5] p-3.5"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#B89446]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#123C32]">
                              {benefit.title}
                            </p>
                            <span className="shrink-0 text-[10px] font-semibold text-[#26845F]">
                              Active
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#68756E]">
                            {benefit.desc}
                          </p>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>

            {/* Upcoming Benefits */}
            <section aria-labelledby="modal-upcoming-benefits-heading">
              <h3 id="modal-upcoming-benefits-heading" className="mb-3 text-sm font-bold text-[#123C32]">
                Upcoming Benefits
              </h3>
              <div className="space-y-2">
                {vipBenefits
                  .filter((b) => !b.active)
                  .map((benefit) => {
                    const Icon = benefit.icon;
                    return (
                      <div
                        key={benefit.title}
                        className="flex items-start gap-3 rounded-xl border border-[#DCE5DF] p-3.5"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#84928B]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#123C32]">
                              {benefit.title}
                            </p>
                            <span className="shrink-0 text-[10px] font-medium text-[#84928B]">
                              Coming Soon
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#68756E]">
                            {benefit.desc}
                          </p>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>

            <p className="border-t border-[#DCE5DF] pt-4 text-[11px] leading-relaxed text-[#68756E]">
              Tiers are calculated strictly from total earned coins stored in your verified ledger. Coins are virtual promotional points with no cash withdrawal value.
            </p>
          </div>

          {/* Sticky Footer */}
          <div className="pb-safe-modal shrink-0 border-t border-[#DCE5DF] bg-white px-5 pt-3.5 sm:px-6 sm:pb-4">
            <button
              type="button"
              onClick={() => setMembershipModalOpen(false)}
              className="min-h-[44px] w-full rounded-xl bg-[#123C32] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
            >
              Close
            </button>
          </div>
        </div>
      </ModalPortal>

      {/* Achievement Detail Modal (portaled above header & bottom nav) */}
      <ModalPortal
        open={Boolean(selectedAchievement)}
        onClose={() => setSelectedAchievement(null)}
        ariaLabel={selectedAchievement ? `${selectedAchievement.title} achievement details` : 'Achievement details'}
        align="center"
        zIndexClass="z-[100]"
      >
        {selectedAchievement && (
          <div
            className="animate-sheet-up max-h-[85dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-[#D6B76A]/60 bg-white p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#D6B76A]/65 bg-[#F5F0E4] text-[#B89446]">
              <selectedAchievement.icon className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[#123C32]">
              {selectedAchievement.title}
            </h2>
            <p className={`mt-1 text-xs font-semibold ${selectedAchievement.unlocked ? 'text-[#26845F]' : 'text-[#68756E]'}`}>
              {selectedAchievement.unlocked ? 'Unlocked' : 'In progress'}
            </p>
            <p className="mt-3 text-sm text-[#4F6159]">
              {selectedAchievement.criteria}
            </p>
            <div className="mt-5">
              <div className="flex justify-between text-xs text-[#68756E]">
                <span>Progress</span>
                <span className="font-mono font-semibold tabular-nums text-[#123C32]">
                  {selectedAchievement.progress} / {selectedAchievement.target}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#EAF2ED]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#26845F] to-[#D6B76A]"
                  style={{
                    width: `${Math.min(100, Math.round((selectedAchievement.progress / Math.max(1, selectedAchievement.target)) * 100))}%`,
                  }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAchievement(null)}
              className="mt-6 min-h-[42px] w-full rounded-xl bg-[#123C32] text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
            >
              Close
            </button>
          </div>
        )}
      </ModalPortal>
    </div>
  );
}
