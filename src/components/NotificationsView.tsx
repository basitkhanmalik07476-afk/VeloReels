import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bell,
  CheckCheck,
  Coins,
  Crown,
  Heart,
  MessageCircle,
  MessageSquare,
  Phone,
  Shield,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  deleteNotification,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeNotifications,
} from '../lib/db.ts';
import { formatTimestamp } from '../lib/validation.ts';
import type { NotificationRecord } from '../types.ts';

type NotificationCategory = 'all' | 'interactions' | 'social' | 'messages' | 'rewards';

interface NotificationsViewProps {
  onOpenAuth: () => void;
  onReadCountChange?: (count: number) => void;
  onViewCreator?: (uid: string) => void;
  onOpenPost?: (postId: string) => void;
  onOpenRewards?: () => void;
  onOpenReferrals?: () => void;
  onOpenMessages?: (targetUid?: string) => void;
}

const CATEGORIES: Array<{ id: NotificationCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'interactions', label: 'Interactions' },
  { id: 'social', label: 'Social' },
  { id: 'messages', label: 'Messages' },
  { id: 'rewards', label: 'Rewards' },
];

function matchesCategory(n: NotificationRecord, cat: NotificationCategory): boolean {
  if (cat === 'all') return true;
  if (cat === 'interactions') {
    return n.type === 'like' || n.type === 'reaction' || n.type === 'comment' || n.type === 'reply';
  }
  if (cat === 'social') {
    return n.type === 'follow' || n.type === 'story' || n.type === 'moderation';
  }
  if (cat === 'messages') return n.type === 'message' || n.type === 'call';
  if (cat === 'rewards') {
    return (
      n.type === 'reward' ||
      n.type === 'referral' ||
      n.type === 'tip' ||
      n.type === 'tier_upgrade' ||
      n.type === 'achievement' ||
      n.type === 'badge'
    );
  }
  return true;
}

export function NotificationsView({
  onOpenAuth,
  onReadCountChange,
  onViewCreator,
  onOpenPost,
  onOpenRewards,
  onOpenReferrals,
  onOpenMessages,
}: NotificationsViewProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<NotificationCategory>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!profile?.uid) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const unsub = subscribeNotifications(
      profile.uid,
      (list) => {
        // Deduplicate by id just in case of local merge races
        const seen = new Set<string>();
        const unique = list.filter((item) => {
          if (!item.id || seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        });
        setItems(unique);
        onReadCountChange?.(unique.filter((i) => !i.isRead).length);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, [profile?.uid, onReadCountChange]);

  const filteredItems = useMemo(
    () => items.filter((n) => matchesCategory(n, category)),
    [items, category]
  );

  const unreadIds = useMemo(() => items.filter((n) => !n.isRead).map((n) => n.id), [items]);

  const handleOpenNotification = async (n: NotificationRecord) => {
    if (!n.isRead) {
      await markNotificationRead(n.id).catch(() => undefined);
    }

    if (
      (n.type === 'like' ||
        n.type === 'reaction' ||
        n.type === 'comment' ||
        n.type === 'reply' ||
        n.type === 'tip') &&
      n.targetId &&
      onOpenPost
    ) {
      onOpenPost(n.targetId);
    } else if (n.type === 'follow' && n.actorUid && onViewCreator) {
      onViewCreator(n.actorUid);
    } else if (n.type === 'referral' && (onOpenReferrals || onOpenRewards)) {
      if (onOpenReferrals) onOpenReferrals();
      else onOpenRewards?.();
    } else if (n.type === 'badge' && profile?.uid && onViewCreator) {
      onViewCreator(profile.uid);
    } else if (
      (n.type === 'reward' || n.type === 'tier_upgrade' || n.type === 'achievement') &&
      onOpenRewards
    ) {
      onOpenRewards();
    } else if ((n.type === 'message' || n.type === 'call') && onOpenMessages) {
      onOpenMessages(n.targetId || n.actorUid);
    } else if (n.actorUid && onViewCreator) {
      onViewCreator(n.actorUid);
    }
  };

  const handleDelete = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await deleteNotification(id);
      setItems((prev) => {
        const next = prev.filter((item) => item.id !== id);
        onReadCountChange?.(next.filter((i) => !i.isRead).length);
        return next;
      });
      showToast('Notification removed', 'success');
    } catch {
      showToast('Could not remove notification', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadIds.length === 0) return;
    await markAllNotificationsRead(unreadIds);
    setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
    onReadCountChange?.(0);
    showToast('All notifications marked as read', 'success');
  };

  if (!profile) {
    return (
      <div className="animate-view-in mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D4AF37]/40 bg-[#FFFBEB] text-[#B45309]">
          <Bell className="h-7 w-7" strokeWidth={1.85} />
        </div>
        <h1 className="vr-page-title mt-4">Activity</h1>
        <p className="mt-2 text-sm text-[#64748B]">
          Sign in to receive alerts when creators react, comment, follow, message, or reward your content.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="vr-btn-primary vr-focus mt-6 min-h-[44px] px-6 text-sm font-semibold"
        >
          Sign in
        </button>
      </div>
    );
  }

  const getIcon = (type: NotificationRecord['type']) => {
    switch (type) {
      case 'like':
      case 'reaction':
        return <Heart className="h-4 w-4 text-[#DC2626]" strokeWidth={1.9} />;
      case 'comment':
      case 'reply':
        return <MessageCircle className="h-4 w-4 text-[#2563EB]" strokeWidth={1.9} />;
      case 'message':
        return <MessageSquare className="h-4 w-4 text-[#2563EB]" strokeWidth={1.9} />;
      case 'call':
        return <Phone className="h-4 w-4 text-[#16A34A]" strokeWidth={1.9} />;
      case 'follow':
        return <UserPlus className="h-4 w-4 text-[#059669]" strokeWidth={1.9} />;
      case 'story':
        return <Sparkles className="h-4 w-4 text-[#D4AF37]" strokeWidth={1.9} />;
      case 'tier_upgrade':
        return <Crown className="h-4 w-4 text-[#D97706]" strokeWidth={1.9} />;
      case 'achievement':
        return <Trophy className="h-4 w-4 text-[#059669]" strokeWidth={1.9} />;
      case 'badge':
        return <Award className="h-4 w-4 text-[#2563EB]" strokeWidth={1.9} />;
      case 'tip':
      case 'reward':
      case 'referral':
        return <Coins className="h-4 w-4 text-[#D97706]" strokeWidth={1.9} />;
      default:
        return <Shield className="h-4 w-4 text-[#064E3B]" strokeWidth={1.9} />;
    }
  };

  return (
    <div className="animate-view-in mx-auto max-w-3xl px-3.5 py-5 sm:px-5 sm:py-6 lg:px-8 lg:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4 sm:pb-5">
        <div>
          <h1 className="vr-page-title sm:text-3xl">Activity</h1>
          {unreadIds.length > 0 && (
            <p className="vr-meta mt-0.5 tabular-nums">
              {unreadIds.length} unread update{unreadIds.length === 1 ? '' : 's'}
            </p>
          )}
        </div>
        {unreadIds.length > 0 && (
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            className="vr-focus inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#2563EB]/25 bg-[#EFF6FF] px-3.5 text-xs font-semibold text-[#2563EB] transition-all duration-150 hover:bg-[#DBEAFE] active:scale-95 sm:px-4"
          >
            <CheckCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            Mark all as read
          </button>
        )}
      </div>

      {/* Category filter strip */}
      <div className="no-scrollbar mt-4 flex items-center gap-2 overflow-x-auto pb-1">
        {CATEGORIES.map((cat) => {
          const active = category === cat.id;
          const unreadInCat = items.filter((n) => !n.isRead && matchesCategory(n, cat.id)).length;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`vr-focus inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'border-[#064E3B] bg-[#064E3B] text-white shadow-sm'
                  : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F1F5F9]'
              }`}
            >
              <span>{cat.label}</span>
              {unreadInCat > 0 && (
                <span
                  className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[10px] tabular-nums ${
                    active ? 'bg-[#D4AF37] text-[#0F172A]' : 'bg-[#EFF6FF] text-[#2563EB]'
                  }`}
                >
                  {unreadInCat}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="mt-5 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="vr-skeleton h-16 rounded-2xl" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="vr-card mt-5 flex flex-col items-center px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E2E8F0] bg-[#F1F5F9] text-[#064E3B]">
            <Bell className="h-5 w-5" strokeWidth={1.85} />
          </span>
          <p className="vr-card-title mt-3.5">
            {category === 'all' ? 'No notifications yet' : `No ${category} alerts`}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {category === 'all'
              ? 'Likes, comments, new followers, and coin rewards will appear here in real time.'
              : 'Try switching back to All to see your other updates.'}
          </p>
        </div>
      ) : (
        <div className="vr-card mt-5 divide-y divide-[#E2E8F0] overflow-hidden">
          {filteredItems.map((n) => (
            <div
              key={n.id}
              onClick={() => void handleOpenNotification(n)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  void handleOpenNotification(n);
                }
              }}
              className={`vr-focus vr-card-enter group flex w-full cursor-pointer items-start gap-3 px-3.5 py-3.5 text-left transition-all duration-150 hover:bg-[#F1F5F9] sm:gap-3.5 sm:px-5 sm:py-4 ${
                n.isRead ? 'bg-white' : 'bg-[#FFFBEB]/65 hover:bg-[#FEF3C7]/45'
              }`}
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC]">
                {getIcon(n.type)}
              </span>
              <div className="min-w-0 flex-1">
                <p className={`break-words text-sm ${n.isRead ? 'font-normal text-[#334155]' : 'font-semibold text-[#0F172A]'}`}>
                  {n.message}
                </p>
                <p className="mt-0.5 text-xs text-[#64748B]">
                  {formatTimestamp(n.createdAt)} {!n.isRead && '· Unread'}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2 pt-0.5">
                {!n.isRead && (
                  <span
                    aria-label="Unread"
                    className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#D4AF37] ring-2 ring-[#D4AF37]/25"
                  />
                )}
                <button
                  type="button"
                  disabled={deletingId === n.id}
                  onClick={(e) => void handleDelete(e, n.id)}
                  aria-label="Delete notification"
                  title="Delete notification"
                  className="vr-focus flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626] disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
