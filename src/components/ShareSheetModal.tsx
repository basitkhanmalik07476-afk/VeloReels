import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  Lock,
  Mail,
  Share2,
  Users,
  X,
} from 'lucide-react';
import { ModalPortal } from './ModalPortal.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import type { Post, PublicProfile } from '../types.ts';

export interface CustomSharePayload {
  heading: string;
  subtitle: string;
  title: string;
  text: string;
  url: string;
  trackSourceParam?: boolean;
}

interface ShareSheetModalProps {
  open: boolean;
  onClose: () => void;
  post?: Post | null;
  profile?: PublicProfile | null;
  customShare?: CustomSharePayload | null;
  onShared?: (postId: string) => void;
}

export function buildPostShareUrl(post: Post): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (post.mediaType === 'reel') {
    return `${origin}/reels?reel=${encodeURIComponent(post.id)}`;
  }
  return `${origin}/?post=${encodeURIComponent(post.id)}`;
}

export function buildProfileShareUrl(profile: PublicProfile): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/profile?creator=${encodeURIComponent(profile.username)}`;
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to textarea fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

// -----------------------------------------------------------------------------
// Official Inline Brand SVG Icons (authentic colors & geometries)
// -----------------------------------------------------------------------------
function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-white" aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.79 14.01c-.24.68-1.41 1.3-1.94 1.38-.5.07-1.12.1-1.81-.11-.42-.13-.95-.31-1.64-.61-2.88-1.24-4.76-4.14-4.9-4.33-.14-.19-1.17-1.56-1.17-2.97 0-1.42.74-2.11 1-2.4.27-.29.58-.36.77-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2.01.89 2.15.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.42.29.14.45.12.62-.07.17-.19.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.68.79 1.97.94.29.14.48.22.55.34.07.12.07.69-.17 1.37z" />
    </svg>
  );
}

function FacebookIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-white" aria-hidden="true">
      <path d="M13.5 22v-8.8h2.96l.44-3.44H13.5V7.56c0-1 .28-1.68 1.71-1.68h1.83V2.8A24.5 24.5 0 0 0 14.38 2.66c-2.64 0-4.45 1.61-4.45 4.57v2.53H6.94v3.44h2.99V22h3.57z" />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-white" strokeWidth="1.9" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.3" cy="6.7" r="1" className="fill-white stroke-none" />
    </svg>
  );
}

function TikTokIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path
        d="M14.3 4v10.2a2.9 2.9 0 1 1-2-2.76V8.38a6 6 0 1 0 5 5.92V9.14a6.4 6.4 0 0 0 3.7 1.18V7.28a3.6 3.6 0 0 1-3.5-3.28H14.3z"
        transform="translate(-0.7, 0.5)"
        fill="#25F4EE"
      />
      <path
        d="M14.3 4v10.2a2.9 2.9 0 1 1-2-2.76V8.38a6 6 0 1 0 5 5.92V9.14a6.4 6.4 0 0 0 3.7 1.18V7.28a3.6 3.6 0 0 1-3.5-3.28H14.3z"
        transform="translate(0.7, -0.4)"
        fill="#FE2C55"
      />
      <path
        d="M14.3 4v10.2a2.9 2.9 0 1 1-2-2.76V8.38a6 6 0 1 0 5 5.92V9.14a6.4 6.4 0 0 0 3.7 1.18V7.28a3.6 3.6 0 0 1-3.5-3.28H14.3z"
        fill="#FFFFFF"
      />
    </svg>
  );
}

function XIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-white" aria-hidden="true">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function TelegramIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-white" aria-hidden="true">
      <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
    </svg>
  );
}

function MessengerIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 fill-white" aria-hidden="true">
      <path d="M12 2C6.48 2 2 6.15 2 11.26c0 2.91 1.45 5.51 3.72 7.21V22l3.4-1.87c.91.25 1.87.39 2.88.39 5.52 0 10-4.15 10-9.26S17.52 2 12 2zm1.07 12.47-2.55-2.72-4.97 2.72 5.47-5.8 2.61 2.72 4.91-2.72-5.47 5.8z" />
    </svg>
  );
}

function LinkedInIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-white" aria-hidden="true">
      <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.16 8.22C14.37 8.22 13.48 9.2 13.02 9.93V8.5H9.65C9.7 9.48 9.65 19.5 9.65 19.5H13.02V13.36C13.02 13.02 13.05 12.69 13.15 12.45C13.42 11.78 14.03 11.09 15.07 11.09C16.41 11.09 17.06 12.11 17.06 13.6V19.5H20.44V13.02Z" />
    </svg>
  );
}

export function ShareSheetModal({
  open,
  onClose,
  post,
  profile,
  customShare,
  onShared,
}: ShareSheetModalProps) {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  if (!open || (!post && !profile && !customShare)) return null;

  const isCustomShare = Boolean(customShare);
  const isProfileShare = !isCustomShare && !post && Boolean(profile);
  const isPrivatePost =
    !isCustomShare &&
    Boolean(post) &&
    (post!.visibility === 'private' || post!.moderationStatus === 'private');
  const isFollowersPost =
    !isCustomShare &&
    Boolean(post) &&
    !isPrivatePost &&
    (post!.visibility === 'followers' || post!.moderationStatus === 'followers');

  const shareUrl = customShare
    ? customShare.url
    : post
    ? buildPostShareUrl(post)
    : buildProfileShareUrl(profile!);

  const withSource = (platform: string) => {
    if (!customShare?.trackSourceParam) return shareUrl;
    const sep = shareUrl.includes('?') ? '&' : '?';
    return `${shareUrl}${sep}src=${encodeURIComponent(platform)}`;
  };

  const shareTitle = customShare
    ? customShare.title
    : post
    ? post.overlayText?.trim() || `${post.authorDisplayName} on VeloReels`
    : `${profile!.displayName} (@${profile!.username}) on VeloReels`;

  const shareText = customShare
    ? customShare.text
    : post
    ? post.caption?.trim()
      ? `${shareTitle} — ${post.caption.slice(0, 110)}`
      : `${shareTitle} (@${post.authorUsername})`
    : profile!.bio?.trim()
    ? `${profile!.displayName} (@${profile!.username}) — ${profile!.bio.slice(0, 100)}`
    : `Check out @${profile!.username} on VeloReels`;

  const markShared = () => {
    if (post) onShared?.(post.id);
  };

  const handleCopyLink = async (label = 'Link copied successfully') => {
    if (isPrivatePost) {
      showToast('Private posts cannot be shared externally', 'error');
      return;
    }
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopied(true);
      showToast(label, 'success');
      markShared();
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      showToast('Could not copy link', 'error', 'Please copy it manually from the box above.');
    }
  };

  const handleNativeShare = async (fallbackMessage = 'Link copied successfully') => {
    if (isPrivatePost) {
      showToast('Private posts cannot be shared externally', 'error');
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        markShared();
        onClose();
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    await handleCopyLink(fallbackMessage);
  };

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${shareText}\n${withSource('whatsapp')}`)}`;
  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(withSource('facebook'))}`;
  const xUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(withSource('x'))}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(withSource('telegram'))}&text=${encodeURIComponent(shareText)}`;
  const linkedInUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(withSource('linkedin'))}`;
  const emailUrl = `mailto:?subject=${encodeURIComponent(shareTitle)}&body=${encodeURIComponent(`${shareText}\n\n${withSource('email')}`)}`;

  const headingLabel = customShare
    ? customShare.heading
    : isProfileShare
    ? 'Share Profile'
    : `Share ${post!.mediaType === 'reel' ? 'Reel' : 'Post'}`;

  const subLabel = customShare
    ? customShare.subtitle
    : isProfileShare
    ? `@${profile!.username}`
    : `By @${post!.authorUsername}`;

  const shareButtons: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    bgClass: string;
    hoverClass: string;
    href?: string;
    onClick?: () => void;
  }> = [
    {
      id: 'whatsapp',
      label: 'WhatsApp',
      icon: <WhatsAppIcon />,
      bgClass: 'bg-[#25D366]',
      hoverClass: 'hover:border-[#25D366]/55 hover:bg-[#25D366]/8',
      href: whatsappUrl,
    },
    {
      id: 'facebook',
      label: 'Facebook',
      icon: <FacebookIcon />,
      bgClass: 'bg-[#1877F2]',
      hoverClass: 'hover:border-[#1877F2]/55 hover:bg-[#1877F2]/8',
      href: facebookUrl,
    },
    {
      id: 'instagram',
      label: 'Instagram',
      icon: <InstagramIcon />,
      bgClass: 'bg-[linear-gradient(135deg,#F58529_0%,#DD2A7B_48%,#8134AF_80%,#515BD4_100%)]',
      hoverClass: 'hover:border-[#DD2A7B]/45 hover:bg-[#DD2A7B]/6',
      onClick: () => void handleNativeShare('Link copied — paste in Instagram to share'),
    },
    {
      id: 'tiktok',
      label: 'TikTok',
      icon: <TikTokIcon />,
      bgClass: 'bg-[#010101]',
      hoverClass: 'hover:border-[#010101]/40 hover:bg-[#0B1411]',
      onClick: () => void handleNativeShare('Link copied — paste in TikTok to share'),
    },
    {
      id: 'x',
      label: 'X',
      icon: <XIcon />,
      bgClass: 'bg-[#000000]',
      hoverClass: 'hover:border-black/40 hover:bg-[#0B1411]',
      href: xUrl,
    },
    {
      id: 'telegram',
      label: 'Telegram',
      icon: <TelegramIcon />,
      bgClass: 'bg-[#26A5E4]',
      hoverClass: 'hover:border-[#26A5E4]/55 hover:bg-[#26A5E4]/8',
      href: telegramUrl,
    },
    {
      id: 'messenger',
      label: 'Messenger',
      icon: <MessengerIcon />,
      bgClass: 'bg-[linear-gradient(135deg,#00B2FF_0%,#006AFF_55%,#A033FF_100%)]',
      hoverClass: 'hover:border-[#006AFF]/45 hover:bg-[#006AFF]/6',
      onClick: () => void handleNativeShare('Link copied — paste in Messenger to share'),
    },
    {
      id: 'linkedin',
      label: 'LinkedIn',
      icon: <LinkedInIcon />,
      bgClass: 'bg-[#0A66C2]',
      hoverClass: 'hover:border-[#0A66C2]/55 hover:bg-[#0A66C2]/8',
      href: linkedInUrl,
    },
    {
      id: 'email',
      label: 'Email',
      icon: <Mail className="h-4.5 w-4.5 text-white" strokeWidth={2} />,
      bgClass: 'bg-[#064E3B]',
      hoverClass: 'hover:border-[#10B981]/35 hover:bg-[#172B23]',
      href: emailUrl,
    },
    {
      id: 'copy',
      label: copied ? 'Copied!' : 'Copy Link',
      icon: copied ? (
        <Check className="h-4.5 w-4.5 text-white" strokeWidth={2.4} />
      ) : (
        <Link2 className="h-4.5 w-4.5 text-white" strokeWidth={2} />
      ),
      bgClass: copied ? 'bg-[#10B981]' : 'bg-[#2563EB]',
      hoverClass: 'hover:border-[#2563EB]/50 hover:bg-[#2563EB]/16',
      onClick: () => void handleCopyLink('Link copied successfully'),
    },
  ];

  const hasNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  return (
    <ModalPortal
      open={open}
      onClose={onClose}
      ariaLabel={headingLabel}
      align="bottom-sheet"
      zIndexClass="z-[110]"
    >
      <div
        className="animate-sheet-up vr-shadow-modal w-full max-w-md rounded-t-2xl border border-[#244438] bg-[#12221B]/90 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-[#244438] sm:hidden" />

        <div className="flex items-center justify-between border-b border-[#244438] px-5 py-4">
          <div>
            <h3 className="font-display text-base font-bold text-[#F8FAFC]">
              {headingLabel}
            </h3>
            <p className="mt-0.5 text-xs text-[#94A3B8]">{subLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share sheet"
            className="vr-focus flex h-8 w-8 items-center justify-center rounded-full bg-[#0B1411] text-[#CBD5E1] transition-colors hover:bg-[#172B23]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 pb-7 sm:pb-5">
          {isPrivatePost ? (
            <div className="rounded-2xl border border-[#D4AF37]/55 bg-[#172B23]/85 p-4 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#D4AF37]/14 text-[#F3D986]">
                <Lock className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">
                This post is private
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                Private posts cannot be shared externally to protect your privacy. Change visibility to Public or Followers first if you want to share it.
              </p>
            </div>
          ) : (
            <>
              {isFollowersPost && (
                <div className="flex items-center gap-2 rounded-xl border border-[#2563EB]/20 bg-[#2563EB]/16 px-3 py-2 text-[11px] font-medium text-[#60A5FA]">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <span>Only signed-in followers can view this post when opening the link.</span>
                </div>
              )}

              {/* Copyable permanent link box */}
              <div className="flex items-center gap-2 rounded-2xl border border-[#244438] bg-[#0B1411] px-3 py-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label="Share URL"
                  onFocus={(e) => e.currentTarget.select()}
                  className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-[#F0FDF4] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyLink('Link copied successfully')}
                  className="vr-focus inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-[#064E3B] px-3.5 text-xs font-semibold text-white transition-all hover:bg-[#064E3B] active:scale-95"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>

              {/* Official Social Platforms Grid */}
              <div className="grid grid-cols-5 gap-2">
                {shareButtons.map((btn) => {
                  const inner = (
                    <>
                      <span
                        className={`flex h-11 w-11 items-center justify-center rounded-full shadow-sm transition-transform duration-150 group-hover:scale-105 group-active:scale-95 ${btn.bgClass}`}
                      >
                        {btn.icon}
                      </span>
                      <span className="line-clamp-1 text-[10px] font-semibold text-[#F0FDF4]">
                        {btn.label}
                      </span>
                    </>
                  );

                  const commonClass = `vr-focus group flex flex-col items-center gap-1.5 rounded-2xl border border-transparent bg-[#0B1411]/65 px-1.5 py-2.5 text-center transition-all duration-150 ${btn.hoverClass}`;

                  if (btn.href) {
                    return (
                      <a
                        key={btn.id}
                        href={btn.href}
                        target={btn.id === 'email' ? undefined : '_blank'}
                        rel={btn.id === 'email' ? undefined : 'noopener noreferrer'}
                        onClick={markShared}
                        aria-label={`Share on ${btn.label}`}
                        className={commonClass}
                      >
                        {inner}
                      </a>
                    );
                  }

                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={btn.onClick}
                      aria-label={btn.label}
                      className={commonClass}
                    >
                      {inner}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                {hasNativeShare && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="vr-focus inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full border border-[#D4AF37]/65 bg-[#172B23]/85 px-4 text-xs font-semibold text-[#F3D986] transition-colors hover:bg-[#D4AF37]/14"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    More share options
                  </button>
                )}
                <a
                  href={shareUrl}
                  onClick={onClose}
                  className="vr-focus inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-full border border-[#244438] bg-[#0B1411] px-4 text-xs font-semibold text-[#F8FAFC] transition-colors hover:bg-[#172B23]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open direct link
                </a>
              </div>
            </>
          )}
        </div>
      </div>
    </ModalPortal>
  );
}
