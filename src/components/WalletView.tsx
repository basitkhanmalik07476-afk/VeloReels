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
  Loader2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  claimAchievementReward,
  claimDailyLoginReward,
  claimTaskReward,
  getRewardRulesSafe,
  listActiveTasks,
  listMyReferrals,
  listTransactions,
  listUserAchievements,
  listUserBadges,
  listUserTaskCompletions,
} from '../lib/db.ts';
import {
  DEFAULT_REWARD_RULES,
  formatCompactNumber,
  formatTimestamp,
  getDayKey,
} from '../lib/validation.ts';
import {
  evaluateUserTier,
  type AchievementDef,
} from '../lib/tiers.ts';
import { useTierCache } from '../contexts/TierCacheContext.tsx';
import type {
  AppView,
  CoinTransaction,
  ReferralRecord,
  TaskCompletion,
  TaskItem,
  UserAchievementRecord,
  UserBadgeRecord,
} from '../types.ts';
import { ModalPortal } from './ModalPortal.tsx';
import { CoinSuccessModal } from './CoinSuccessModal.tsx';
import { FallingCoinsBackground } from './FallingCoinsBackground.tsx';
import { TopTippersModal } from './TopTippersModal.tsx';
import { TierBadge } from './TierBadge.tsx';
import { TierProgressionLine } from './TierProgressionLine.tsx';
import { AchievementsPanel, BadgesGalleryPanel } from './AchievementsBadgesPanel.tsx';
import { LeaderboardsPanel } from './LeaderboardsPanel.tsx';
import { DailyStreakCard } from './DailyStreakCard.tsx';

interface WalletViewProps {
  onOpenAuth: () => void;
  onNavigateTasks: () => void;
  onNavigate?: (view: AppView) => void;
  onViewCreator?: (uid: string) => void;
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
    accentClass: 'text-[#34D399]',
    ringClass: 'border-[#244438]',
  },
  {
    id: 'silver',
    name: 'Silver',
    minEarned: 250,
    maxEarned: 749,
    tagline: 'Consistent creator and active community contributor.',
    accentClass: 'text-[#60A5FA]',
    ringClass: 'border-[#2563EB]/35',
  },
  {
    id: 'gold',
    name: 'Gold',
    minEarned: 750,
    maxEarned: 1999,
    tagline: 'Established member with refined champagne gold recognition.',
    accentClass: 'text-[#F3D986]',
    ringClass: 'border-[#D4AF37]/65',
  },
  {
    id: 'platinum',
    name: 'Platinum',
    minEarned: 2000,
    maxEarned: 4999,
    tagline: 'High-engagement creator approaching top club status.',
    accentClass: 'text-[#93C5FD]',
    ringClass: 'border-[#2563EB]/55',
  },
  {
    id: 'diamond',
    name: 'Diamond',
    minEarned: 5000,
    maxEarned: null,
    tagline: 'Highest club standing earned through sustained contribution.',
    accentClass: 'text-[#F8FAFC]',
    ringClass: 'border-[#D4AF37]',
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
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(target);
      return;
    }
    const startTime = performance.now();
    const duration = 740;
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

export function WalletView({ onOpenAuth, onNavigate, onViewCreator }: WalletViewProps) {
  const { profile, privateUser, wallet, isAdmin, refreshWallet, refreshGamification } = useAuth();
  const { showToast } = useToast();
  const { tiers: vipTierDefs } = useTierCache();

  const historySectionRef = useRef<HTMLElement | null>(null);

  const [hubTab, setHubTab] = useState<'overview' | 'achievements' | 'badges' | 'leaderboards' | 'ledger'>('overview');
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [completions, setCompletions] = useState<TaskCompletion[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [claimedAchievements, setClaimedAchievements] = useState<UserAchievementRecord[]>([]);
  const [earnedBadges, setEarnedBadges] = useState<UserBadgeRecord[]>([]);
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
  const [flyBurstKey, setFlyBurstKey] = useState(0);
  const [balanceBoost, setBalanceBoost] = useState(false);
  const [topTippersOpen, setTopTippersOpen] = useState(false);
  const [copied, setCopied] = useState<'code' | 'link' | 'summary' | null>(null);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [expandedChallengeId, setExpandedChallengeId] = useState<string | null>(null);
  const [membershipModalOpen, setMembershipModalOpen] = useState(false);
  const [selectedAchievement, setSelectedAchievement] = useState<AchievementItem | null>(null);
  const [txTab, setTxTab] = useState<'all' | 'earned' | 'spent'>('all');
  const [txVisibleCount, setTxVisibleCount] = useState(8);
  const [coinPopup, setCoinPopup] = useState<{
    open: boolean;
    amount: number;
    newBalance?: number;
    title: string;
    subtitle: string;
  }>({ open: false, amount: 0, title: 'Congratulations! 🎉', subtitle: "You've successfully collected your rewards!" });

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
      const [txs, activeTasks, done, refs, rules, achs, badges] = await Promise.all([
        listTransactions(profile.uid, 100),
        listActiveTasks(),
        listUserTaskCompletions(profile.uid),
        listMyReferrals(profile.uid),
        getRewardRulesSafe(),
        listUserAchievements(profile.uid),
        listUserBadges(profile.uid),
      ]);
      setTransactions(txs);
      setTasks(activeTasks);
      setCompletions(done);
      setReferrals(refs);
      setClaimedAchievements(achs);
      setEarnedBadges(badges);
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

  const qualifiedReferralsCount = useMemo(
    () => referrals.filter((r) => r.status === 'eligible' || r.status === 'rewarded').length,
    [referrals]
  );

  const userTierMetrics = useMemo(
    () => ({
      totalCoinsEarned: wallet?.totalEarned || 0,
      successfulReferrals: qualifiedReferralsCount,
      postsCount: profile?.postsCount || 0,
      likesReceived: profile?.likesCount || 0,
    }),
    [wallet?.totalEarned, qualifiedReferralsCount, profile?.postsCount, profile?.likesCount]
  );

  const evaluatedTier = useMemo(
    () => evaluateUserTier(userTierMetrics, vipTierDefs),
    [userTierMetrics, vipTierDefs]
  );

  const handleClaimAchievement = async (ach: AchievementDef) => {
    if (!profile) return;
    const res = await claimAchievementReward(profile.uid, ach.id, ach.title, ach.rewardCoins);
    if (res.claimed) {
      await Promise.all([loadRewardsData(), refreshGamification()]);
      setBalanceBoost(true);
      window.setTimeout(() => setBalanceBoost(false), 800);
      setCoinPopup({
        open: true,
        amount: ach.rewardCoins,
        newBalance: res.newBalance,
        title: `Achievement Unlocked!`,
        subtitle: `You completed "${ach.title}" and collected ${ach.rewardCoins} Bonus Coins!`,
      });
    } else {
      showToast(res.reason || 'Could not claim achievement', 'error');
    }
  };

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

  const triggerRewardCelebration = () => {
    setFlyBurstKey((k) => k + 1);
    setBalanceBoost(true);
    window.setTimeout(() => setBalanceBoost(false), 900);
  };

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
        triggerRewardCelebration();
        window.setTimeout(() => setJustCheckedIn(false), 1200);
        await loadRewardsData();
        window.setTimeout(() => {
          setCoinPopup({
            open: true,
            amount: res.amount,
            newBalance: res.newBalance,
            title: 'Congratulations! 🎉',
            subtitle: "You've successfully collected your rewards!",
          });
        }, 380);
      } else if (res.alreadyClaimed) {
        showToast('Already checked in today', 'info', res.reason);
      } else {
        showToast('Check-in failed', 'error', res.reason || 'Please try again.');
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
        triggerRewardCelebration();
        await loadRewardsData();
        window.setTimeout(() => {
          setCoinPopup({
            open: true,
            amount: res.amount || task.rewardCoins,
            newBalance: res.newBalance,
            title: 'Congratulations! 🎉',
            subtitle: `You've successfully collected your rewards for "${task.title}"!`,
          });
        }, 380);
      } else {
        showToast('Could not claim reward', 'error', res.reason || 'Please try again.');
      }
    } catch {
      showToast('Could not claim reward', 'error', 'Please try again.');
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
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/55 bg-[#D4AF37]/14">
          <Crown className="h-6 w-6 text-[#D4AF37]" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
          VIP Rewards Club
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
          Sign in to track your membership tier, daily check-in streak, missions, achievements, referrals, and virtual coin ledger.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-full bg-[#064E3B] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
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
    <div className="relative min-h-[calc(100dvh-140px)] overflow-x-clip">
      <FallingCoinsBackground />
      <div className="relative z-10 mx-auto max-w-4xl space-y-10 px-4 py-6 lg:px-8 lg:py-10">
      {/* Page Title */}
      <div className="vr-reward-enter flex flex-wrap items-end justify-between gap-3 border-b border-[#D4AF37]/35 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
              Rewards
            </h1>
            <Sparkles className="h-4 w-4 text-[#D4AF37]" aria-hidden="true" />
          </div>
          <p className="mt-0.5 text-sm text-[#94A3B8]">
            Membership status, daily missions, and verified coin activity
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setTopTippersOpen(true)}
            className="vr-reward-card inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[#D4AF37]/70 bg-gradient-to-r from-[#FFF9E6] to-[#F5EBD0] px-4 text-xs font-bold text-[#F8FAFC] shadow-xs"
          >
            <Trophy className="h-3.5 w-3.5 text-[#D4AF37]" />
            Top Tippers
          </button>
          <span className="text-xs font-medium text-[#F3D986]">
            Virtual promotional points
          </span>
        </div>
      </div>

      {loadError && (
        <div className="flex items-center justify-between rounded-xl border border-[#C94A4A]/30 bg-[#C94A4A]/10 px-4 py-3 text-xs text-[#FCA5A5]">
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

      {/* Rewards Hub Tab Switcher */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-[#244438] bg-[#12221B]/92 p-1.5 shadow-xs backdrop-blur-xs">
        {([
          { id: 'overview', label: 'Overview', icon: Crown },
          { id: 'achievements', label: 'Achievements', icon: Trophy },
          { id: 'badges', label: 'Badges', icon: Award },
          { id: 'leaderboards', label: 'Leaderboards', icon: Flame },
          { id: 'ledger', label: 'Ledger', icon: Clock },
        ] as const).map((tab) => {
          const TabIcon = tab.icon;
          const active = hubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setHubTab(tab.id)}
              className={`vr-focus inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                active
                  ? 'bg-[#064E3B] text-white shadow-xs'
                  : 'text-[#94A3B8] hover:bg-[#172B23] hover:text-[#F8FAFC]'
              }`}
            >
              <TabIcon className={`h-3.5 w-3.5 ${active ? 'text-[#D4AF37]' : ''}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {hubTab === 'achievements' && (
        <AchievementsPanel
          metrics={{
            postsCount: profile.postsCount || 0,
            referralsCount: qualifiedReferralsCount,
            likesReceived: profile.likesCount || 0,
            totalCoinsEarned: wallet.totalEarned || 0,
            streak,
            commentsCount: transactions.filter(
              (t) => t.type === 'comment_reward' || t.type === 'like_reward'
            ).length,
            followersCount: profile.followersCount || 0,
          }}
          claimedRecords={claimedAchievements}
          onClaim={handleClaimAchievement}
        />
      )}

      {hubTab === 'badges' && (
        <BadgesGalleryPanel
          earnedBadges={earnedBadges}
          isVerified={Boolean(profile.isVerified)}
        />
      )}

      {hubTab === 'leaderboards' && (
        <LeaderboardsPanel
          onViewCreator={onViewCreator}
          currentUid={profile.uid}
        />
      )}

      {hubTab === 'overview' && (
        <>
          <div className="mb-4">
            <DailyStreakCard />
          </div>
      {/* SECTION 1 — VIP 7-Tier Membership Hero */}
      <section aria-labelledby="vip-membership-heading" className="vr-reward-enter vr-delay-1">
        <div
          className="vr-shadow vr-reward-card overflow-hidden rounded-2xl border border-[#D4AF37]/65 bg-gradient-to-br from-[#D4AF37]/15 via-[#14271F]/95 to-[#172B23]/95 p-6 backdrop-blur-xs sm:p-7"
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/65 bg-[#12221B]/90 shadow-xs">
                <TierBadge tier={evaluatedTier.current.id} tierConfigs={vipTierDefs} size="lg" interactive={false} />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#F3D986]">
                  <span className="font-bold">{evaluatedTier.current.name}</span>
                  <span>·</span>
                  <span>VIP Membership</span>
                </div>
                <h2
                  id="vip-membership-heading"
                  className="font-display text-2xl font-bold tracking-tight text-[#F8FAFC]"
                >
                  {profile.displayName}
                </h2>
                <p className="max-w-lg text-sm text-[#CBD5E1]">
                  {evaluatedTier.current.description}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMembershipModalOpen(true)}
              className="inline-flex min-h-[40px] w-fit shrink-0 items-center gap-2 rounded-full border border-[#10B981]/35 bg-[#12221B]/90 px-5 text-xs font-semibold text-[#60A5FA] shadow-xs transition-colors hover:border-[#2563EB]/50 hover:bg-[#2563EB]/16"
            >
              View Membership Details
            </button>
          </div>

          <div className="mt-6 border-t border-[#D4AF37]/35 pt-5">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#F8FAFC]">
                  {evaluatedTier.next
                    ? `VIP Progression — Next: ${evaluatedTier.next.name}`
                    : 'Maximum Legend Tier Unlocked!'}
                </p>
                <p className="mt-0.5 text-xs text-[#CBD5E1]">
                  {evaluatedTier.next ? (
                    <>
                      Earn{' '}
                      <span className="font-mono font-bold tabular-nums text-[#F3D986]">
                        {Math.max(0, evaluatedTier.next.minCoinsEarned - userTierMetrics.totalCoinsEarned).toLocaleString()}
                      </span>{' '}
                      more coins &amp; meet requirements to unlock{' '}
                      <span className="font-semibold text-[#F8FAFC]">{evaluatedTier.next.shortName}</span>
                    </>
                  ) : (
                    'You have reached the highest Legend standing on VeloReels.'
                  )}
                </p>
              </div>
              <span className="font-mono text-xs font-bold tabular-nums text-[#F8FAFC]">
                {evaluatedTier.progressPct}% to {evaluatedTier.next ? evaluatedTier.next.shortName : 'Max'}
              </span>
            </div>

            <TierProgressionLine
              evaluated={evaluatedTier}
              tierConfigs={vipTierDefs}
              compact
            />
          </div>
        </div>
      </section>

      {/* SECTION 2 — My Coin Balance */}
      <section aria-labelledby="my-coins-heading" className="vr-reward-enter vr-delay-2">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="my-coins-heading" className="text-base font-bold text-[#F8FAFC]">
            My Coin Balance
          </h2>
          <button
            type="button"
            onClick={scrollToHistory}
            className="text-xs font-semibold text-[#60A5FA] hover:underline"
          >
            View History
          </button>
        </div>

        <div
          className={`vr-shadow relative overflow-hidden rounded-2xl border border-[#D4AF37]/55 bg-[#12221B]/92 p-6 backdrop-blur-xs transition-shadow ${
            balanceBoost ? 'vr-balance-boost border-[#D4AF37]' : ''
          }`}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none -right-12 -top-12 absolute h-40 w-40 rounded-full bg-[#D4AF37]/18 blur-2xl"
          />
          <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4 sm:gap-5">
              {/* Large 3D Rotating Floating Golden Coin */}
              <div className="vr-coin-stage relative flex h-16 w-16 shrink-0 items-center justify-center sm:h-[76px] sm:w-[76px]">
                <span
                  aria-hidden="true"
                  className="vr-coin-glow-pulse absolute inset-0 rounded-full bg-[#D4AF37]/35 blur-md"
                />
                <div className="vr-coin-float relative">
                  <div className="vr-hero-coin-3d h-14 w-14 sm:h-16 sm:w-16">
                    <div className="vr-hero-coin-inner">
                      <Coins className="h-6 w-6 sm:h-7 sm:w-7" />
                    </div>
                  </div>
                </div>
                <Sparkles
                  aria-hidden="true"
                  className="absolute -right-1 -top-1 h-4 w-4 text-[#D4AF37]"
                />
              </div>

              <div>
                <p className="flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
                  <Coins className="h-3.5 w-3.5 text-[#D4AF37]" />
                  Available balance
                </p>
                <p className="mt-1 font-mono text-3xl font-bold tabular-nums tracking-tight text-[#F8FAFC] sm:text-[42px]">
                  {animatedBalance.toLocaleString()}
                  <span className="ml-2 font-sans text-sm font-semibold text-[#F3D986]">
                    coins
                  </span>
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTopTippersOpen(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#D4AF37]/70 bg-[#172B23]/85 px-4 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-[#F5EBD0]"
              >
                <Trophy className="h-3.5 w-3.5 text-[#D4AF37]" />
                Leaderboard
              </button>
              <button
                type="button"
                onClick={scrollToHistory}
                className="min-h-[40px] rounded-full border border-[#244438] bg-[#14271F]/88 px-4 text-xs font-semibold text-[#60A5FA] transition-colors hover:bg-[#2563EB]/16"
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
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#244438] bg-[#12221B]/90 px-4 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-[#172B23]"
              >
                {copied === 'summary' ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Share2 className="h-3.5 w-3.5" />}
                Share summary
              </button>
            </div>
          </div>

          <div className="relative mt-6 grid grid-cols-3 gap-4 border-t border-[#244438] pt-5">
            <div>
              <p className="text-xs text-[#94A3B8]">Total earned</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F8FAFC]">
                {wallet.totalEarned.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#94A3B8]">Earned today</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#34D399]">
                +{dailyEarned.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#94A3B8]">Pending</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#F3D986]">
                {wallet.pendingCoins.toLocaleString()}
              </p>
            </div>
          </div>

          <div className="mt-5 border-t border-[#244438] pt-4">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Daily earning cap progress</span>
              <span className="font-mono font-medium tabular-nums text-[#F8FAFC]">
                {dailyEarned} / {dailyLimit} ({dailyLimitPct}%)
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#172B23]">
              <div
                className="h-full rounded-full bg-[#10B981] transition-all duration-500"
                style={{ width: `${dailyLimitPct}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3 — Daily Check-in (7-Day Journey) */}
      <section aria-labelledby="checkin-heading" className="vr-reward-enter vr-delay-3">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="checkin-heading" className="text-base font-bold text-[#F8FAFC]">
              Daily Check-in
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Current streak: <span className="font-mono font-semibold tabular-nums text-[#F3D986]">{streak}</span> {streak === 1 ? 'day' : 'days'} · Server-verified once per UTC day
            </p>
          </div>

          <div className="relative">
            {flyBurstKey > 0 && (
              <div key={flyBurstKey} aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="vr-fly-coin vr-fly-1" />
                <span className="vr-fly-coin vr-fly-2" />
                <span className="vr-fly-coin vr-fly-3" />
                <span className="vr-fly-coin vr-fly-4" />
                <span className="vr-fly-coin vr-fly-5" />
                <span className="vr-fly-coin vr-fly-6" />
              </div>
            )}
            <button
              type="button"
              disabled={dailyClaiming || dailyClaimedToday}
              onClick={() => void handleDailyClaim()}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-6 text-xs font-bold whitespace-nowrap transition-all ${
                dailyClaimedToday
                  ? 'border border-[#10B981]/35 bg-[#172B23] text-[#34D399]'
                  : 'vr-btn-gold-shimmer text-[#F8FAFC] disabled:opacity-70'
              }`}
            >
              {dailyClaiming ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : dailyClaimedToday ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Coins className="h-4 w-4" />
              )}
              {dailyClaimedToday
                ? 'Checked In Today'
                : dailyClaiming
                ? 'Collecting...'
                : `Collect Coins (+${dailyLoginReward})`}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
          {[1, 2, 3, 4, 5, 6, 7].map((dayNum) => {
            const isCompleted = dayNum <= completedStreakSteps;
            const isCurrent = !dailyClaimedToday && dayNum === completedStreakSteps + 1;
            const isDay7 = dayNum === 7;
            const highlightPop = justCheckedIn && dayNum === completedStreakSteps;
            return (
              <div
                key={dayNum}
                className={`vr-reward-card relative flex flex-col items-center justify-between rounded-xl border px-1 py-3 text-center sm:px-2 ${
                  highlightPop ? 'animate-checkin-pop' : ''
                } ${
                  isDay7
                    ? isCompleted || isCurrent
                      ? 'vr-day7-milestone vr-day-glow'
                      : 'vr-day7-milestone border-[#D4AF37]/65'
                    : isCompleted
                    ? 'border-[#D4AF37]/75 bg-gradient-to-b from-[#FAF3DC] to-[#D4AF37]/15'
                    : isCurrent
                    ? 'vr-day-glow border-[#D4AF37] bg-[#FFFDF7]'
                    : 'border-[#244438] bg-[#12221B]/92'
                }`}
              >
                <span className={`text-[10px] font-bold ${isDay7 ? 'text-[#F3D986]' : 'text-[#94A3B8]'}`}>
                  D{dayNum}
                </span>
                <div className="my-1.5 flex h-6 w-6 items-center justify-center">
                  {isCompleted ? (
                    <span className={`flex h-5 w-5 items-center justify-center rounded-full bg-[#10B981] text-white shadow-xs ${highlightPop ? 'animate-checkin-pop' : ''}`}>
                      <Check className="h-3 w-3" />
                    </span>
                  ) : isDay7 ? (
                    <Crown className="h-4 w-4 text-[#D4AF37]" />
                  ) : (
                    <Coins
                      className={`h-4 w-4 ${
                        isCurrent ? 'text-[#D4AF37]' : 'text-[#7C9289]/65'
                      }`}
                    />
                  )}
                </div>
                <span className="font-mono text-[10px] font-bold tabular-nums text-[#F8FAFC]">
                  +{dailyLoginReward}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 4 — Daily Missions */}
      <section aria-labelledby="daily-missions-heading" className="vr-reward-enter vr-delay-4">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 id="daily-missions-heading" className="text-base font-bold text-[#F8FAFC]">
              Daily Missions
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Verified repeatable tasks that reset daily
            </p>
          </div>
          <span className="font-mono text-xs font-medium tabular-nums text-[#94A3B8]">
            {dailyMissions.filter(isTaskCompleted).length}/{dailyMissions.length} done
          </span>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="vr-skeleton h-24 rounded-2xl" />
            ))}
          </div>
        ) : dailyMissions.length === 0 ? (
          <div className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 px-6 py-8 text-center">
            <Target className="mx-auto h-5 w-5 text-[#34D399]" />
            <p className="mt-2 text-sm font-semibold text-[#F8FAFC]">
              No active daily missions
            </p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Watch, like, and comment on reels in the feed to keep earning daily engagement rewards.
            </p>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('feed')}
                className="mt-4 min-h-[38px] rounded-full border border-[#244438] px-5 text-xs font-semibold text-[#60A5FA] hover:bg-[#2563EB]/16"
              >
                Open feed
              </button>
            )}
          </div>
        ) : (
          <div className="vr-shadow divide-y divide-[#244438] overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90">
            {dailyMissions.map((task) => {
              const Icon = getCategoryIcon(task.category);
              const done = isTaskCompleted(task);
              const progress = getTaskProgress(task);
              const pct = Math.min(100, Math.round((progress / Math.max(1, task.targetCount)) * 100));
              const expanded = expandedTaskId === task.id;
              return (
                <div key={task.id} className="p-4 sm:p-5">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#244438] bg-[#172B23] text-[#F8FAFC]">
                      <Icon className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedTaskId(expanded ? null : task.id)}
                          className="flex items-center gap-1.5 text-left"
                        >
                          <span className="text-sm font-semibold text-[#F8FAFC]">
                            {task.title}
                          </span>
                          {expanded ? (
                            <ChevronUp className="h-3.5 w-3.5 text-[#94A3B8]" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" />
                          )}
                        </button>
                        <span className="font-mono text-xs font-semibold tabular-nums text-[#F3D986]">
                          +{task.rewardCoins} coins
                        </span>
                      </div>

                      <p className="mt-1 text-xs text-[#94A3B8]">
                        {task.description}
                      </p>

                      <div className="mt-3 flex items-center gap-3">
                        <div className="flex-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#172B23]">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
 done ? 'bg-[#10B981]' : 'bg-[#D4AF37]'
 }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="mt-1 flex justify-between text-[11px] text-[#94A3B8]">
                            <span>{done ? 'Claimed' : progress >= task.targetCount ? 'Ready to claim' : 'In progress'}</span>
                            <span className="font-mono tabular-nums">
                              {progress} / {task.targetCount}
                            </span>
                          </div>
                        </div>

                        {done ? (
                          <span className="inline-flex min-h-[34px] shrink-0 items-center gap-1 text-xs font-semibold text-[#34D399]">
                            <Check className="h-3.5 w-3.5" />
                            Done
                          </span>
                        ) : progress >= task.targetCount ? (
                          <button
                            type="button"
                            disabled={claimingId === task.id}
                            onClick={() => void handleClaimTask(task)}
                            className="vr-btn-gold-shimmer inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-bold text-[#F8FAFC] disabled:opacity-60"
                          >
                            {claimingId === task.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Coins className="h-3.5 w-3.5" />
                            )}
                            {claimingId === task.id ? 'Claiming...' : 'Claim'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleTaskContinue(task)}
                            className="min-h-[34px] shrink-0 rounded-full border border-[#2563EB]/30 bg-[#2563EB]/16 px-4 text-xs font-semibold text-[#60A5FA] hover:bg-[#2563EB]/25"
                          >
                            Continue
                          </button>
                        )}
                      </div>

                      {expanded && (
                        <div className="mt-3 border-t border-[#244438] pt-3 text-xs text-[#94A3B8]">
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
      <section aria-labelledby="vip-benefits-heading" className="vr-reward-enter vr-delay-5">
        <div className="mb-4">
          <h2 id="vip-benefits-heading" className="text-base font-bold text-[#F8FAFC]">
            VIP Benefits
          </h2>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            Active features and upcoming membership perks
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {vipBenefits.map((benefit) => {
            const Icon = benefit.icon;
            return (
              <div
                key={benefit.title}
                className={`vr-shadow vr-reward-card rounded-xl border p-4 backdrop-blur-xs ${
                  benefit.active
                    ? 'border-[#D4AF37]/55 bg-[#14271F]/88'
                    : 'border-[#244438] bg-[#12221B]/92'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon
                    className={`h-4 w-4 ${
 benefit.active
 ? 'text-[#D4AF37]'
 : 'text-[#7C9289]'
 }`}
                  />
                  <span
                    className={`text-[11px] font-semibold ${
 benefit.active
 ? 'text-[#34D399]'
 : 'text-[#7C9289]'
 }`}
                  >
                    {benefit.active ? 'Active' : 'Coming Soon'}
                  </span>
                </div>
                <h3 className="mt-3 text-sm font-semibold text-[#F8FAFC]">
                  {benefit.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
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
            <h2 id="achievements-heading" className="text-base font-bold text-[#F8FAFC]">
              Achievements & Badges
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Select any badge to inspect unlock criteria
            </p>
          </div>
          <span className="font-mono text-xs font-medium tabular-nums text-[#94A3B8]">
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
                className={`vr-shadow vr-reward-card rounded-xl border p-4 text-left backdrop-blur-xs ${
                  item.unlocked
                    ? 'border-[#D4AF37]/70 bg-[#D4AF37]/14'
                    : 'border-[#244438] bg-[#12221B]/92'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-full border ${
 item.unlocked
 ? 'border-[#D4AF37]/65 bg-[#D4AF37]/14 text-[#D4AF37]'
 : 'border-[#244438] bg-[#172B23] text-[#94A3B8]'
 }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  {item.unlocked ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#34D399]" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-[#7C9289]" />
                  )}
                </div>
                <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">
                  {item.title}
                </p>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-[#94A3B8]">
                  {item.progress} / {item.target}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#172B23]">
                  <div
                    className={`h-full rounded-full ${item.unlocked ? 'bg-[#D4AF37]' : 'bg-[#10B981]/50'}`}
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
            <h2 id="weekly-challenges-heading" className="text-base font-bold text-[#F8FAFC]">
              Weekly Challenges
            </h2>
            <p className="mt-0.5 text-xs text-[#94A3B8]">
              Milestone goals for higher coin rewards
            </p>
          </div>
          <span className="font-mono text-xs font-medium tabular-nums text-[#94A3B8]">
            {weeklyChallenges.filter(isTaskCompleted).length}/{weeklyChallenges.length} done
          </span>
        </div>

        {weeklyChallenges.length === 0 ? (
          <div className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 px-6 py-8 text-center text-xs text-[#94A3B8]">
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
                  className="vr-shadow vr-reward-card rounded-2xl border border-[#244438] bg-[#12221B]/92 p-5 backdrop-blur-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setExpandedChallengeId(expanded ? null : ch.id)}
                        className="flex items-center gap-1.5 text-left"
                      >
                        <h3 className="text-sm font-semibold text-[#F8FAFC]">
                          {ch.title}
                        </h3>
                        {expanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-[#94A3B8]" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" />
                        )}
                      </button>
                      <p className="mt-1 text-xs text-[#94A3B8]">
                        {ch.description}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-[#F3D986]">
                      +{ch.rewardCoins} coins
                    </span>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-4">
                    <div className="min-w-[160px] flex-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#172B23]">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
 done ? 'bg-[#10B981]' : 'bg-[#D4AF37]'
 }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-1.5 flex justify-between text-[11px] text-[#94A3B8]">
                        <span>Ends {ch.endDate}</span>
                        <span className="font-mono tabular-nums">
                          {progress} / {ch.targetCount}
                        </span>
                      </div>
                    </div>

                    {done ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#34D399]">
                        <Check className="h-3.5 w-3.5" />
                        Claimed
                      </span>
                    ) : progress >= ch.targetCount ? (
                      <button
                        type="button"
                        disabled={claimingId === ch.id}
                        onClick={() => void handleClaimTask(ch)}
                        className="vr-btn-gold-shimmer inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-5 text-xs font-bold text-[#F8FAFC] disabled:opacity-60"
                      >
                        {claimingId === ch.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Coins className="h-3.5 w-3.5" />
                        )}
                        {claimingId === ch.id ? 'Claiming...' : 'Claim Reward'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleTaskContinue(ch)}
                        className="min-h-[36px] rounded-full border border-[#2563EB]/30 bg-[#2563EB]/16 px-4 text-xs font-semibold text-[#60A5FA] hover:bg-[#2563EB]/25"
                      >
                        Go to {ch.category === 'profile' ? 'Profile' : ch.category === 'follow' ? 'Explore' : ch.category === 'referral' ? 'Referrals' : 'Feed'}
                      </button>
                    )}
                  </div>

                  {expanded && (
                    <div className="mt-3 border-t border-[#244438] pt-3 text-xs leading-relaxed text-[#94A3B8]">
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
          <h2 id="referrals-heading" className="text-base font-bold text-[#F8FAFC]">
            Referral Rewards
          </h2>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            Invite creators using your unique code; self-referrals are blocked server-side
          </p>
        </div>

        <div className="vr-shadow rounded-2xl border border-[#244438] bg-[#12221B]/90 p-6">
          <div className="grid gap-6 md:grid-cols-12">
            <div className="space-y-3 md:col-span-7">
              <p className="text-xs font-medium text-[#94A3B8]">Personal referral code</p>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4AF37]/55 bg-[#D4AF37]/14 px-4 py-3">
                <span className="font-mono text-xl font-bold tracking-widest text-[#F8FAFC]">
                  {profile.referralCode}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(profile.referralCode, 'code')}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#064E3B] px-4 text-xs font-semibold text-white hover:bg-[#064E3B]"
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
                  className="min-w-0 flex-1 rounded-xl border border-[#244438] bg-[#0B1411] px-3.5 py-2 font-mono text-xs text-[#CBD5E1]"
                />
                <button
                  type="button"
                  onClick={() => void copyText(inviteLink, 'link')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/16 px-4 text-xs font-semibold text-[#60A5FA] hover:bg-[#2563EB]/25"
                >
                  {copied === 'link' ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Share2 className="h-3.5 w-3.5" />}
                  Share Link
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-4 border-t border-[#244438] pt-5 md:col-span-5 md:border-l md:border-t-0 md:pl-6 md:pt-0">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-[#94A3B8]">Invited</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#F8FAFC]">
                    {referrals.length}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#94A3B8]">Rewarded</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#34D399]">
                    {rewardedReferrals}
                  </p>
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-[#94A3B8]">
                  <span>Conversion</span>
                  <span className="font-mono font-medium tabular-nums">
                    {referrals.length > 0 ? Math.round((rewardedReferrals / referrals.length) * 100) : 0}%
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#172B23]">
                  <div
                    className="h-full rounded-full bg-[#10B981]"
                    style={{
                      width: `${referrals.length > 0 ? Math.round((rewardedReferrals / referrals.length) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {referrals.length > 0 && (
            <div className="mt-5 border-t border-[#244438] pt-4">
              <p className="mb-2 text-xs font-semibold text-[#F8FAFC]">
                Referral history
              </p>
              <div className="divide-y divide-[#244438]">
                {referrals.slice(0, 5).map((r) => (
                  <div key={r.referredUid} className="flex items-center justify-between py-2.5 text-xs">
                    <span className="font-semibold text-[#F8FAFC]">
                      @{r.referredUsername}
                    </span>
                    <div className="flex items-center gap-3 text-[#94A3B8]">
                      <span className="capitalize">{r.status}</span>
                      <span className="font-mono font-semibold tabular-nums text-[#F3D986]">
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

        </>
      )}

      {(hubTab === 'overview' || hubTab === 'ledger') && (
      <section ref={historySectionRef} aria-labelledby="tx-history-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 id="tx-history-heading" className="text-base font-bold text-[#F8FAFC]">
            Transaction History
          </h2>

          <div className="flex items-center gap-1 rounded-full border border-[#244438] bg-[#12221B]/90 p-0.5">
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
 ? 'bg-[#2563EB] text-white'
 : 'text-[#94A3B8] hover:text-[#F8FAFC]'
 }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="vr-shadow overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90">
          {visibleTransactions.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Clock className="mx-auto h-6 w-6 text-[#7C9289]" />
              <p className="mt-2.5 text-sm font-semibold text-[#F8FAFC]">
                No transactions to display
              </p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                {txTab === 'spent'
                  ? 'No coin spending events recorded yet.'
                  : 'Complete your daily check-in or watch reels to see ledger activity.'}
              </p>
            </div>
          ) : (
            <>
              <div className="divide-y divide-[#244438]">
                {visibleTransactions.map((tx) => {
                  const isPositive = tx.amount >= 0;
                  return (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-[#172B23]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
 isPositive
 ? 'border-[#10B981]/30 bg-[#172B23]'
 : 'border-[#C94A4A]/30 bg-[#C94A4A]/10'
 }`}
                        >
                          {isPositive ? (
                            <ArrowDownLeft className="h-3.5 w-3.5 text-[#34D399]" />
                          ) : (
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#FCA5A5]" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#F8FAFC]">
                            {tx.description}
                          </p>
                          <p className="text-xs text-[#94A3B8]">
                            {tx.type.replace(/_/g, ' ')} · {formatTimestamp(tx.createdAt)} · <span className="capitalize">{tx.status}</span>
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-sm font-semibold tabular-nums ${
 isPositive ? 'text-[#34D399]' : 'text-[#FCA5A5]'
 }`}
                      >
                        {isPositive ? `+${tx.amount}` : tx.amount}
                      </span>
                    </div>
                  );
                })}
              </div>

              {filteredTransactions.length > txVisibleCount && (
                <div className="border-t border-[#244438] p-3 text-center">
                  <button
                    type="button"
                    onClick={() => setTxVisibleCount((n) => n + 10)}
                    className="min-h-[36px] rounded-full border border-[#244438] px-5 text-xs font-semibold text-[#60A5FA] hover:bg-[#2563EB]/16"
                  >
                    Load More ({filteredTransactions.length - txVisibleCount} remaining)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
      )}

      {/* Promotional Points Disclosure */}
      <footer className="flex items-start gap-3 border-t border-[#244438] pt-6 text-xs leading-relaxed text-[#94A3B8]">
        <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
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
          className="animate-sheet-up vr-shadow-modal flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#244438] bg-[#12221B]/90 text-[#F0FDF4] sm:max-h-[85dvh] sm:max-w-xl sm:rounded-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mobile sheet handle */}
          <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#244438] sm:hidden" />

          {/* Sticky Modal Header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#244438] bg-[#14271F]/88 px-5 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/60 bg-[#D4AF37]/14">
                <Crown className="h-4 w-4 text-[#D4AF37]" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold tracking-tight text-[#F8FAFC]">
                  Membership Details
                </h2>
                <p className="truncate text-[11px] font-medium text-[#94A3B8]">
                  {evaluatedTier.current.name} · @{profile.username}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMembershipModalOpen(false)}
              aria-label="Close membership details"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] transition-colors hover:bg-[#172B23] hover:text-[#F8FAFC]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
            {/* Current Member Standing & 7-Tier Progression */}
            <section className="rounded-xl border border-[#D4AF37]/65 bg-gradient-to-br from-[#D4AF37]/15 to-[#172B23] p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#D4AF37]/60 bg-[#12221B]/90">
                    <TierBadge tier={evaluatedTier.current.id} tierConfigs={vipTierDefs} size="lg" interactive={false} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#F3D986]">
                      Current Tier
                    </p>
                    <p className="font-display text-xl font-bold text-[#F8FAFC]">
                      {evaluatedTier.current.name}
                    </p>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-[11px] text-[#94A3B8]">Total earned coins</p>
                  <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-[#F8FAFC]">
                    {wallet.totalEarned.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="mt-4 border-t border-[#D4AF37]/35 pt-4">
                <TierProgressionLine evaluated={evaluatedTier} tierConfigs={vipTierDefs} />
              </div>
            </section>

            {/* All 7 Membership Levels */}
            <section aria-labelledby="modal-levels-heading">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 id="modal-levels-heading" className="text-sm font-bold text-[#F8FAFC]">
                  All Membership Levels
                </h3>
                <span className="text-[11px] text-[#94A3B8]">
                  {vipTierDefs.length} tiers
                </span>
              </div>

              <div className="space-y-2.5">
                {vipTierDefs.map((tier) => {
                  const isCurrent = tier.id === evaluatedTier.current.id;
                  const isUnlocked = evaluatedTier.currentIndex >= vipTierDefs.findIndex((t) => t.id === tier.id);
                  return (
                    <div
                      key={tier.id}
                      className={`rounded-xl border p-3.5 sm:p-4 ${
                        isCurrent
                          ? 'border-[#D4AF37]/80 bg-[#D4AF37]/14'
                          : isUnlocked
                          ? 'border-[#10B981]/40 bg-[#172B23]'
                          : 'border-[#244438] bg-[#12221B]/90'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <TierBadge tier={tier.id} tierConfigs={vipTierDefs} size="md" interactive={false} />
                          <span className="text-sm font-bold text-[#F8FAFC]">
                            {tier.name}
                          </span>
                          {isCurrent ? (
                            <span className="rounded-md border border-[#D4AF37]/70 bg-[#12221B]/92 px-1.5 py-0.5 text-[10px] font-bold text-[#F3D986]">
                              Current
                            </span>
                          ) : isUnlocked ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#34D399]">
                              <Check className="h-3 w-3" />
                              Unlocked
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-[#7C9289]">
                              <Lock className="h-2.5 w-2.5" />
                              Locked
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-[#94A3B8]">
                          {tier.minCoinsEarned.toLocaleString()}+ coins
                          {tier.minReferrals > 0 ? ` · ${tier.minReferrals} ref` : ''}
                          {tier.minPosts > 0 ? ` · ${tier.minPosts} posts` : ''}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#94A3B8]">
                        {tier.description}
                      </p>
                      {tier.benefits.length > 0 && (
                        <ul className="mt-2 space-y-1 text-[11px] text-[#CBD5E1]">
                          {tier.benefits.map((b, bi) => (
                            <li key={bi} className="flex items-center gap-1.5">
                              <Check className="h-3 w-3 shrink-0 text-[#34D399]" />
                              <span>{b}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Active Benefits */}
            <section aria-labelledby="modal-active-benefits-heading">
              <h3 id="modal-active-benefits-heading" className="mb-3 text-sm font-bold text-[#F8FAFC]">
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
                        className="flex items-start gap-3 rounded-xl border border-[#D4AF37]/40 bg-[#14271F]/88 p-3.5"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#D4AF37]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#F8FAFC]">
                              {benefit.title}
                            </p>
                            <span className="shrink-0 text-[10px] font-semibold text-[#34D399]">
                              Active
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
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
              <h3 id="modal-upcoming-benefits-heading" className="mb-3 text-sm font-bold text-[#F8FAFC]">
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
                        className="flex items-start gap-3 rounded-xl border border-[#244438] p-3.5"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#7C9289]" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-[#F8FAFC]">
                              {benefit.title}
                            </p>
                            <span className="shrink-0 text-[10px] font-medium text-[#7C9289]">
                              Coming Soon
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">
                            {benefit.desc}
                          </p>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>

            <p className="border-t border-[#244438] pt-4 text-[11px] leading-relaxed text-[#94A3B8]">
              Tiers are calculated strictly from total earned coins stored in your verified ledger. Coins are virtual promotional points with no cash withdrawal value.
            </p>
          </div>

          {/* Sticky Footer */}
          <div className="pb-safe-modal shrink-0 border-t border-[#244438] bg-[#12221B]/90 px-5 pt-3.5 sm:px-6 sm:pb-4">
            <button
              type="button"
              onClick={() => setMembershipModalOpen(false)}
              className="min-h-[44px] w-full rounded-xl bg-[#064E3B] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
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
            className="animate-modal-pop vr-shadow-modal max-h-[85dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-[#D4AF37]/60 bg-[#12221B]/90 p-6 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#D4AF37]/65 bg-[#D4AF37]/14 text-[#D4AF37]">
              <selectedAchievement.icon className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-bold text-[#F8FAFC]">
              {selectedAchievement.title}
            </h2>
            <p className={`mt-1 text-xs font-semibold ${selectedAchievement.unlocked ? 'text-[#34D399]' : 'text-[#94A3B8]'}`}>
              {selectedAchievement.unlocked ? 'Unlocked' : 'In progress'}
            </p>
            <p className="mt-3 text-sm text-[#CBD5E1]">
              {selectedAchievement.criteria}
            </p>
            <div className="mt-5">
              <div className="flex justify-between text-xs text-[#94A3B8]">
                <span>Progress</span>
                <span className="font-mono font-semibold tabular-nums text-[#F8FAFC]">
                  {selectedAchievement.progress} / {selectedAchievement.target}
                </span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#172B23]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#10B981] to-[#D4AF37]"
                  style={{
                    width: `${Math.min(100, Math.round((selectedAchievement.progress / Math.max(1, selectedAchievement.target)) * 100))}%`,
                  }}
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAchievement(null)}
              className="mt-6 min-h-[42px] w-full rounded-xl bg-[#064E3B] text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
            >
              Close
            </button>
          </div>
        )}
      </ModalPortal>

      <CoinSuccessModal
        open={coinPopup.open}
        onClose={() => setCoinPopup((prev) => ({ ...prev, open: false }))}
        amount={coinPopup.amount}
        newBalance={coinPopup.newBalance}
        title={coinPopup.title}
        subtitle={coinPopup.subtitle}
      />

      <TopTippersModal
        open={topTippersOpen}
        onClose={() => setTopTippersOpen(false)}
        currentUid={profile.uid}
        isAdmin={isAdmin}
        onViewCreator={onViewCreator}
        onExploreReels={onNavigate ? () => onNavigate('reels') : undefined}
      />
      </div>
    </div>
  );
}
