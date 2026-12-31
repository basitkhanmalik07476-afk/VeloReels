import type { MembershipTierId } from './tiers.ts';

export type NotificationCategory =
  | 'like'
  | 'reaction'
  | 'comment'
  | 'reply'
  | 'follow'
  | 'follow_request'
  | 'reward'
  | 'moderation'
  | 'referral'
  | 'message'
  | 'story'
  | 'tip'
  | 'tier_upgrade'
  | 'achievement'
  | 'badge'
  | 'collab'
  | 'poll'
  | 'gift'
  | 'community'
  | 'live'
  | 'repost'
  | 'streak';

export interface PollRecord {
  id: string;
  authorUid: string;
  authorUsername: string;
  question: string;
  description?: string;
  options: string[];
  optionCounts: number[];
  totalVotes: number;
  allowMultiple: boolean;
  targetType: 'post' | 'story';
  targetId?: string;
  endsAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PollVoteRecord {
  uid: string;
  selectedIndices: number[];
  createdAt?: unknown;
}

export interface CollabInvite {
  id: string;
  postId: string;
  inviterUid: string;
  inviterUsername: string;
  inviterDisplayName: string;
  inviteeUid: string;
  inviteeUsername: string;
  captionPreview: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: unknown;
  respondedAt?: unknown;
}

export interface RepostRecord {
  id: string;
  uid: string;
  username: string;
  displayName: string;
  originalPostId: string;
  originalAuthorUid: string;
  originalAuthorUsername: string;
  quoteText?: string;
  createdAt?: unknown;
}

export interface CloseFriendRecord {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  addedAt?: unknown;
}

export interface DraftRecord {
  id: string;
  ownerUid: string;
  mediaType: 'reel' | 'photo' | 'post';
  caption: string;
  hashtags: string[];
  mediaUrl?: string;
  location?: string;
  visibility: 'public' | 'followers' | 'private';
  filterPreset?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScheduledPostRecord {
  id: string;
  ownerUid: string;
  mediaType: 'reel' | 'photo' | 'post';
  caption: string;
  hashtags: string[];
  mediaUrl: string;
  location?: string;
  visibility: 'public' | 'followers' | 'private';
  scheduledForIso: string;
  status: 'scheduled' | 'published' | 'cancelled';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VirtualGiftItem {
  id: string;
  name: string;
  emoji: string;
  description: string;
  coinPrice: number;
  accentColor: string;
  animationStyle: 'burst' | 'sparkle' | 'crown' | 'luxury';
  isActive: boolean;
  sortOrder: number;
}

export interface GiftTransaction {
  id: string;
  giftId: string;
  giftName: string;
  giftEmoji: string;
  coinCost: number;
  creatorShareCoins: number;
  senderUid: string;
  senderUsername: string;
  recipientUid: string;
  recipientUsername: string;
  postId?: string;
  message?: string;
  createdAt?: unknown;
}

export interface EconomyConfig {
  creatorSharePercent: number;
  coinToUsdRate: number;
  minWithdrawalCoins: number;
  withdrawalFeePercent: number;
  minFollowersForEarnings: number;
  giftsEnabled: boolean;
  withdrawalsEnabled: boolean;
  updatedByUid?: string;
  updatedAt?: unknown;
}

export interface FeatureFlagsConfig {
  aiAssistantEnabled: boolean;
  communitiesEnabled: boolean;
  liveStreamingEnabled: boolean;
  virtualGiftsEnabled: boolean;
  pollsEnabled: boolean;
  collaborationsEnabled: boolean;
  repostsEnabled: boolean;
  schedulerEnabled: boolean;
  groupChatsEnabled: boolean;
  webrtcCallingEnabled: boolean;
  voiceMessagesEnabled: boolean;
  updatedByUid?: string;
  updatedAt?: unknown;
}

export interface WithdrawalRequest {
  id: string;
  uid: string;
  username: string;
  coins: number;
  estimatedUsd: number;
  method: 'easypaisa' | 'jazzcash' | 'bank_transfer';
  accountLabel: string;
  status: 'pending_review' | 'approved' | 'rejected' | 'paid';
  note?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityRecord {
  id: string;
  name: string;
  description: string;
  coverUrl?: string;
  category: string;
  privacy: 'public' | 'private';
  rules?: string;
  ownerUid: string;
  ownerUsername: string;
  membersCount: number;
  postsCount: number;
  announcement?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommunityMember {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  role: 'admin' | 'moderator' | 'member';
  joinedAt?: unknown;
}

export interface CommunityJoinRequest {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt?: unknown;
}

export interface CommunityPost {
  id: string;
  communityId: string;
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl?: string;
  body: string;
  mediaUrl?: string;
  pinned?: boolean;
  likesCount: number;
  likedBy?: string[];
  comments?: Array<{
    id: string;
    authorUid: string;
    authorUsername: string;
    body: string;
    createdAtIso: string;
  }>;
  createdAt?: unknown;
}

export interface LiveSession {
  id: string;
  hostUid: string;
  hostUsername: string;
  hostDisplayName: string;
  hostAvatarUrl?: string;
  title: string;
  category: string;
  status: 'scheduled' | 'setup_required' | 'live' | 'ended';
  viewerCount: number;
  reactionsCount: number;
  scheduledForIso?: string;
  providerMode: 'unconfigured' | 'livekit' | 'cloudflare_stream';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveComment {
  id: string;
  sessionId: string;
  authorUid: string;
  authorUsername: string;
  body: string;
  createdAt?: unknown;
}

export interface GroupChat {
  id: string;
  name: string;
  ownerUid: string;
  memberUids: string[];
  memberNames: Record<string, string>;
  theme?: string;
  lastMessageText: string;
  lastMessageSenderUid: string;
  lastMessageAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GroupMessage {
  id: string;
  groupId: string;
  senderUid: string;
  senderUsername: string;
  body: string;
  audioUrl?: string;
  audioDurationSec?: number;
  attachmentUrl?: string;
  attachmentName?: string;
  pinned?: boolean;
  createdAt?: unknown;
}

export interface DailyStreakRecord {
  uid: string;
  currentStreak: number;
  longestStreak: number;
  lastCheckInDay: string;
  totalCheckIns: number;
  milestoneClaims: number[];
  updatedAt?: unknown;
}

export interface PrivacySecuritySettings {
  privateAccount: boolean;
  showActivityStatus: boolean;
  allowMessageRequests: 'everyone' | 'followers' | 'nobody';
  commentPermission: 'everyone' | 'followers' | 'nobody';
  hiddenWords: string[];
  restrictedUids: string[];
  notificationPrefs: Record<string, boolean>;
  profileVisibility: 'public' | 'followers';
}

export interface ProfileCustomization {
  profileFrame: string;
  profileTheme: string;
  accentColor: string;
  profileBg: string;
  featuredAchievements: string[];
  selectedBadges: string[];
}

export interface IntegrationStatus {
  r2Configured: boolean;
  geminiConfigured: boolean;
  liveStreamConfigured: boolean;
  turnServerConfigured: boolean;
  payoutProviderConfigured: boolean;
  schedulerWorkerConfigured: boolean;
}

export interface CreatorEventRecord {
  id: string;
  creatorUid: string;
  viewerHash?: string;
  eventType: 'profile_view' | 'post_view' | 'reel_view' | 'share' | 'gift' | 'follow';
  dayKey: string;
  createdAt?: unknown;
}

export const DEFAULT_VIRTUAL_GIFTS: VirtualGiftItem[] = [
  { id: 'rose', name: 'Rose', emoji: '🌹', description: 'Classic token of appreciation', coinPrice: 5, accentColor: '#E11D48', animationStyle: 'burst', isActive: true, sortOrder: 1 },
  { id: 'heart', name: 'Heart', emoji: '💚', description: 'Pure emerald creator love', coinPrice: 10, accentColor: '#10B981', animationStyle: 'burst', isActive: true, sortOrder: 2 },
  { id: 'star', name: 'Star', emoji: '⭐', description: 'Spotlight a standout moment', coinPrice: 25, accentColor: '#F59E0B', animationStyle: 'sparkle', isActive: true, sortOrder: 3 },
  { id: 'trophy', name: 'Trophy', emoji: '🏆', description: 'Celebrate top-tier craft', coinPrice: 50, accentColor: '#D4AF37', animationStyle: 'sparkle', isActive: true, sortOrder: 4 },
  { id: 'crown', name: 'Crown', emoji: '👑', description: 'Royal support for creators', coinPrice: 100, accentColor: '#CA8A04', animationStyle: 'crown', isActive: true, sortOrder: 5 },
  { id: 'diamond', name: 'Diamond', emoji: '💎', description: 'Radiant elite recognition', coinPrice: 250, accentColor: '#2563EB', animationStyle: 'crown', isActive: true, sortOrder: 6 },
  { id: 'luxury_box', name: 'Luxury Gift Box', emoji: '🎁', description: 'Deluxe surprise celebration', coinPrice: 500, accentColor: '#064E3B', animationStyle: 'luxury', isActive: true, sortOrder: 7 },
  { id: 'legendary', name: 'Legendary Gift', emoji: '🔥', description: 'Rare mythic creator honor', coinPrice: 1000, accentColor: '#B89446', animationStyle: 'luxury', isActive: true, sortOrder: 8 },
];

export const DEFAULT_ECONOMY_CONFIG: EconomyConfig = {
  creatorSharePercent: 70,
  coinToUsdRate: 0.01,
  minWithdrawalCoins: 1000,
  withdrawalFeePercent: 5,
  minFollowersForEarnings: 0,
  giftsEnabled: true,
  withdrawalsEnabled: false,
};

export const DEFAULT_FEATURE_FLAGS: FeatureFlagsConfig = {
  aiAssistantEnabled: true,
  communitiesEnabled: true,
  liveStreamingEnabled: true,
  virtualGiftsEnabled: true,
  pollsEnabled: true,
  collaborationsEnabled: true,
  repostsEnabled: true,
  schedulerEnabled: true,
  groupChatsEnabled: true,
  webrtcCallingEnabled: true,
  voiceMessagesEnabled: true,
};

export const DEFAULT_PRIVACY_SETTINGS: PrivacySecuritySettings = {
  privateAccount: false,
  showActivityStatus: true,
  allowMessageRequests: 'everyone',
  commentPermission: 'everyone',
  hiddenWords: [],
  restrictedUids: [],
  notificationPrefs: {
    like: true,
    reaction: true,
    comment: true,
    reply: true,
    follow: true,
    follow_request: true,
    reward: true,
    referral: true,
    message: true,
    story: true,
    tip: true,
    gift: true,
    collab: true,
    poll: true,
    community: true,
    live: true,
    repost: true,
    streak: true,
    tier_upgrade: true,
    achievement: true,
    badge: true,
    moderation: true,
  },
  profileVisibility: 'public',
};

export const PROFILE_FRAMES: Array<{ id: string; label: string; minTier: MembershipTierId; ringClass: string }> = [
  { id: 'none', label: 'Classic', minTier: 'bronze', ringClass: 'ring-0' },
  { id: 'emerald', label: 'Emerald Glow', minTier: 'bronze', ringClass: 'ring-2 ring-[#10B981]' },
  { id: 'silver_frost', label: 'Silver Frost', minTier: 'silver', ringClass: 'ring-2 ring-slate-300' },
  { id: 'royal_gold', label: 'Royal Gold', minTier: 'gold', ringClass: 'ring-[3px] ring-[#D4AF37]' },
  { id: 'electric', label: 'Electric Blue', minTier: 'platinum', ringClass: 'ring-[3px] ring-[#2563EB]' },
  { id: 'diamond_aura', label: 'Diamond Aura', minTier: 'diamond', ringClass: 'ring-4 ring-sky-400 shadow-lg shadow-sky-400/25' },
  { id: 'legend_crown', label: 'Legend Halo', minTier: 'legend', ringClass: 'ring-4 ring-[#D4AF37] shadow-lg shadow-[#D4AF37]/40' },
];

export const PROFILE_THEMES: Array<{ id: string; label: string; minTier: MembershipTierId; headerBg: string; accent: string }> = [
  { id: 'emerald', label: 'Deep Emerald', minTier: 'bronze', headerBg: 'from-[#064E3B] via-[#0F5132] to-[#022C22]', accent: '#10B981' },
  { id: 'forest_gold', label: 'Forest & Gold', minTier: 'silver', headerBg: 'from-[#022C22] via-[#064E3B] to-[#785A1D]', accent: '#D4AF37' },
  { id: 'midnight_blue', label: 'Midnight Blue', minTier: 'gold', headerBg: 'from-[#0F172A] via-[#1E3A8A] to-[#064E3B]', accent: '#2563EB' },
  { id: 'royal_jade', label: 'Royal Jade', minTier: 'platinum', headerBg: 'from-[#064E3B] via-[#115E59] to-[#134E4A]', accent: '#14B8A6' },
  { id: 'obsidian_gold', label: 'Obsidian Gold', minTier: 'elite', headerBg: 'from-[#0B1411] via-[#1C1917] to-[#713F12]', accent: '#F59E0B' },
];
