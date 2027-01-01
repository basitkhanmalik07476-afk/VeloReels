import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BadgeCheck,
  Ban,
  Bell,
  BellOff,
  ExternalLink,
  FileText,
  Flag,
  Image as ImageIcon,
  Link2,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Pin,
  PinOff,
  Trash2,
  User,
  Users,
  Video,
  X,
} from 'lucide-react';
import { Avatar } from '../Avatar.tsx';
import { TierBadge } from '../TierBadge.tsx';
import { formatCallDuration } from '../../lib/callingDb.ts';
import {
  buildDownloadUrl,
  extractLinksFromText,
  formatFileSize,
  formatLastActive,
  getMutualFollowers,
  isSafeHttpOrMediaUrl,
} from '../../lib/messagingDb.ts';
import { formatTimestamp } from '../../lib/validation.ts';
import type {
  CallRecord,
  DirectMessage,
  PublicProfile,
  UserChatSettings,
  UserPresence,
} from '../../types.ts';

interface MessengerInfoSidebarProps {
  myUid: string;
  partner: PublicProfile;
  presence?: UserPresence | null;
  messages: DirectMessage[];
  callHistory?: CallRecord[];
  settings?: UserChatSettings;
  isBlocked: boolean;
  onClose: () => void;
  onViewProfile: (uid: string) => void;
  onTogglePin: () => void;
  onToggleArchive: () => void;
  onToggleMute: () => void;
  onClearHistory: () => void;
  onDeleteConversation: () => void;
  onToggleBlock: () => void;
  onReport: () => void;
  onJumpToMessage?: (msgId: string) => void;
}

type SharedTab = 'media' | 'files' | 'links' | 'calls';

export function MessengerInfoSidebar({
  myUid,
  partner,
  presence,
  messages,
  callHistory = [],
  settings,
  isBlocked,
  onClose,
  onViewProfile,
  onTogglePin,
  onToggleArchive,
  onToggleMute,
  onClearHistory,
  onDeleteConversation,
  onToggleBlock,
  onReport,
  onJumpToMessage,
}: MessengerInfoSidebarProps) {
  const [tab, setTab] = useState<SharedTab>('media');
  const [mutuals, setMutuals] = useState<PublicProfile[]>([]);

  useEffect(() => {
    let active = true;
    setMutuals([]);
    if (isBlocked) return;
    void getMutualFollowers(myUid, partner.uid, 4).then((list) => {
      if (active) setMutuals(list);
    });
    return () => {
      active = false;
    };
  }, [myUid, partner.uid, isBlocked]);

  const shared = useMemo(() => {
    const media: Array<{ msgId: string; url: string; type: 'image' | 'video'; name?: string }> = [];
    const files: Array<{ msgId: string; url: string; name: string; size?: number }> = [];
    const links: Array<{ msgId: string; url: string }> = [];
    const seenUrls = new Set<string>();

    for (const m of messages) {
      if (m.deletedForAll || (m.deletedForUids || []).includes(myUid)) continue;
      if (m.attachmentUrl && isSafeHttpOrMediaUrl(m.attachmentUrl)) {
        if (m.attachmentType === 'image' || m.attachmentType === 'video') {
          media.push({
            msgId: m.id,
            url: m.attachmentUrl,
            type: m.attachmentType,
            name: m.attachmentName,
          });
        } else if (m.attachmentType === 'file') {
          files.push({
            msgId: m.id,
            url: m.attachmentUrl,
            name: m.attachmentName || 'Shared file',
            size: m.attachmentSize,
          });
        }
      }
      for (const link of extractLinksFromText(m.body)) {
        if (!seenUrls.has(link)) {
          seenUrls.add(link);
          links.push({ msgId: m.id, url: link });
        }
      }
    }
    return {
      media: media.reverse(),
      files: files.reverse(),
      links: links.reverse(),
    };
  }, [messages, myUid]);

  const activeStatus = !isBlocked ? formatLastActive(presence) : '';
  const isOnline = Boolean(!isBlocked && presence?.showOnlineStatus && presence?.online);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-[#0F172A]">
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3.5">
        <h2 className="font-display text-sm font-bold text-[#0F172A]">Chat Details</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat details"
          className="flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {/* Profile Header */}
        <div className="flex flex-col items-center border-b border-white/10 px-4 py-5 text-center">
          <div className="relative">
            <Avatar src={partner.avatarUrl} name={partner.displayName} size="lg" />
            {isOnline && (
              <span
                className="absolute bottom-0.5 right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-[#10B981]"
                aria-label="Active now"
              />
            )}
          </div>
          <div className="mt-3 flex max-w-full items-center justify-center gap-1.5">
            <h3 className="truncate font-display text-base font-bold text-[#0F172A]">
              {partner.displayName}
            </h3>
            {partner.isVerified && (
              <BadgeCheck className="h-4 w-4 shrink-0 text-[#2563EB]" aria-label="Verified" />
            )}
          </div>
          <p className="truncate text-xs text-[#64748B]">@{partner.username}</p>
          {activeStatus && (
            <p className="mt-1 text-[11px] font-medium text-[#10B981]">{activeStatus}</p>
          )}
          {partner.activeTier && (
            <div className="mt-2">
              <TierBadge tier={partner.activeTier} size="sm" interactive={false} />
            </div>
          )}
          {partner.bio && (
            <p className="mt-2.5 line-clamp-3 text-xs leading-relaxed text-[#64748B] [overflow-wrap:anywhere]">
              {partner.bio}
            </p>
          )}

          <div className="mt-3.5 grid w-full grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#F8FAFC] p-2 text-center">
            <div>
              <p className="font-mono text-xs font-bold text-[#0F172A]">
                {partner.postsCount || 0}
              </p>
              <p className="text-[10px] text-[#64748B]">Posts</p>
            </div>
            <div>
              <p className="font-mono text-xs font-bold text-[#0F172A]">
                {partner.followersCount || 0}
              </p>
              <p className="text-[10px] text-[#64748B]">Followers</p>
            </div>
            <div>
              <p className="font-mono text-xs font-bold text-[#0F172A]">
                {partner.followingCount || 0}
              </p>
              <p className="text-[10px] text-[#64748B]">Following</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onViewProfile(partner.uid)}
            className="mt-3.5 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#064E3B] px-4 py-2.5 text-xs font-semibold text-white ring-1 ring-[#10B981]/30 transition-colors hover:bg-[#10B981] hover:text-[#022C22]"
          >
            <User className="h-3.5 w-3.5" />
            View Profile
          </button>

          {mutuals.length > 0 && (
            <div className="mt-3 flex w-full items-center gap-2 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-left">
              <Users className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
              <p className="truncate text-[11px] text-[#64748B]">
                Mutual: {mutuals.map((m) => `@${m.username}`).join(', ')}
              </p>
            </div>
          )}
        </div>

        {/* Conversation Settings */}
        <div className="border-b border-white/10 p-3">
          <p className="mb-2 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
            Conversation Controls
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onToggleMute}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#F8FAFC] px-2.5 py-2 text-[11px] font-medium text-[#0F172A] hover:border-[#10B981]/40"
            >
              {settings?.muted ? (
                <Bell className="h-3.5 w-3.5 text-[#D4AF37]" />
              ) : (
                <BellOff className="h-3.5 w-3.5 text-[#64748B]" />
              )}
              {settings?.muted ? 'Unmute' : 'Mute'}
            </button>
            <button
              type="button"
              onClick={onTogglePin}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#F8FAFC] px-2.5 py-2 text-[11px] font-medium text-[#0F172A] hover:border-[#D4AF37]/40"
            >
              {settings?.pinned ? (
                <PinOff className="h-3.5 w-3.5 text-[#D4AF37]" />
              ) : (
                <Pin className="h-3.5 w-3.5 text-[#64748B]" />
              )}
              {settings?.pinned ? 'Unpin' : 'Pin chat'}
            </button>
            <button
              type="button"
              onClick={onToggleArchive}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#F8FAFC] px-2.5 py-2 text-[11px] font-medium text-[#0F172A] hover:border-[#10B981]/40"
            >
              <Archive className="h-3.5 w-3.5 text-[#64748B]" />
              {settings?.archived ? 'Unarchive' : 'Archive'}
            </button>
            <button
              type="button"
              onClick={onClearHistory}
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#F8FAFC] px-2.5 py-2 text-[11px] font-medium text-[#0F172A] hover:border-amber-400/40"
            >
              <Trash2 className="h-3.5 w-3.5 text-[#64748B]" />
              Clear chat
            </button>
          </div>
        </div>

        {/* Shared Media / Files / Links / Calls */}
        <div className="border-b border-white/10 p-3">
          <div className="mb-2.5 flex rounded-xl bg-[#F8FAFC] p-1">
            {(
              [
                ['media', 'Media', shared.media.length],
                ['files', 'Files', shared.files.length],
                ['links', 'Links', shared.links.length],
                ['calls', 'Calls', callHistory.length],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`flex-1 rounded-lg px-1.5 py-1.5 text-[10px] font-semibold transition-colors ${
                  tab === key
                    ? 'bg-[#064E3B] text-white'
                    : 'text-[#64748B] hover:text-white'
                }`}
              >
                {label}
                {count > 0 ? ` (${count})` : ''}
              </button>
            ))}
          </div>

          {tab === 'media' && (
            shared.media.length === 0 ? (
              <div className="py-6 text-center text-[11px] text-[#64748B]">
                <ImageIcon className="mx-auto mb-1.5 h-5 w-5 opacity-50" />
                No shared photos or videos yet
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {shared.media.slice(0, 18).map((item) => (
                  <button
                    key={`${item.msgId}-${item.url}`}
                    type="button"
                    onClick={() => onJumpToMessage?.(item.msgId)}
                    className="relative aspect-square overflow-hidden rounded-lg border border-white/10 bg-[#F8FAFC]"
                    title={item.name || 'Open in chat'}
                  >
                    {item.type === 'video' ? (
                      <video src={item.url} className="h-full w-full object-cover" muted />
                    ) : (
                      <img src={item.url} alt={item.name || 'Shared media'} className="h-full w-full object-cover" />
                    )}
                  </button>
                ))}
              </div>
            )
          )}

          {tab === 'files' && (
            shared.files.length === 0 ? (
              <div className="py-6 text-center text-[11px] text-[#64748B]">
                <FileText className="mx-auto mb-1.5 h-5 w-5 opacity-50" />
                No shared documents yet
              </div>
            ) : (
              <ul className="space-y-1.5">
                {shared.files.map((f) => (
                  <li key={`${f.msgId}-${f.url}`}>
                    <a
                      href={buildDownloadUrl(f.url)}
                      download={f.name}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] hover:border-[#10B981]/50"
                    >
                      <FileText className="h-4 w-4 shrink-0 text-[#2563EB]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{f.name}</p>
                        {f.size ? (
                          <p className="font-mono text-[10px] text-[#64748B]">
                            {formatFileSize(f.size)}
                          </p>
                        ) : null}
                      </div>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#64748B]" />
                    </a>
                  </li>
                ))}
              </ul>
            )
          )}

          {tab === 'links' && (
            shared.links.length === 0 ? (
              <div className="py-6 text-center text-[11px] text-[#64748B]">
                <Link2 className="mx-auto mb-1.5 h-5 w-5 opacity-50" />
                No shared links yet
              </div>
            ) : (
              <ul className="space-y-1.5">
                {shared.links.map((l) => (
                  <li key={`${l.msgId}-${l.url}`}>
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#2563EB] hover:border-[#2563EB]/60"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{l.url}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-[#64748B]" />
                    </a>
                  </li>
                ))}
              </ul>
            )
          )}

          {tab === 'calls' && (
            callHistory.length === 0 ? (
              <div className="py-6 text-center text-[11px] text-[#64748B]">
                <Phone className="mx-auto mb-1.5 h-5 w-5 opacity-50" />
                No calls in this chat yet
              </div>
            ) : (
              <ul className="space-y-1.5">
                {callHistory.map((call) => {
                  const outgoing = call.callerUid === myUid;
                  const missed = call.status === 'missed' || call.status === 'declined' || call.status === 'unavailable';
                  return (
                    <li
                      key={call.id}
                      className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#F8FAFC] px-3 py-2"
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                          missed
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'bg-[#064E3B] text-[#10B981]'
                        }`}
                      >
                        {missed ? (
                          <PhoneMissed className="h-3.5 w-3.5" />
                        ) : outgoing ? (
                          <PhoneOutgoing className="h-3.5 w-3.5" />
                        ) : (
                          <PhoneIncoming className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1 text-[11px] font-semibold capitalize text-[#0F172A]">
                          {call.callType === 'video' ? (
                            <Video className="h-3 w-3 text-[#D4AF37]" />
                          ) : (
                            <Phone className="h-3 w-3 text-[#10B981]" />
                          )}
                          {missed
                            ? call.status === 'declined'
                              ? 'Declined'
                              : call.status === 'unavailable'
                              ? 'Unavailable'
                              : 'Missed call'
                            : outgoing
                            ? 'Outgoing call'
                            : 'Incoming call'}
                        </p>
                        <p className="text-[10px] text-[#64748B]">
                          {formatTimestamp(call.createdAt)}
                          {call.durationSec ? ` · ${formatCallDuration(call.durationSec)}` : ''}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )
          )}
        </div>

        {/* Privacy & Safety */}
        <div className="space-y-1.5 p-3">
          <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
            Privacy & Safety
          </p>
          <button
            type="button"
            onClick={onToggleBlock}
            className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10"
          >
            <Ban className="h-3.5 w-3.5" />
            {isBlocked ? 'Unblock user' : 'Block user'}
          </button>
          <button
            type="button"
            onClick={onReport}
            className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-amber-300 hover:border-amber-500/40 hover:bg-amber-500/10"
          >
            <Flag className="h-3.5 w-3.5" />
            Report user
          </button>
          <button
            type="button"
            onClick={onDeleteConversation}
            className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete chat from inbox
          </button>
        </div>
      </div>
    </div>
  );
}
