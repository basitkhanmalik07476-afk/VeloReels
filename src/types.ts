export type UserRole = 'user' | 'moderator' | 'admin' | 'super_admin';

export type MediaType = 'reel' | 'photo' | 'post';

export type ModerationStatus = 'pending' | 'approved' | 'rejected' | 'removed' | 'followers' | 'private';

export type PostVisibility = 'public' | 'followers' | 'private';

export type ReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';

export type ReactionCounts = Partial<Record<ReactionType, number>>;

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
  | 'tier_bonus'
  | 'achievement_reward'
  | 'tip_sent'
  | 'tip_received'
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
  isVerified?: boolean;
  activeTier?: import('./lib/tiers.ts').MembershipTierId;
  profileFrame?: string;
  profileTheme?: string;
  accentColor?: string;
  profileBg?: string;
  featuredAchievements?: string[];
  selectedBadges?: string[];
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
  visibility?: PostVisibility;
  moderationStatus: ModerationStatus;
  moderationNote?: string;
  likesCount: number;
  reactionCounts?: ReactionCounts;
  commentsCount: number;
  viewsCount: number;
  sharesCount: number;
  tipsCount?: number;
  tipsTotalCoins?: number;
  lastTipId?: string;
  fileHash?: string;
  pinned?: boolean;
  location?: string;
  taggedUsernames?: string[];
  pollId?: string;
  originalPostId?: string;
  quoteText?: string;
  repostCount?: number;
  collaboratorUids?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedCollection {
  id: string;
  uid: string;
  name: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedPostRecord {
  uid: string;
  postId: string;
  collectionId?: string;
  createdAt?: unknown;
}

export interface Story {
  id: string;
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  mediaType: 'image' | 'video' | 'text';
  mediaUrl: string;
  caption: string;
  audience?: 'public' | 'followers' | 'close_friends';
  textBg?: string;
  pollId?: string;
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
  parentCommentId?: string;
  edited?: boolean;
  likesCount?: number;
  reactionCounts?: ReactionCounts;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Wallet {
  uid: string;
  totalEarned: number;
  availableCoins: number;
  pendingCoins: number;
  dailyEarnedToday: number;
  dailyEarnedDate: string;
  lastTipId?: string;
  updatedAt?: unknown;
}

export interface CoinTip {
  id: string;
  postId: string;
  senderUid: string;
  senderUsername: string;
  senderDisplayName: string;
  recipientUid: string;
  recipientUsername: string;
  amount: number;
  message?: string;
  dayKey: string;
  createdAt?: unknown;
}

export interface TipperStat {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  totalCoinsSent: number;
  tipsCount: number;
  lastTipId: string;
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
  referralsEnabled?: boolean;
  inviterReward?: number;
  newUserReferralReward?: number;
  referralRequireVerified?: boolean;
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
  status: 'pending' | 'eligible' | 'rewarded' | 'flagged' | 'rejected';
  rewardCoins: number;
  source?: string;
  inviterRewardCoins?: number;
  referredRewardCoins?: number;
  inviterClaimed?: boolean;
  referredClaimed?: boolean;
  inviterClaimedAt?: unknown;
  referredClaimedAt?: unknown;
  rewardNotificationSent?: boolean;
  createdAt?: unknown;
}

export interface PendingReferralReward {
  referral: ReferralRecord;
  role: 'inviter' | 'referred';
  coins: number;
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
  type:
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
    | 'streak'
    | 'call';
  message: string;
  targetId?: string;
  isRead: boolean;
  createdAt?: unknown;
}

export interface TierUpgradeRecord {
  id: string;
  uid: string;
  previousTier: import('./lib/tiers.ts').MembershipTierId;
  newTier: import('./lib/tiers.ts').MembershipTierId;
  bonusCoins: number;
  seen: boolean;
  upgradedAt?: unknown;
}

export interface UserBadgeRecord {
  id: string;
  uid: string;
  badgeId: import('./lib/tiers.ts').SpecialBadgeId;
  grantedByUid: string;
  grantedAt?: unknown;
}

export interface UserAchievementRecord {
  id: string;
  uid: string;
  achievementId: string;
  rewardCoins: number;
  claimedAt?: unknown;
}

export interface LeaderboardConfig {
  enabled: boolean;
  topLimit: number;
  showCreators: boolean;
  showReferrals: boolean;
  showEngagement: boolean;
  showActive: boolean;
  showContributors: boolean;
  updatedByUid?: string;
  updatedAt?: unknown;
}

export type LeaderboardCategory =
  | 'creators'
  | 'referrals'
  | 'engagement'
  | 'active'
  | 'contributors';

export type LeaderboardTimeframe = 'daily' | 'weekly' | 'monthly';

export interface LeaderboardEntry {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  isVerified: boolean;
  activeTier: import('./lib/tiers.ts').MembershipTierId;
  score: number;
  metricLabel: string;
  secondaryValue?: string;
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

export type MessageRequestStatus = 'accepted' | 'pending' | 'declined' | 'ignored';

export interface Conversation {
  id: string;
  participantUids: [string, string];
  lastMessageText: string;
  lastMessageSenderUid: string;
  lastMessageAt?: unknown;
  unreadForUidA: number;
  unreadForUidB: number;
  requestStatus?: MessageRequestStatus;
  requestInitiatorUid?: string;
  requestRecipientUid?: string;
  acceptedAt?: unknown;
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
  edited?: boolean;
  deletedForAll?: boolean;
  deletedForUids?: string[];
  reactions?: Record<string, ReactionType>;
  audioUrl?: string;
  audioDurationSec?: number;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: 'image' | 'video' | 'audio' | 'file';
  attachmentSize?: number;
  attachmentMime?: string;
  attachmentKey?: string;
  thumbnailUrl?: string;
  videoDurationSec?: number;
  uploadStatus?: 'ready' | 'sent' | 'delivered' | 'failed';
  groupId?: string;
  forwardedFromUid?: string;
  replyToId?: string;
  replyToText?: string;
  pinned?: boolean;
  expiresAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CallType = 'voice' | 'video';

export type CallStatus =
  | 'ringing'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended'
  | 'declined'
  | 'missed'
  | 'busy'
  | 'unavailable';

export interface CallRecord {
  id: string;
  conversationId: string;
  callerUid: string;
  callerName: string;
  callerUsername: string;
  callerAvatarUrl: string;
  calleeUid: string;
  calleeName: string;
  calleeUsername: string;
  calleeAvatarUrl: string;
  callType: CallType;
  status: CallStatus;
  roomName: string;
  startedAt?: unknown;
  connectedAt?: unknown;
  endedAt?: unknown;
  durationSec?: number;
  endReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserChatSettings {
  conversationId: string;
  uid: string;
  pinned?: boolean;
  archived?: boolean;
  muted?: boolean;
  hidden?: boolean;
  markedUnread?: boolean;
  clearedAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPresence {
  uid: string;
  online: boolean;
  showOnlineStatus: boolean;
  lastActiveAt?: unknown;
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
  | 'communities'
  | 'live'
  | 'profile'
  | 'notifications'
  | 'admin';

export const ASSET_IMAGES = {
  heroStudio: '/src/assets/images/hero_studio_backdrop_1798564463132.jpg',
  defaultCover: '/src/assets/images/default_cover_banner_1798564462372.jpg',
  creatorStudio: '/src/assets/images/creator_studio_card_1798564462690.jpg',
  rewardsVault: '/src/assets/images/rewards_vault_banner_1798564462626.jpg',
  defaultAvatar: '/src/assets/images/avatar_default_1_1798564464839.jpg',
  logoIcon: '/assets/aistudio/Gemini_Generated_Image_b51155daeb43f75e_7ed04be5.jpeg',
  logoFull: '/assets/aistudio/Gemini_Generated_Image_05ca98bb1e213aa9_b593cc3a.jpeg',
} as const;

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'basitkhanmalik67674@gmail.com';

export function isVideoPost(post: Pick<Post, 'mediaType' | 'mediaUrl'>): boolean {
  if (post.mediaType === 'reel') return true;
  if (!post.mediaUrl) return false;
  return /\.(mp4|webm|mov|ogv)(\?|$)/i.test(post.mediaUrl);
}
