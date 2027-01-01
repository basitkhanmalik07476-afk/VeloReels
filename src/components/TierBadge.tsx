import { useState } from 'react';
import {
  Award,
  BadgeCheck,
  Crown,
  Flame,
  Gem,
  HeartHandshake,
  Shield,
  Sparkles,
  Star,
  Trophy,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_TIERS,
  getSpecialBadgeDef,
  getTierById,
  type MembershipTierId,
  type SpecialBadgeId,
  type TierDefinition,
} from '../lib/tiers.ts';

interface TierBadgeProps {
  tier?: MembershipTierId | string | null;
  tierConfigs?: TierDefinition[];
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showLabel?: boolean;
  interactive?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<TierBadgeProps['size']>, string> = {
  xs: 'h-3.5 w-3.5',
  sm: 'h-4 w-4',
  md: 'h-5 w-5',
  lg: 'h-8 w-8',
  xl: 'h-16 w-16',
};

/**
 * Bespoke high-craft inline SVG artwork for all 7 VeloReels VIP membership tiers.
 * Zero emoji or plain colored circles.
 */
export function TierBadgeArtwork({
  tier,
  className = 'h-5 w-5',
}: {
  tier: MembershipTierId;
  className?: string;
}) {
  switch (tier) {
    case 'bronze':
      // Bronze Shield Emblem
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vr-bronze-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#E6B38B" />
              <stop offset="50%" stopColor="#B87344" />
              <stop offset="100%" stopColor="#7C4724" />
            </linearGradient>
          </defs>
          <path
            d="M16 2.5L5 6.8v8.4c0 6.8 4.7 12.1 11 14.3 6.3-2.2 11-7.5 11-14.3V6.8L16 2.5z"
            fill="url(#vr-bronze-g)"
            stroke="#6E3B1B"
            strokeWidth="1.2"
          />
          <path
            d="M16 6.2l-7.5 2.9v5.9c0 4.7 3.1 8.6 7.5 10.3 4.4-1.7 7.5-5.6 7.5-10.3V9.1L16 6.2z"
            fill="none"
            stroke="#F4D3B6"
            strokeWidth="1"
            strokeOpacity="0.85"
          />
          <path
            d="M16 10.5l1.6 3.5 3.8.5-2.8 2.7.7 3.8-3.3-1.8-3.3 1.8.7-3.8-2.8-2.7 3.8-.5L16 10.5z"
            fill="#FFF0E0"
          />
        </svg>
      );

    case 'silver':
      // Silver Shield Emblem
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vr-silver-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F4F7FA" />
              <stop offset="48%" stopColor="#B8C6D4" />
              <stop offset="100%" stopColor="#5C6F82" />
            </linearGradient>
          </defs>
          <path
            d="M16 2.5L5 6.8v8.4c0 6.8 4.7 12.1 11 14.3 6.3-2.2 11-7.5 11-14.3V6.8L16 2.5z"
            fill="url(#vr-silver-g)"
            stroke="#465768"
            strokeWidth="1.2"
          />
          <path
            d="M16 5.8l-7.8 3v6.2c0 5 3.3 9 7.8 10.8 4.5-1.8 7.8-5.8 7.8-10.8V8.8L16 5.8z"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.1"
            strokeOpacity="0.9"
          />
          <path
            d="M16 9.5l5 6.2-5 6.3-5-6.3 5-6.2z"
            fill="#FFFFFF"
            stroke="#6F8296"
            strokeWidth="0.9"
          />
          <path d="M16 9.5v12.5l5-6.3-5-6.2z" fill="#DCE5EE" opacity="0.7" />
        </svg>
      );

    case 'gold':
      // Gold Crown Emblem
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vr-gold-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFF5BE" />
              <stop offset="42%" stopColor="#E6C265" />
              <stop offset="85%" stopColor="#D4AF37" />
              <stop offset="100%" stopColor="#8A6620" />
            </linearGradient>
          </defs>
          <circle cx="16" cy="16" r="14" fill="#10B981" stroke="#D4AF37" strokeWidth="1.5" />
          <path
            d="M7.5 21.5L6.2 11.2l5.6 4.4L16 8.8l4.2 6.8 5.6-4.4-1.3 10.3H7.5z"
            fill="url(#vr-gold-g)"
            stroke="#FFF4CC"
            strokeWidth="0.8"
            strokeLinejoin="round"
          />
          <rect x="8" y="21.5" width="16" height="2.6" rx="1.2" fill="url(#vr-gold-g)" />
          <circle cx="16" cy="8.2" r="1.5" fill="#FFF7D1" />
          <circle cx="6.2" cy="10.8" r="1.2" fill="#FFE79E" />
          <circle cx="25.8" cy="10.8" r="1.2" fill="#FFE79E" />
        </svg>
      );

    case 'platinum':
      // Platinum Crystal Star Emblem
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vr-plat-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#E3EDF2" />
              <stop offset="50%" stopColor="#8BA5B5" />
              <stop offset="100%" stopColor="#3B5361" />
            </linearGradient>
            <linearGradient id="vr-plat-star" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#CFE0EA" />
            </linearGradient>
          </defs>
          <polygon
            points="16,2 28,9 28,23 16,30 4,23 4,9"
            fill="url(#vr-plat-bg)"
            stroke="#2E4452"
            strokeWidth="1.2"
          />
          <polygon
            points="16,5.2 25.2,10.5 25.2,21.5 16,26.8 6.8,21.5 6.8,10.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1"
            strokeOpacity="0.8"
          />
          <path
            d="M16 7.5l2.4 5.9 6.1 2.6-6.1 2.6L16 24.5l-2.4-5.9-6.1-2.6 6.1-2.6L16 7.5z"
            fill="url(#vr-plat-star)"
            stroke="#4C6778"
            strokeWidth="0.6"
          />
        </svg>
      );

    case 'diamond':
      // Electric Blue Diamond Emblem
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vr-dia-g" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#B8DCFF" />
              <stop offset="38%" stopColor="#3F8EFF" />
              <stop offset="78%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#0D3C8F" />
            </linearGradient>
          </defs>
          <polygon
            points="9,5 23,5 29,12.5 16,28 3,12.5"
            fill="url(#vr-dia-g)"
            stroke="#0D3C8F"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
          <polygon points="9,5 16,12.5 3,12.5" fill="#D4EAFF" opacity="0.7" />
          <polygon points="23,5 29,12.5 16,12.5" fill="#6AA8FF" opacity="0.75" />
          <polygon points="16,12.5 23,5 9,5" fill="#FFFFFF" opacity="0.55" />
          <polygon points="16,28 3,12.5 10.5,12.5" fill="#2563EB" opacity="0.45" />
          <polygon points="16,28 29,12.5 21.5,12.5" fill="#0D3C8F" opacity="0.5" />
          <line x1="3" y1="12.5" x2="29" y2="12.5" stroke="#FFFFFF" strokeWidth="0.7" strokeOpacity="0.65" />
        </svg>
      );

    case 'elite':
      // Royal Emerald & Gold Crest Emblem
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vr-elite-em" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="55%" stopColor="#064E3B" />
              <stop offset="100%" stopColor="#09211B" />
            </linearGradient>
            <linearGradient id="vr-elite-au" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFF2B3" />
              <stop offset="55%" stopColor="#D4AF37" />
              <stop offset="100%" stopColor="#9A782C" />
            </linearGradient>
          </defs>
          <path
            d="M16 1.8l4 3.2h5.2v5.2l3.3 4-2.2 4.8 1.2 5-4.8 1.8-2.8 4.4H12.1l-2.8-4.4-4.8-1.8 1.2-5L3.5 14.2l3.3-4V5H12l4-3.2z"
            fill="url(#vr-elite-au)"
            stroke="#7A5A1E"
            strokeWidth="0.8"
          />
          <path
            d="M16 4.8l-8 3.1v6.9c0 5.3 3.4 9.5 8 11.4 4.6-1.9 8-6.1 8-11.4V7.9L16 4.8z"
            fill="url(#vr-elite-em)"
            stroke="#F4E2A9"
            strokeWidth="0.9"
          />
          <path
            d="M11 18.2l-1-6 3.5 2.5L16 10.5l2.5 4.2L22 12.2l-1 6H11z"
            fill="url(#vr-elite-au)"
          />
          <rect x="11.2" y="18.8" width="9.6" height="1.8" rx="0.9" fill="#FFF2B3" />
        </svg>
      );

    case 'legend':
      // Legendary Golden Emblem with Radiance & Wings
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <defs>
            <linearGradient id="vr-leg-au" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFBE0" />
              <stop offset="30%" stopColor="#F5D374" />
              <stop offset="68%" stopColor="#C99B34" />
              <stop offset="100%" stopColor="#7C5613" />
            </linearGradient>
            <radialGradient id="vr-leg-core" cx="50%" cy="35%" r="65%">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="70%" stopColor="#064E3B" />
              <stop offset="100%" stopColor="#081C17" />
            </radialGradient>
          </defs>
          {/* Radiant sun points */}
          <path
            d="M16 1l2.8 4.4 5-1.6-.2 5.2 4.9 1.9-3.1 4.2 3.1 4.2-4.9 1.9.2 5.2-5-1.6L16 31l-2.8-4.4-5 1.6.2-5.2-4.9-1.9 3.1-4.2-3.1-4.2 4.9-1.9-.2-5.2 5 1.6L16 1z"
            fill="url(#vr-leg-au)"
            stroke="#8A6118"
            strokeWidth="0.7"
          />
          <circle cx="16" cy="16" r="9.4" fill="url(#vr-leg-core)" stroke="#FFF5C2" strokeWidth="1.4" />
          <path
            d="M16 9.3l2.1 4.3 4.7.7-3.4 3.3.8 4.7-4.2-2.2-4.2 2.2.8-4.7-3.4-3.3 4.7-.7L16 9.3z"
            fill="url(#vr-leg-au)"
            stroke="#FFFBE0"
            strokeWidth="0.6"
          />
        </svg>
      );
  }
}

export function TierBadge({
  tier,
  tierConfigs = DEFAULT_TIERS,
  size = 'sm',
  showLabel = false,
  interactive = true,
  className = '',
}: TierBadgeProps) {
  const [open, setOpen] = useState(false);
  const def = getTierById(tier, tierConfigs);
  const isHighTier = def.id === 'gold' || def.id === 'platinum' || def.id === 'diamond' || def.id === 'elite' || def.id === 'legend';
  const glowClass =
    def.id === 'legend'
      ? 'vr-badge-glow-legend'
      : def.id === 'elite'
      ? 'vr-badge-glow-elite'
      : def.id === 'diamond'
      ? 'vr-badge-glow-diamond'
      : isHighTier
      ? 'vr-badge-glow-gold'
      : '';

  const icon = (
    <span className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${glowClass}`}>
      <TierBadgeArtwork tier={def.id} className={SIZE_CLASSES[size]} />
    </span>
  );

  if (!interactive) {
    return (
      <span className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
        {icon}
        {showLabel && (
          <span
            className="text-[11px] font-semibold"
            style={{ color: def.accentHex }}
          >
            {def.shortName}
          </span>
        )}
      </span>
    );
  }

  return (
    <span
      className={`relative inline-flex shrink-0 items-center ${className}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onClick={(e) => {
        e.stopPropagation();
        setOpen((v) => !v);
      }}
    >
      <span
        role="button"
        tabIndex={0}
        aria-label={`${def.name} badge`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            setOpen((v) => !v);
          }
        }}
        className="inline-flex cursor-pointer items-center gap-1 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
      >
        {icon}
        {showLabel && (
          <span
            className="text-[11px] font-semibold"
            style={{ color: def.accentHex }}
          >
            {def.shortName}
          </span>
        )}
      </span>

      {open && (
        <span
          role="tooltip"
          className="animate-view-in vr-shadow-md pointer-events-none absolute bottom-full left-1/2 z-[140] mb-2 w-52 -translate-x-1/2 rounded-xl border border-[#244438] bg-[#12221B]/90 p-3 text-left"
        >
          <span className="flex items-center gap-2">
            <TierBadgeArtwork tier={def.id} className="h-6 w-6 shrink-0" />
            <span className="min-w-0">
              <span className="block truncate text-xs font-bold text-[#F8FAFC]">
                {def.name}
              </span>
              <span
                className="block text-[10px] font-semibold"
                style={{ color: def.accentHex }}
              >
                Active Tier Badge
              </span>
            </span>
          </span>
          <span className="mt-1.5 block text-[11px] leading-snug text-[#CBD5E1]">
            {def.description}
          </span>
        </span>
      )}
    </span>
  );
}

export function SpecialBadgeIcon({
  badgeId,
  className = 'h-4 w-4',
}: {
  badgeId: SpecialBadgeId | string;
  className?: string;
}) {
  switch (badgeId) {
    case 'verified':
      return <BadgeCheck className={className} />;
    case 'founding_member':
      return <Crown className={className} />;
    case 'early_supporter':
      return <HeartHandshake className={className} />;
    case 'top_creator':
      return <Trophy className={className} />;
    case 'famous_creator':
      return <Sparkles className={className} />;
    case 'rising_star':
      return <Zap className={className} />;
    case 'referral_champion':
      return <Award className={className} />;
    case 'community_hero':
      return <Shield className={className} />;
    case 'active_member':
      return <Flame className={className} />;
    case 'content_legend':
      return <Gem className={className} />;
    case 'engagement_star':
    default:
      return <Star className={className} />;
  }
}

export function SpecialBadgeChip({ badgeId }: { badgeId: string }) {
  const def = getSpecialBadgeDef(badgeId);
  if (!def) return null;
  return (
    <span
      title={def.description}
      className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold"
      style={{
        color: def.accentHex,
        backgroundColor: def.bgHex,
        borderColor: def.borderHex,
      }}
    >
      <SpecialBadgeIcon badgeId={def.id} className="h-3 w-3 shrink-0" />
      <span>{def.name}</span>
    </span>
  );
}
