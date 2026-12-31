export type MembershipTierId =
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'diamond'
  | 'elite'
  | 'legend';

export const TIER_ORDER: MembershipTierId[] = [
  'bronze',
  'silver',
  'gold',
  'platinum',
  'diamond',
  'elite',
  'legend',
];

export interface TierDefinition {
  id: MembershipTierId;
  name: string;
  shortName: string;
  description: string;
  minCoinsEarned: number;
  minReferrals: number;
  minPosts: number;
  minLikesReceived: number;
  bonusCoins: number;
  benefits: string[];
  accentHex: string;
  softBgHex: string;
  borderHex: string;
  celebrationTitle: string;
  celebrationMessage: string;
}

export const DEFAULT_TIERS: TierDefinition[] = [
  {
    id: 'bronze',
    name: 'Bronze Member',
    shortName: 'Bronze',
    description: 'Welcome tier for verified VeloReels community members.',
    minCoinsEarned: 0,
    minReferrals: 0,
    minPosts: 0,
    minLikesReceived: 0,
    bonusCoins: 0,
    benefits: [
      'Bronze Shield profile badge',
      'Access to daily login rewards & missions',
      'Unique invite code & referral link',
    ],
    accentHex: '#9C6239',
    softBgHex: '#F7EFE9',
    borderHex: '#D8B398',
    celebrationTitle: 'Bronze Member Unlocked',
    celebrationMessage: 'Your VeloReels journey has officially begun. Keep creating and inviting friends to level up!',
  },
  {
    id: 'silver',
    name: 'Silver Member',
    shortName: 'Silver',
    description: 'Active community participant building steady engagement.',
    minCoinsEarned: 200,
    minReferrals: 0,
    minPosts: 1,
    minLikesReceived: 0,
    bonusCoins: 25,
    benefits: [
      'Silver Shield badge next to your username',
      'Priority placement in creator suggestions',
      '+25 bonus coins on tier upgrade',
    ],
    accentHex: '#5F7185',
    softBgHex: '#EFF3F7',
    borderHex: '#BCC8D4',
    celebrationTitle: 'Congratulations! You Reached Silver',
    celebrationMessage: 'Your dedication is paying off. You have been upgraded to Silver Member!',
  },
  {
    id: 'gold',
    name: 'Gold Member',
    shortName: 'Gold',
    description: 'Established creator earning consistent rewards and community love.',
    minCoinsEarned: 600,
    minReferrals: 1,
    minPosts: 2,
    minLikesReceived: 10,
    bonusCoins: 50,
    benefits: [
      'Animated Gold Crown badge across VeloReels',
      'Featured visibility on Rewards Leaderboards',
      '+50 bonus coins on tier upgrade',
    ],
    accentHex: '#B89446',
    softBgHex: '#FAF3DC',
    borderHex: '#D6B76A',
    celebrationTitle: 'Congratulations! You Reached Gold',
    celebrationMessage: 'You shine among the community! Welcome to Gold Member standing with your new golden crown badge.',
  },
  {
    id: 'platinum',
    name: 'Platinum Member',
    shortName: 'Platinum',
    description: 'Rising powerhouse with strong referrals and engaging content.',
    minCoinsEarned: 1500,
    minReferrals: 2,
    minPosts: 4,
    minLikesReceived: 35,
    bonusCoins: 100,
    benefits: [
      'Radiant Platinum Crystal badge',
      'Highlighted comment & reel author frame',
      '+100 bonus coins on tier upgrade',
    ],
    accentHex: '#4F6D7A',
    softBgHex: '#EDF4F7',
    borderHex: '#94B2BE',
    celebrationTitle: 'Platinum Status Achieved!',
    celebrationMessage: 'Incredible momentum! You have ascended to Platinum Member with exclusive crystal recognition.',
  },
  {
    id: 'diamond',
    name: 'Diamond Member',
    shortName: 'Diamond',
    description: 'Premier creator admired for sustained impact and referrals.',
    minCoinsEarned: 3500,
    minReferrals: 4,
    minPosts: 8,
    minLikesReceived: 100,
    bonusCoins: 175,
    benefits: [
      'Glowing Diamond emblem in Electric Blue',
      'Top-tier spotlight in Explore & Leaderboards',
      '+175 bonus coins on tier upgrade',
    ],
    accentHex: '#1769E8',
    softBgHex: '#EAF1FF',
    borderHex: '#7AAEFF',
    celebrationTitle: 'Welcome to Diamond Tier!',
    celebrationMessage: 'Pure brilliance! You have unlocked the prestigious Diamond Member badge and premium recognition.',
  },
  {
    id: 'elite',
    name: 'Elite Member',
    shortName: 'Elite',
    description: 'Distinguished VeloReels leader driving community growth.',
    minCoinsEarned: 7000,
    minReferrals: 8,
    minPosts: 15,
    minLikesReceived: 250,
    bonusCoins: 250,
    benefits: [
      'Animated Emerald & Gold Elite Royal Crest',
      'Priority access to upcoming creator tools',
      '+250 bonus coins on tier upgrade',
    ],
    accentHex: '#123C32',
    softBgHex: '#E5EFEA',
    borderHex: '#26845F',
    celebrationTitle: 'Elite Member Unlocked!',
    celebrationMessage: 'Remarkable achievement! Only the most dedicated creators earn the Royal Elite Crest.',
  },
  {
    id: 'legend',
    name: 'Legend Member',
    shortName: 'Legend',
    description: 'The pinnacle of VeloReels creator excellence and leadership.',
    minCoinsEarned: 15000,
    minReferrals: 15,
    minPosts: 25,
    minLikesReceived: 500,
    bonusCoins: 500,
    benefits: [
      'Legendary Golden Emblem with animated radiance',
      'Permanent Hall of Fame standing on Leaderboards',
      '+500 bonus coins on tier upgrade',
    ],
    accentHex: '#8E6D28',
    softBgHex: '#FFF6D8',
    borderHex: '#D6B76A',
    celebrationTitle: 'LEGENDARY STATUS REACHED!',
    celebrationMessage: 'You have reached the highest honor on VeloReels. Your Legend Emblem shines across the entire platform!',
  },
];

export interface UserTierMetrics {
  totalCoinsEarned: number;
  successfulReferrals: number;
  postsCount: number;
  likesReceived: number;
}

export interface EvaluatedTier {
  current: TierDefinition;
  currentIndex: number;
  next: TierDefinition | null;
  progressPct: number;
  unlockedIds: Set<MembershipTierId>;
  requirementsMet: {
    coins: boolean;
    referrals: boolean;
    posts: boolean;
    likes: boolean;
  };
  nextDeficits: {
    coins: number;
    referrals: number;
    posts: number;
    likes: number;
  };
}

export function normalizeTierConfigs(raw?: unknown): TierDefinition[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_TIERS;
  const byId = new Map<string, Partial<TierDefinition>>();
  for (const item of raw) {
    if (item && typeof item === 'object' && 'id' in item) {
      const id = String((item as { id: string }).id);
      byId.set(id, item as Partial<TierDefinition>);
    }
  }
  return DEFAULT_TIERS.map((def) => {
    const custom = byId.get(def.id);
    if (!custom) return def;
    return {
      ...def,
      name: typeof custom.name === 'string' && custom.name.trim() ? custom.name.trim().slice(0, 40) : def.name,
      shortName:
        typeof custom.shortName === 'string' && custom.shortName.trim()
          ? custom.shortName.trim().slice(0, 20)
          : def.shortName,
      description:
        typeof custom.description === 'string' && custom.description.trim()
          ? custom.description.trim().slice(0, 180)
          : def.description,
      minCoinsEarned:
        typeof custom.minCoinsEarned === 'number' && Number.isFinite(custom.minCoinsEarned)
          ? Math.max(0, Math.floor(custom.minCoinsEarned))
          : def.minCoinsEarned,
      minReferrals:
        typeof custom.minReferrals === 'number' && Number.isFinite(custom.minReferrals)
          ? Math.max(0, Math.floor(custom.minReferrals))
          : def.minReferrals,
      minPosts:
        typeof custom.minPosts === 'number' && Number.isFinite(custom.minPosts)
          ? Math.max(0, Math.floor(custom.minPosts))
          : def.minPosts,
      minLikesReceived:
        typeof custom.minLikesReceived === 'number' && Number.isFinite(custom.minLikesReceived)
          ? Math.max(0, Math.floor(custom.minLikesReceived))
          : def.minLikesReceived,
      bonusCoins:
        typeof custom.bonusCoins === 'number' && Number.isFinite(custom.bonusCoins)
          ? Math.max(0, Math.min(500, Math.floor(custom.bonusCoins)))
          : def.bonusCoins,
      benefits:
        Array.isArray(custom.benefits) && custom.benefits.length > 0
          ? custom.benefits.filter((b): b is string => typeof b === 'string' && b.trim().length > 0).slice(0, 6)
          : def.benefits,
    };
  });
}

export function getTierById(
  id: string | undefined | null,
  configs: TierDefinition[] = DEFAULT_TIERS
): TierDefinition {
  const found = configs.find((t) => t.id === id);
  return found || configs[0];
}

export function getTierIndex(id: string | undefined | null): number {
  const idx = TIER_ORDER.indexOf((id || 'bronze') as MembershipTierId);
  return idx >= 0 ? idx : 0;
}

export function meetsTierCriteria(tier: TierDefinition, metrics: UserTierMetrics): boolean {
  return (
    metrics.totalCoinsEarned >= tier.minCoinsEarned &&
    metrics.successfulReferrals >= tier.minReferrals &&
    metrics.postsCount >= tier.minPosts &&
    metrics.likesReceived >= tier.minLikesReceived
  );
}

export function evaluateUserTier(
  metrics: UserTierMetrics,
  configs: TierDefinition[] = DEFAULT_TIERS
): EvaluatedTier {
  const unlockedIds = new Set<MembershipTierId>(['bronze']);
  let currentIndex = 0;

  for (let i = 0; i < configs.length; i++) {
    const t = configs[i];
    if (i === 0 || meetsTierCriteria(t, metrics)) {
      unlockedIds.add(t.id);
      if (i === currentIndex || i === currentIndex + 1 || meetsTierCriteria(t, metrics)) {
        // Sequential check: only advance strictly when previous is unlocked
        if (i === 0 || unlockedIds.has(configs[i - 1].id)) {
          currentIndex = i;
        }
      }
    } else {
      break;
    }
  }

  const current = configs[currentIndex];
  const next = currentIndex < configs.length - 1 ? configs[currentIndex + 1] : null;

  if (!next) {
    return {
      current,
      currentIndex,
      next: null,
      progressPct: 100,
      unlockedIds,
      requirementsMet: { coins: true, referrals: true, posts: true, likes: true },
      nextDeficits: { coins: 0, referrals: 0, posts: 0, likes: 0 },
    };
  }

  // Multi-criteria weighted progress toward the next tier (only active requirements count)
  const ratios: number[] = [];
  if (next.minCoinsEarned > 0) {
    const span = Math.max(1, next.minCoinsEarned - current.minCoinsEarned);
    ratios.push(Math.min(1, Math.max(0, (metrics.totalCoinsEarned - current.minCoinsEarned) / span)));
  }
  if (next.minReferrals > 0) {
    ratios.push(Math.min(1, metrics.successfulReferrals / next.minReferrals));
  }
  if (next.minPosts > 0) {
    ratios.push(Math.min(1, metrics.postsCount / next.minPosts));
  }
  if (next.minLikesReceived > 0) {
    ratios.push(Math.min(1, metrics.likesReceived / next.minLikesReceived));
  }

  const progressPct =
    ratios.length === 0
      ? 100
      : Math.min(99, Math.round((ratios.reduce((a, b) => a + b, 0) / ratios.length) * 100));

  return {
    current,
    currentIndex,
    next,
    progressPct,
    unlockedIds,
    requirementsMet: {
      coins: metrics.totalCoinsEarned >= next.minCoinsEarned,
      referrals: metrics.successfulReferrals >= next.minReferrals,
      posts: metrics.postsCount >= next.minPosts,
      likes: metrics.likesReceived >= next.minLikesReceived,
    } as EvaluatedTier['requirementsMet'],
    nextDeficits: {
      coins: Math.max(0, next.minCoinsEarned - metrics.totalCoinsEarned),
      referrals: Math.max(0, next.minReferrals - metrics.successfulReferrals),
      posts: Math.max(0, next.minPosts - metrics.postsCount),
      likes: Math.max(0, next.minLikesReceived - metrics.likesReceived),
    },
  };
}

// -----------------------------------------------------------------------------
// Special User Recognition Badges (Admin-awarded or strictly verified criteria)
// -----------------------------------------------------------------------------
export type SpecialBadgeId =
  | 'verified'
  | 'early_supporter'
  | 'founding_member'
  | 'top_creator'
  | 'famous_creator'
  | 'rising_star'
  | 'community_hero'
  | 'active_member'
  | 'referral_champion'
  | 'content_legend'
  | 'engagement_star';

export interface SpecialBadgeDef {
  id: SpecialBadgeId;
  name: string;
  description: string;
  criteria: string;
  accentHex: string;
  bgHex: string;
  borderHex: string;
  manualApprovalOnly?: boolean;
}

export const SPECIAL_BADGES: SpecialBadgeDef[] = [
  {
    id: 'verified',
    name: 'Verified Account',
    description: 'Official verified creator or public figure on VeloReels.',
    criteria: 'Granted by VeloReels administrators after verification.',
    accentHex: '#1769E8',
    bgHex: '#EAF1FF',
    borderHex: '#7AAEFF',
    manualApprovalOnly: true,
  },
  {
    id: 'founding_member',
    name: 'Founding Member',
    description: 'Early pioneer who helped shape the VeloReels community.',
    criteria: 'Awarded to early founding accounts by administrators.',
    accentHex: '#8E6D28',
    bgHex: '#FAF3DC',
    borderHex: '#D6B76A',
    manualApprovalOnly: true,
  },
  {
    id: 'early_supporter',
    name: 'Early Supporter',
    description: 'Backed creators and helped grow the platform early.',
    criteria: 'Awarded by administrators or earned via early participation.',
    accentHex: '#26845F',
    bgHex: '#EAF2ED',
    borderHex: '#7CC0A3',
  },
  {
    id: 'top_creator',
    name: 'Top Creator',
    description: 'Consistent creator publishing standout reels & photos.',
    criteria: 'Publish 10+ approved posts and earn 200+ likes.',
    accentHex: '#123C32',
    bgHex: '#E5EFEA',
    borderHex: '#26845F',
  },
  {
    id: 'famous_creator',
    name: 'Famous Creator',
    description: 'Widely followed creator with major audience reach.',
    criteria: 'Reach 500+ followers (or granted by admin).',
    accentHex: '#B89446',
    bgHex: '#FFF6D8',
    borderHex: '#D6B76A',
  },
  {
    id: 'rising_star',
    name: 'Rising Star',
    description: 'Fast-growing creator gaining rapid community momentum.',
    criteria: 'Publish 3+ posts and reach 25+ followers.',
    accentHex: '#1769E8',
    bgHex: '#EAF1FF',
    borderHex: '#93C0FF',
  },
  {
    id: 'referral_champion',
    name: 'Referral Champion',
    description: 'Top ambassador bringing new verified creators to VeloReels.',
    criteria: 'Complete 5+ successful verified referrals.',
    accentHex: '#9A782C',
    bgHex: '#FAF3DC',
    borderHex: '#D6B76A',
  },
  {
    id: 'community_hero',
    name: 'Community Hero',
    description: 'Actively supports fellow creators with tips and engagement.',
    criteria: 'Awarded by admin or 50+ likes/comments/tips recorded.',
    accentHex: '#26845F',
    bgHex: '#EAF2ED',
    borderHex: '#84C6A9',
  },
  {
    id: 'active_member',
    name: 'Active Member',
    description: 'Reliable member maintaining strong daily activity.',
    criteria: 'Earn a 7-day daily check-in streak.',
    accentHex: '#164B3D',
    bgHex: '#EAF2ED',
    borderHex: '#A7C7B9',
  },
  {
    id: 'content_legend',
    name: 'Content Legend',
    description: 'Master storyteller with an extraordinary catalog of posts.',
    criteria: 'Publish 25+ posts and earn 500+ total likes.',
    accentHex: '#8E6D28',
    bgHex: '#FFF6D8',
    borderHex: '#D6B76A',
  },
  {
    id: 'engagement_star',
    name: 'Engagement Star',
    description: 'Drives lively conversations and meaningful community feedback.',
    criteria: 'Earn 100+ total likes across published posts.',
    accentHex: '#1769E8',
    bgHex: '#EAF1FF',
    borderHex: '#7AAEFF',
  },
];

export function getSpecialBadgeDef(id: string): SpecialBadgeDef | undefined {
  return SPECIAL_BADGES.find((b) => b.id === id);
}

// -----------------------------------------------------------------------------
// Achievements Catalog (Real database-backed milestone rewards)
// -----------------------------------------------------------------------------
export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  criteria: string;
  category: 'creator' | 'social' | 'referral' | 'streak' | 'engagement';
  target: number;
  rewardCoins: number;
}

export const ACHIEVEMENT_DEFS: AchievementDef[] = [
  {
    id: 'first_upload',
    title: 'First Upload',
    description: 'Publish your first reel, photo, or post on VeloReels.',
    criteria: 'Upload 1 post from Create Studio or the feed.',
    category: 'creator',
    target: 1,
    rewardCoins: 30,
  },
  {
    id: 'active_creator_5',
    title: 'Active Creator',
    description: 'Build momentum by publishing 5 posts.',
    criteria: 'Publish 5 total reels, photos, or text posts.',
    category: 'creator',
    target: 5,
    rewardCoins: 60,
  },
  {
    id: 'prolific_creator_15',
    title: 'Content Powerhouse',
    description: 'Share 15 creative posts with the community.',
    criteria: 'Publish 15 total posts on your profile.',
    category: 'creator',
    target: 15,
    rewardCoins: 120,
  },
  {
    id: 'first_referral',
    title: 'First Invite',
    description: 'Successfully invite your first friend to VeloReels.',
    criteria: 'Complete 1 eligible verified referral.',
    category: 'referral',
    target: 1,
    rewardCoins: 50,
  },
  {
    id: 'referral_pro_5',
    title: 'Referral Champion',
    description: 'Grow the community with 5 successful invites.',
    criteria: 'Complete 5 eligible verified referrals.',
    category: 'referral',
    target: 5,
    rewardCoins: 150,
  },
  {
    id: 'likes_50',
    title: 'Crowd Favorite',
    description: 'Earn 50 likes across your published content.',
    criteria: 'Reach 50 cumulative likes on your profile.',
    category: 'engagement',
    target: 50,
    rewardCoins: 50,
  },
  {
    id: 'likes_200',
    title: 'Engagement Star',
    description: 'Celebrate 200 likes from the VeloReels community.',
    criteria: 'Reach 200 cumulative likes on your profile.',
    category: 'engagement',
    target: 200,
    rewardCoins: 120,
  },
  {
    id: 'followers_10',
    title: 'Growing Circle',
    description: 'Welcome your first 10 followers.',
    criteria: 'Reach 10 followers on your public profile.',
    category: 'social',
    target: 10,
    rewardCoins: 40,
  },
  {
    id: 'followers_100',
    title: 'Community Builder',
    description: 'Build an audience of 100 followers.',
    criteria: 'Reach 100 followers on your public profile.',
    category: 'social',
    target: 100,
    rewardCoins: 150,
  },
  {
    id: 'streak_7',
    title: '7-Day Streak',
    description: 'Check in seven consecutive days in a row.',
    criteria: 'Claim your daily check-in reward for 7 straight UTC days.',
    category: 'streak',
    target: 7,
    rewardCoins: 75,
  },
  {
    id: 'engagement_10',
    title: 'Supportive Member',
    description: 'Leave 10 rewarded likes or comments on community posts.',
    criteria: 'Record 10 rewarded likes or comments in your ledger.',
    category: 'engagement',
    target: 10,
    rewardCoins: 40,
  },
];
