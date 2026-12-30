export type UserRole = 'user' | 'moderator' | 'admin' | 'super_admin';

export type MediaType = 'reel' | 'photo' | 'post';

export type ModerationStatus = 'pending' | 'approved' | 'rejected' | 'removed';

export type FilterPreset =
  | 'natural'
  | 'vintage'
  | 'warm'
  | 'cool'
  | 'bw'
  | 'cinematic'
  | 'bright'
  | 'contrast';

export type CoinTxType =
  | 'welcome'
  | 'daily_login'
  | 'watch_video'
  | 'like_reward'
  | 'comment_reward'
  | 'task_reward'
  | 'referral_bonus'
  | 'admin_adjustment';

export interface PublicProfile {
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  referralCode: string;
  isPrivate: boolean;
  followersCount: number;
  followingCount: number;
  postsCount: number;
  likesCount: number;
  role: UserRole;
  usernameChangedAt?: unknown;
  usernameNextChangeAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  status: 'active' | 'suspended' | 'blocked';
  referredByCode?: string;
  referredByUid?: string;
  dailyLoginLastClaim?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Post {
  id: string;
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  mediaType: MediaType;
  mediaUrl: string;
  thumbnailUrl: string;
  caption: string;
  hashtags: string[];
  durationSec: number;
  filterPreset: FilterPreset;
  playbackSpeed: number;
  overlayText?: string;
  aspectRatio?: string;
  moderationStatus: ModerationStatus;
  moderationNote?: string;
  likesCount: number;
  commentsCount: number;
  viewsCount: number;
  sharesCount: number;
  fileHash?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Story {
  id: string;
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  mediaType: 'image' | 'video';
  mediaUrl: string;
  caption: string;
  createdAt?: unknown;
  expiresAt?: unknown;
}

export type CreateLaunchOption = 'post' | 'reel' | 'photo' | 'video' | 'story';

export interface PostComment {
  id: string;
  postId: string;
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  body: string;
  createdAt?: unknown;
}

export interface Wallet {
  uid: string;
  totalEarned: number;
  availableCoins: number;
  pendingCoins: number;
  dailyEarnedToday: number;
  dailyEarnedDate: string;
  updatedAt?: unknown;
}

export interface CoinTransaction {
  id: string;
  uid: string;
  type: CoinTxType;
  amount: number;
  status: 'available' | 'pending';
  referenceId: string;
  description: string;
  dayKey: string;
  createdAt?: unknown;
}

export interface RewardRules {
  signupReward: number;
  dailyLoginReward: number;
  videoWatchReward: number;
  likeReward: number;
  commentReward: number;
  referralReward: number;
  dailyEarnLimit: number;
  minVideoDurationSec: number;
  maxVideoDurationSec: number;
  updatedAt?: unknown;
  updatedByUid: string;
}

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  category: 'profile' | 'watch' | 'like' | 'comment' | 'follow' | 'referral' | 'daily';
  targetCount: number;
  rewardCoins: number;
  dailyLimit: boolean;
  isActive: boolean;
  startDate: string;
  endDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TaskCompletion {
  id: string;
  taskId: string;
  uid: string;
  dayKey: string;
  rewardCoins: number;
  completedAt?: unknown;
}

export interface ReferralRecord {
  referrerUid: string;
  referredUid: string;
  referredUsername: string;
  referralCode: string;
  status: 'pending' | 'rewarded' | 'rejected';
  rewardCoins: number;
  createdAt?: unknown;
}

export interface ReportRecord {
  id: string;
  reporterUid: string;
  targetType: 'post' | 'user' | 'comment';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt?: unknown;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  actorUid: string;
  actorUsername?: string;
  type: 'like' | 'comment' | 'follow' | 'reward' | 'moderation' | 'referral';
  message: string;
  targetId?: string;
  isRead: boolean;
  createdAt?: unknown;
}

export interface AdminActivityLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  details: string;
  createdAt?: unknown;
}

export interface StoryView {
  id: string;
  storyId: string;
  storyAuthorUid: string;
  viewerUid: string;
  viewerUsername: string;
  viewerDisplayName: string;
  viewerAvatarUrl: string;
  viewedAt?: unknown;
}

export interface Conversation {
  id: string;
  participantUids: [string, string];
  lastMessageText: string;
  lastMessageSenderUid: string;
  lastMessageAt?: unknown;
  unreadForUidA: number;
  unreadForUidB: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DirectMessage {
  id: string;
  conversationId: string;
  senderUid: string;
  recipientUid: string;
  body: string;
  status: 'sent' | 'read';
  createdAt?: unknown;
}

export type AppView =
  | 'feed'
  | 'reels'
  | 'messages'
  | 'discover'
  | 'create'
  | 'tasks'
  | 'wallet'
  | 'referrals'
  | 'profile'
  | 'notifications'
  | 'admin';

export const ASSET_IMAGES = {
  heroStudio: '/src/assets/images/hero_studio_backdrop_1798564463132.jpg',
  defaultCover: '/src/assets/images/default_cover_banner_1798564462372.jpg',
  creatorStudio: '/src/assets/images/creator_studio_card_1798564462690.jpg',
  rewardsVault: '/src/assets/images/rewards_vault_banner_1798564462626.jpg',
  defaultAvatar: '/src/assets/images/avatar_default_1_1798564464839.jpg',
} as const;

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'basitkhanmalik67674@gmail.com';
