import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  Gift,
  Loader2,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  claimReferralReward,
  getMyReferredRecord,
  getRewardRulesSafe,
  listMyReferrals,
} from '../lib/db.ts';
import { DEFAULT_REWARD_RULES, formatTimestamp } from '../lib/validation.ts';
import type { ReferralRecord, RewardRules } from '../types.ts';
import { ShareSheetModal } from './ShareSheetModal.tsx';
import { ReferralRewardModal } from './ReferralRewardModal.tsx';

interface ReferralsViewProps {
  onOpenAuth: () => void;
}

const STATUS_BADGE: Record<
  ReferralRecord['status'],
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  eligible: {
    label: 'Eligible',
    className: 'border-[#10B981]/30 bg-[#172B23] text-[#F8FAFC]',
    icon: CheckCircle2,
  },
  rewarded: {
    label: 'Rewarded',
    className: 'border-[#D4AF37]/55 bg-[#FAF3DC] text-[#F3D986]',
    icon: Sparkles,
  },
  pending: {
    label: 'Pending Verification',
    className: 'border-[#244438] bg-[#0B1411] text-[#94A3B8]',
    icon: Clock,
  },
  flagged: {
    label: 'Under Review',
    className: 'border-[#D4AF37]/50 bg-[#FFF8EB] text-[#F3D986]',
    icon: ShieldAlert,
  },
  rejected: {
    label: 'Rejected',
    className: 'border-[#C94A4A]/30 bg-[#EF4444]/14 text-[#FCA5A5]',
    icon: XCircle,
  },
};

export function ReferralsView({ onOpenAuth }: ReferralsViewProps) {
  const { profile, refreshWallet, refreshGamification } = useAuth();
  const { showToast } = useToast();

  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [myReferredRecord, setMyReferredRecord] = useState<ReferralRecord | null>(null);
  const [rules, setRules] = useState<RewardRules>({
    ...DEFAULT_REWARD_RULES,
    updatedByUid: 'system',
  });
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [claimingKey, setClaimingKey] = useState<string | null>(null);
  const [celebration, setCelebration] = useState<{
    open: boolean;
    role: 'inviter' | 'referred';
    coins: number;
    friendUsername?: string;
    referredUid: string;
    claimed: boolean;
    newBalance?: number;
  } | null>(null);

  const loadData = useCallback(async () => {
    if (!profile) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [list, ownRef, rewardRules] = await Promise.all([
        listMyReferrals(profile.uid),
        getMyReferredRecord(profile.uid),
        getRewardRulesSafe(),
      ]);
      setReferrals(list);
      setMyReferredRecord(ownRef);
      setRules(rewardRules);
    } catch {
      // handled silently
    } finally {
      setLoading(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleClaim = async (refRecord: ReferralRecord, role: 'inviter' | 'referred') => {
    if (!profile) return;
    const key = `${role}_${refRecord.referredUid}`;
    setClaimingKey(key);
    try {
      const res = await claimReferralReward(refRecord.referredUid, role, profile.uid);
      if (res.claimed) {
        await Promise.all([refreshWallet(), refreshGamification(), loadData()]);
        setCelebration({
          open: true,
          role,
          coins: res.coins,
          friendUsername: refRecord.referredUsername,
          referredUid: refRecord.referredUid,
          claimed: true,
          newBalance: res.newBalance,
        });
      } else {
        showToast(res.reason || 'Could not claim reward', 'error');
      }
    } finally {
      setClaimingKey(null);
    }
  };

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/45 bg-[#FAF3DC] text-[#F3D986]">
          <Gift className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">
          Invite Friends &amp; Earn Coins
        </h1>
        <p className="mt-2 text-sm text-[#94A3B8]">
          Sign in to unlock your unique referral code, share your link across social apps, and earn bonus Coins together with every friend who joins.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="vr-btn-primary mt-6 min-h-[44px] px-6 text-sm font-semibold"
        >
          Sign in to get invite code
        </button>
      </div>
    );
  }

  const inviteLink = `${window.location.origin}/?ref=${profile.referralCode}`;
  const inviterRewardAmount = rules.inviterReward ?? rules.referralReward ?? 100;
  const newUserRewardAmount = rules.newUserReferralReward ?? 50;
  const referralsEnabled = rules.referralsEnabled !== false;

  const successfulCount = referrals.filter(
    (r) => r.status === 'eligible' || r.status === 'rewarded'
  ).length;
  const pendingCount = referrals.filter(
    (r) => r.status === 'pending' || r.status === 'flagged'
  ).length;
  const rejectedCount = referrals.filter((r) => r.status === 'rejected').length;

  const totalReferralCoins =
    referrals
      .filter((r) => r.inviterClaimed || r.status === 'rewarded')
      .reduce((sum, r) => sum + (r.inviterRewardCoins ?? r.rewardCoins ?? 0), 0) +
    (myReferredRecord?.referredClaimed ? myReferredRecord.referredRewardCoins ?? 0 : 0);

  const unclaimedInviterRefs = referrals.filter(
    (r) =>
      (r.status === 'eligible' || r.status === 'rewarded') &&
      !r.inviterClaimed &&
      (r.inviterRewardCoins ?? r.rewardCoins ?? 0) > 0
  );

  const hasUnclaimedWelcome = Boolean(
    myReferredRecord &&
      (myReferredRecord.status === 'eligible' || myReferredRecord.status === 'rewarded') &&
      !myReferredRecord.referredClaimed &&
      (myReferredRecord.referredRewardCoins ?? 0) > 0
  );

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      showToast(type === 'code' ? 'Referral code copied!' : 'Invite link copied!', 'success');
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      showToast('Copy failed', 'error');
    }
  };

  return (
    <div className="animate-view-in mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
      {/* Premium Hero Banner */}
      <div className="relative overflow-hidden rounded-3xl border border-[#D4AF37]/50 bg-[linear-gradient(135deg,#022C22_0%,#064E3B_55%,#0C3D2E_100%)] p-6 text-white shadow-[var(--vr-shadow-md)] sm:p-8">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-[#D4AF37]/20 blur-2xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D4AF37]/50 bg-white/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#F5E0A3]">
              <Gift className="h-3.5 w-3.5" />
              Invite Friends &amp; Earn Coins
            </span>
            <h1 className="mt-3 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Share VeloReels &amp; Grow Together
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#D8EAE0]">
              When a verified friend joins with your link, you earn{' '}
              <span className="font-bold text-[#F5E0A3]">{inviterRewardAmount} Coins</span> and your
              friend receives{' '}
              <span className="font-bold text-[#F5E0A3]">{newUserRewardAmount} Welcome Coins</span>!
            </p>
            {!referralsEnabled && (
              <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#C94A4A]/25 px-3 py-1.5 text-xs font-medium text-[#FFDAD6]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                The referral program is currently paused by administrators.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="vr-btn-gold-shimmer vr-focus inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-2xl px-6 text-sm font-bold text-[#F8FAFC]"
          >
            <Share2 className="h-4 w-4" />
            Share Invite Link
          </button>
        </div>
      </div>

      {/* Claimable Referral Rewards Banner */}
      {(hasUnclaimedWelcome || unclaimedInviterRefs.length > 0) && (
        <section className="mt-6 space-y-3">
          {hasUnclaimedWelcome && myReferredRecord && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#D4AF37]/65 bg-[#FAF3DC] p-4 shadow-xs">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#12221B]/90 text-[#D4AF37] shadow-xs">
                  <Sparkles className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-bold text-[#F8FAFC]">
                    Welcome Referral Bonus Ready!
                  </p>
                  <p className="text-xs text-[#94A3B8]">
                    You joined with code <span className="font-mono font-semibold text-[#F8FAFC]">{myReferredRecord.referralCode}</span> — claim{' '}
                    <span className="font-bold text-[#F3D986]">+{myReferredRecord.referredRewardCoins} Coins</span>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={claimingKey === `referred_${myReferredRecord.referredUid}`}
                onClick={() => void handleClaim(myReferredRecord, 'referred')}
                className="vr-btn-gold-shimmer vr-focus inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-[#F8FAFC] disabled:opacity-60"
              >
                {claimingKey === `referred_${myReferredRecord.referredUid}` ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Coins className="h-3.5 w-3.5" />
                )}
                Collect +{myReferredRecord.referredRewardCoins}
              </button>
            </div>
          )}

          {unclaimedInviterRefs.map((refItem) => {
            const coins = refItem.inviterRewardCoins ?? refItem.rewardCoins ?? 0;
            const busy = claimingKey === `inviter_${refItem.referredUid}`;
            return (
              <div
                key={refItem.referredUid}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#10B981]/35 bg-[#172B23] p-4 shadow-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#12221B]/90 text-[#34D399] shadow-xs">
                    <Gift className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-[#F8FAFC]">
                      @{refItem.referredUsername} joined using your link!
                    </p>
                    <p className="text-xs text-[#94A3B8]">
                      Your invitation reward of{' '}
                      <span className="font-bold text-[#F3D986]">+{coins} Coins</span> is ready to collect.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleClaim(refItem, 'inviter')}
                  className="vr-btn-gold-shimmer vr-focus inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold text-[#F8FAFC] disabled:opacity-60"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Coins className="h-3.5 w-3.5" />
                  )}
                  Collect +{coins}
                </button>
              </div>
            );
          })}
        </section>
      )}

      {/* Share Code & KPI Summary */}
      <div className="mt-6 grid gap-5 lg:grid-cols-3">
        <div className="vr-card p-6 lg:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <p className="vr-label text-[#94A3B8]">Your unique referral code</p>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#34D399]">
              <ShieldCheck className="h-3.5 w-3.5" />
              Anti-fraud protected
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#244438] bg-[#14271F]/88 px-4 py-3">
            <span className="font-mono text-2xl font-bold tracking-widest text-[#F8FAFC]">
              {profile.referralCode}
            </span>
            <button
              type="button"
              onClick={() => void copyText(profile.referralCode, 'code')}
              className="vr-btn-primary vr-focus inline-flex min-h-[38px] items-center gap-1.5 px-4 text-xs font-semibold"
            >
              {copied === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'code' ? 'Copied' : 'Copy Code'}
            </button>
          </div>

          <p className="vr-label mt-5 text-[#94A3B8]">Shareable invite link</p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              readOnly
              value={inviteLink}
              onFocus={(e) => e.currentTarget.select()}
              className="vr-input min-w-0 flex-1 px-3.5 py-2.5 font-mono text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void copyText(inviteLink, 'link')}
                className="vr-focus inline-flex min-h-[40px] flex-1 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/16 px-4 text-xs font-semibold text-[#60A5FA] transition-colors hover:bg-[#2563EB]/25 sm:flex-initial"
              >
                {copied === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === 'link' ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="vr-btn-primary vr-focus inline-flex min-h-[40px] flex-1 shrink-0 items-center justify-center gap-1.5 px-4 text-xs font-semibold sm:flex-initial"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share
              </button>
            </div>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-[#7C9289]">
            Self-referrals, duplicate accounts, and unverified registrations are automatically excluded from referral rewards.
          </p>
        </div>

        {/* Real Referral KPIs */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1">
          <div className="vr-card flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-medium text-[#94A3B8]">Total Invites</p>
              <p className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-[#F8FAFC]">
                {referrals.length}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#172B23] text-[#F8FAFC]">
              <Users className="h-5 w-5" />
            </span>
          </div>
          <div className="vr-card flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-medium text-[#94A3B8]">Successful</p>
              <p className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-[#34D399]">
                {successfulCount}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#172B23] text-[#34D399]">
              <CheckCircle2 className="h-5 w-5" />
            </span>
          </div>
          <div className="vr-card flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-medium text-[#94A3B8]">Pending / Rejected</p>
              <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#F0FDF4]">
                {pendingCount}{' '}
                <span className="text-xs font-normal text-[#7C9289]">/ {rejectedCount}</span>
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B1411] text-[#94A3B8]">
              <Clock className="h-5 w-5" />
            </span>
          </div>
          <div className="vr-card-gold flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-medium text-[#F3D986]">Coins Earned</p>
              <p className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-[#F8FAFC]">
                {totalReferralCoins}
              </p>
            </div>
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#12221B]/90 text-[#D4AF37] shadow-xs">
              <Coins className="h-5 w-5" />
            </span>
          </div>
        </div>
      </div>

      {/* How It Works */}
      <section className="mt-6 grid gap-3 sm:grid-cols-3">
        {[
          {
            step: '1',
            title: 'Share Your Link',
            desc: 'Send your personal referral link via WhatsApp, Telegram, Facebook, Instagram, TikTok, or Messenger.',
          },
          {
            step: '2',
            title: 'Friend Joins & Verifies',
            desc: 'When your friend registers using your link, their account is verified and checked for eligibility.',
          },
          {
            step: '3',
            title: 'Both Earn Coins',
            desc: `You collect ${inviterRewardAmount} Coins and your friend collects ${newUserRewardAmount} Welcome Coins!`,
          },
        ].map((item) => (
          <div key={item.step} className="vr-card-ivory p-4">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#064E3B] font-mono text-xs font-bold text-[#F5E0A3]">
              {item.step}
            </span>
            <p className="mt-2.5 text-sm font-bold text-[#F8FAFC]">{item.title}</p>
            <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{item.desc}</p>
          </div>
        ))}
      </section>

      {/* Referral History Table */}
      <section className="vr-card mt-8 overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#244438] p-5">
          <h2 className="vr-card-title text-base">Referral History</h2>
          <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
            {referrals.length} {referrals.length === 1 ? 'record' : 'records'}
          </span>
        </div>

        {loading ? (
          <div className="space-y-2 p-5">
            <div className="vr-skeleton h-12 rounded-xl" />
            <div className="vr-skeleton h-12 rounded-xl" />
          </div>
        ) : referrals.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-[#F8FAFC]">No referrals yet</p>
            <p className="mt-1 text-xs text-[#94A3B8]">
              Share your invite link with friends to start earning referral Coins together.
            </p>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="vr-btn-primary mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              <Share2 className="h-3.5 w-3.5" />
              Invite Friends Now
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#244438] bg-[#14271F]/88 text-xs text-[#94A3B8]">
                <tr>
                  <th className="px-5 py-3 font-medium">Invited User</th>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 text-right font-medium">Reward</th>
                  <th className="px-5 py-3 text-right font-medium">Collection</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#244438]">
                {referrals.map((r) => {
                  const badge = STATUS_BADGE[r.status] || STATUS_BADGE.pending;
                  const BadgeIcon = badge.icon;
                  const coins = r.inviterRewardCoins ?? r.rewardCoins ?? 0;
                  const canClaim =
                    (r.status === 'eligible' || r.status === 'rewarded') &&
                    !r.inviterClaimed &&
                    coins > 0;
                  const busy = claimingKey === `inviter_${r.referredUid}`;
                  return (
                    <tr key={r.referredUid} className="hover:bg-[#0B1411]">
                      <td className="px-5 py-3.5 font-semibold text-[#F8FAFC]">
                        @{r.referredUsername}
                      </td>
                      <td className="px-4 py-3.5 text-xs capitalize text-[#94A3B8]">
                        {(r.source || 'direct_link').replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}
                        >
                          <BadgeIcon className="h-3 w-3" />
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#94A3B8]">
                        {formatTimestamp(r.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#F3D986]">
                        +{coins}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {r.inviterClaimed ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#34D399]">
                            <Check className="h-3.5 w-3.5" />
                            Collected
                          </span>
                        ) : canClaim ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleClaim(r, 'inviter')}
                            className="vr-btn-gold-shimmer inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold text-[#F8FAFC] disabled:opacity-60"
                          >
                            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Claim'}
                          </button>
                        ) : (
                          <span className="text-xs text-[#7C9289]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ShareSheetModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        customShare={{
          heading: 'Invite Friends & Earn Coins',
          subtitle: `Your code: ${profile.referralCode}`,
          title: 'Join me on VeloReels!',
          text: `Join VeloReels using my invite code ${profile.referralCode} and earn ${newUserRewardAmount} Welcome Coins!`,
          url: inviteLink,
          trackSourceParam: true,
        }}
      />

      {celebration && (
        <ReferralRewardModal
          open={celebration.open}
          role={celebration.role}
          amount={celebration.coins}
          friendUsername={celebration.friendUsername}
          onCollect={() => setCelebration(null)}
          onClose={() => setCelebration(null)}
        />
      )}
    </div>
  );
}
