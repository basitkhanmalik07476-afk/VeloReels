import { useEffect, useState } from 'react';
import { Bell, CheckCheck, Heart, MessageCircle, UserPlus, Coins, Shield } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { listNotifications, markAllNotificationsRead, markNotificationRead } from '../lib/db.ts';
import { formatTimestamp } from '../lib/validation.ts';
import type { NotificationRecord } from '../types.ts';

interface NotificationsViewProps {
  onOpenAuth: () => void;
  onReadCountChange?: (count: number) => void;
}

export function NotificationsView({ onOpenAuth, onReadCountChange }: NotificationsViewProps) {
  const { profile } = useAuth();
  const [items, setItems] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!profile) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const list = await listNotifications(profile.uid);
        if (active) {
          setItems(list);
          onReadCountChange?.(list.filter((i) => !i.isRead).length);
        }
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
  }, [profile, onReadCountChange]);

  const handleMarkRead = async (n: NotificationRecord) => {
    if (n.isRead) return;
    await markNotificationRead(n.id);
    setItems((prev) => {
      const next = prev.map((item) => (item.id === n.id ? { ...item, isRead: true } : item));
      onReadCountChange?.(next.filter((i) => !i.isRead).length);
      return next;
    });
  };

  const unreadIds = items.filter((n) => !n.isRead).map((n) => n.id);
  const handleMarkAllRead = async () => {
    if (unreadIds.length === 0) return;
    await markAllNotificationsRead(unreadIds);
    setItems((prev) => prev.map((item) => ({ ...item, isRead: true })));
    onReadCountChange?.(0);
  };

  if (!profile) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#D6B76A]/40 bg-[#F5F0E4] text-[#9A782C]">
          <Bell className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-2xl font-bold text-[#123C32]">Activity</h1>
        <p className="mt-2 text-sm text-[#68756E]">
          Sign in to receive alerts when creators like, comment, follow, or reward your content.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-xl bg-[#123C32] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Sign in
        </button>
      </div>
    );
  }

  const getIcon = (type: NotificationRecord['type']) => {
    switch (type) {
      case 'like':
        return <Heart className="h-4 w-4 text-[#1769E8]" />;
      case 'comment':
        return <MessageCircle className="h-4 w-4 text-[#1769E8]" />;
      case 'follow':
        return <UserPlus className="h-4 w-4 text-[#26845F]" />;
      case 'reward':
      case 'referral':
        return <Coins className="h-4 w-4 text-[#9A782C]" />;
      default:
        return <Shield className="h-4 w-4 text-[#123C32]" />;
    }
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 lg:px-8 lg:py-8">
      <div className="flex items-center justify-between gap-4 border-b border-[#DCE5DF] pb-5">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[#123C32] sm:text-3xl">Activity</h1>
        {unreadIds.length > 0 && (
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#1769E8]/30 bg-[#EAF1FF] px-4 text-xs font-semibold text-[#1769E8] transition-colors hover:bg-[#DDE9FF]"
          >
            <CheckCheck className="h-3.5 w-3.5" />
            Mark all as read
          </button>
        )}
      </div>

      {loading ? (
        <div className="mt-6 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl bg-[#EEF2EF]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-[#DCE5DF] bg-white px-6 py-12 text-center text-sm text-[#68756E] shadow-[var(--vr-shadow)]">
          No notifications yet.
        </div>
      ) : (
        <div className="mt-6 divide-y divide-[#DCE5DF] overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-[var(--vr-shadow)]">
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => void handleMarkRead(n)}
              className={`flex w-full items-start gap-3.5 px-5 py-4 text-left transition-colors hover:bg-[#F5F7F5] ${
 n.isRead ? 'opacity-65' : 'bg-[#FAF9F5]/70'
 }`}
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCE5DF] bg-[#EAF2ED]">
                {getIcon(n.type)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[#17251F]">{n.message}</p>
                <p className="mt-0.5 text-xs text-[#68756E]">
                  {formatTimestamp(n.createdAt)} {!n.isRead && '· Unread'}
                </p>
              </div>
              {!n.isRead && (
                <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-[#D6B76A] ring-2 ring-[#D6B76A]/25" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
