import { useEffect, useState } from 'react';
import { Copy, Check, Share2, Users, Coins } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import { listMyReferrals } from '../lib/db.ts';
import { formatTimestamp } from '../lib/validation.ts';
import type { ReferralRecord } from '../types.ts';

interface ReferralsViewProps {
  onOpenAuth: () => void;
}

export function ReferralsView({ onOpenAuth }: ReferralsViewProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!profile) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const list = await listMyReferrals(profile.uid);
        if (active) setReferrals(list);
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [profile]);

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#DCE5DF] bg-[#EAF2ED] text-[#123C32]">
          <Users className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#123C32]">Invite Friends & Earn Coins</h1>
        <p className="mt-2 text-sm text-[#68756E]">
          Sign in to receive your unique referral code, share your invite link, and track verified referrals.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-xl bg-[#123C32] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Sign in to get invite code
        </button>
      </div>
    );
  }

  const inviteLink = `${window.location.origin}/?ref=${profile.referralCode}`;
  const rewardedCount = referrals.filter((r) => r.status === 'rewarded').length;
  const totalRewardCoins = referrals
    .filter((r) => r.status === 'rewarded')
    .reduce((sum, r) => sum + r.rewardCoins, 0);

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(type);
      showToast(type === 'code' ? 'Code copied' : 'Invite link copied', 'success');
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      showToast('Copy failed', 'error');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="border-b border-[#DCE5DF] pb-6">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#123C32] sm:text-3xl">Referrals</h1>
        <p className="mt-1 text-sm text-[#68756E]">
          Self-referrals and duplicate accounts are automatically blocked.
        </p>
      </div>

      {/* Share Card */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-[#DCE5DF] bg-white p-6 shadow-[var(--vr-shadow)] lg:col-span-2">
          <p className="text-xs font-medium text-[#68756E]">
            Your unique referral code
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE5DF] bg-[#FAF9F5] px-4 py-3">
            <span className="font-mono text-2xl font-bold tracking-widest text-[#123C32]">
              {profile.referralCode}
            </span>
            <button
              type="button"
              onClick={() => void copyText(profile.referralCode, 'code')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#123C32] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
            >
              {copied === 'code' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === 'code' ? 'Copied' : 'Copy Code'}
            </button>
          </div>

          <p className="mt-5 text-xs font-medium text-[#68756E]">
            Shareable invite link
          </p>
          <div className="mt-2 flex gap-2">
            <input
              type="text"
              readOnly
              value={inviteLink}
              className="min-w-0 flex-1 rounded-xl border border-[#DCE5DF] bg-[#F5F7F5] px-3.5 py-2.5 font-mono text-xs text-[#17251F] focus:border-[#26845F] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void copyText(inviteLink, 'link')}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#1769E8]/30 bg-[#EAF1FF] px-4 text-xs font-semibold text-[#1769E8] transition-colors hover:bg-[#DDE9FF]"
            >
              {copied === 'link' ? <Check className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
              {copied === 'link' ? 'Copied' : 'Copy Link'}
            </button>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl border border-[#DCE5DF] bg-white p-6 shadow-[var(--vr-shadow)]">
          <div>
            <p className="text-xs text-[#68756E]">Invited users</p>
            <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#123C32]">{referrals.length}</p>
          </div>
          <div className="mt-4 border-t border-[#DCE5DF] pt-4">
            <p className="text-xs text-[#68756E]">Verified & rewarded</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#26845F]">{rewardedCount}</p>
          </div>
          <div className="mt-4 border-t border-[#DCE5DF] pt-4">
            <p className="text-xs text-[#68756E]">Referral coins earned</p>
            <p className="mt-1 flex items-center gap-1.5 font-mono text-2xl font-bold tabular-nums text-[#9A782C]">
              <Coins className="h-5 w-5" />
              {totalRewardCoins}
            </p>
          </div>
        </div>
      </div>

      {/* Invited History Table */}
      <section className="mt-8 overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-[var(--vr-shadow)]">
        <div className="border-b border-[#DCE5DF] p-5">
          <h2 className="font-display text-base font-semibold text-[#123C32]">Referral History</h2>
        </div>

        {loading ? (
          <div className="p-5">
            <div className="h-14 animate-pulse rounded-xl bg-[#EEF2EF]" />
          </div>
        ) : referrals.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-[#68756E]">
            No referrals yet. Share your code with friends to earn bonus coins when they verify.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#DCE5DF] bg-[#FAF9F5] text-xs text-[#68756E]">
                <tr>
                  <th className="px-5 py-3 font-medium">Invited User</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Joined</th>
                  <th className="px-5 py-3 text-right font-medium">Reward</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE5DF]">
                {referrals.map((r) => (
                  <tr key={r.referredUid} className="hover:bg-[#F5F7F5]">
                    <td className="px-5 py-3.5 font-medium text-[#123C32]">@{r.referredUsername}</td>
                    <td className="px-5 py-3.5 text-xs capitalize text-[#68756E]">
                      {r.status}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-[#68756E]">
                      {formatTimestamp(r.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-semibold tabular-nums text-[#9A782C]">
                      {r.rewardCoins}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
