import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  BarChart3,
  Bookmark,
  Camera,
  Check,
  Clock,
  Coins,
  Copy,
  Edit3,
  Film,
  Flag,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Lock,
  LogOut,
  MessageSquare,
  MoreHorizontal,
  Pin,
  Play,
  RefreshCw,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
  Palette,
  Heart,
  Shield,
  Gift,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useTierCache } from '../contexts/TierCacheContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  blockUser,
  createSavedCollection,
  deletePost,
  deleteSavedCollection,
  getPublicProfile,
  incrementShareCount,
  listBlockedIds,
  listFollowerProfiles,
  listFollowingIds,
  listFollowingProfiles,
  listMutedIds,
  listMyReferrals,
  listSavedCollections,
  listSavedPostIds,
  listSavedPostRecords,
  listSavedPosts,
  listUserBadges,
  listUserPosts,
  muteUser,
  renameSavedCollection,
  setSavedPostCollection,
  submitReport,
  toggleFollow,
  togglePinPost,
  toggleSavePost,
  unblockUser,
  unmuteUser,
  updatePost,
} from '../lib/db.ts';
import { cleanupUnusedUpload } from '../lib/upload.ts';
import { formatCompactNumber, FILTER_PRESETS } from '../lib/validation.ts';
import {
  isVideoPost,
  type Post,
  type PostVisibility,
  type PublicProfile,
  type SavedCollection,
  type UserBadgeRecord,
} from '../types.ts';
import { evaluateUserTier, type MembershipTierId } from '../lib/tiers.ts';
import { Avatar } from './Avatar.tsx';
import { TierBadge, SpecialBadgeChip } from './TierBadge.tsx';
import { TierProgressionLine } from './TierProgressionLine.tsx';
import { ProfileEditorModal } from './ProfileEditorModal.tsx';
import { ShareSheetModal } from './ShareSheetModal.tsx';
import { ConfirmDeleteModal, PostEditModal } from './PostEditModal.tsx';
import { TipCreatorModal } from './TipCreatorModal.tsx';
import { CreatorAnalyticsModal } from './CreatorAnalyticsModal.tsx';
import { ProfileCustomizationModal } from './ProfileCustomizationModal.tsx';
import { CloseFriendsModal } from './CloseFriendsModal.tsx';
import { SettingsSecurityModal } from './SettingsSecurityModal.tsx';
import { VirtualGiftsModal } from './VirtualGiftsModal.tsx';
import { ModalPortal } from './ModalPortal.tsx';
import { AnimatedCounter } from './ui/DesignSystem.tsx';

const RECENTLY_VIEWED_KEY = 'veloreels_recent_profiles_v1';

interface RecentProfileEntry {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
}

function readRecentProfiles(): RecentProfileEntry[] {
  try {
    const raw = localStorage.getItem(RECENTLY_VIEWED_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((x): x is RecentProfileEntry => Boolean(x && typeof x.uid === 'string'))
      : [];
  } catch {
    return [];
  }
}

function saveRecentProfile(p: PublicProfile) {
  try {
    const existing = readRecentProfiles().filter((x) => x.uid !== p.uid);
    const next: RecentProfileEntry[] = [
      {
        uid: p.uid,
        username: p.username,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl || '',
      },
      ...existing,
    ].slice(0, 8);
    localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

interface ProfileViewProps {
  targetUid?: string | null;
  onBack?: () => void;
  onOpenAuth: () => void;
  onNavigateWallet: () => void;
  onMessageCreator?: (uid: string) => void;
  onViewCreator?: (uid: string) => void;
  onProfileUpdated?: () => void;
}

type ProfileTab = 'videos' | 'photos' | 'saved' | 'collections';

interface DerivedCollection {
  id: string;
  title: string;
  coverUrl: string;
  posts: Post[];
}

export function ProfileView({
  targetUid,
  onBack,
  onOpenAuth,
  onNavigateWallet,
  onMessageCreator,
  onViewCreator,
  onProfileUpdated,
}: ProfileViewProps) {
  const { profile: ownProfile, wallet, refreshProfile, logout } = useAuth();
  const { tiers, getUserTier, primeUser } = useTierCache();
  const { getUserStoryState, openStoryViewer } = useStories();
  const { showToast } = useToast();

  const isViewingSelf = !targetUid || targetUid === ownProfile?.uid;
  const [viewedProfile, setViewedProfile] = useState<PublicProfile | null>(null);
  const [viewedBadges, setViewedBadges] = useState<UserBadgeRecord[]>([]);
  const [referralCount, setReferralCount] = useState(0);
  const [tierModalOpen, setTierModalOpen] = useState(false);
  const [posts, setPosts] = useState<Post[]>([]);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [savedCollections, setSavedCollections] = useState<SavedCollection[]>([]);
  const [savedCollectionMap, setSavedCollectionMap] = useState<Record<string, string>>({});
  const [activeSavedColId, setActiveSavedColId] = useState<string>('all');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [renamingColId, setRenamingColId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [activeTab, setActiveTab] = useState<ProfileTab>('videos');
  const [openCollectionId, setOpenCollectionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  // Menus & Modals
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [shareProfileOpen, setShareProfileOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [closeFriendsOpen, setCloseFriendsOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const [followModalType, setFollowModalType] = useState<'followers' | 'following' | null>(null);
  const [followList, setFollowList] = useState<PublicProfile[]>([]);
  const [followListLoading, setFollowListLoading] = useState(false);
  const [recentModalOpen, setRecentModalOpen] = useState(false);
  const [recentProfiles, setRecentProfiles] = useState<RecentProfileEntry[]>(readRecentProfiles);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [sharePost, setSharePost] = useState<Post | null>(null);
  const [tipPost, setTipPost] = useState<Post | null>(null);
  const [editPost, setEditPost] = useState<Post | null>(null);
  const [deletingPost, setDeletingPost] = useState<Post | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      const uid = targetUid || ownProfile?.uid;
      if (!uid) {
        setViewedProfile(null);
        setPosts([]);
        setSavedPosts([]);
        setSavedIds(new Set());
        setLoadError(null);
        setNotFound(false);
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(null);
      setNotFound(false);
      setOpenCollectionId(null);
      try {
        const [
          p,
          userPosts,
          following,
          saved,
          viewerSavedIds,
          blockedIds,
          mutedIds,
          cols,
          saveRecs,
        ] = await Promise.all([
          isViewingSelf && ownProfile ? Promise.resolve(ownProfile) : getPublicProfile(uid),
          listUserPosts(uid, 48).catch(() => []),
          ownProfile && !isViewingSelf
            ? listFollowingIds(ownProfile.uid).catch(() => new Set<string>())
            : Promise.resolve(new Set<string>()),
          isViewingSelf && ownProfile ? listSavedPosts(ownProfile.uid).catch(() => []) : Promise.resolve([]),
          ownProfile ? listSavedPostIds(ownProfile.uid).catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
          ownProfile && !isViewingSelf ? listBlockedIds(ownProfile.uid).catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
          ownProfile && !isViewingSelf ? listMutedIds(ownProfile.uid).catch(() => new Set<string>()) : Promise.resolve(new Set<string>()),
          isViewingSelf && ownProfile ? listSavedCollections(ownProfile.uid).catch(() => []) : Promise.resolve([]),
          isViewingSelf && ownProfile ? listSavedPostRecords(ownProfile.uid).catch(() => []) : Promise.resolve([]),
        ]);
        if (!active) return;
        if (!p) {
          setViewedProfile(null);
          setNotFound(true);
          return;
        }
        setViewedProfile(p);
        primeUser(p.uid, (p.activeTier as MembershipTierId) || 'bronze');
        void listUserBadges(p.uid)
          .then((list) => {
            if (active) setViewedBadges(list);
          })
          .catch(() => undefined);
        if (isViewingSelf && ownProfile) {
          void listMyReferrals(ownProfile.uid)
            .then((refs) => {
              if (active) {
                setReferralCount(
                  refs.filter((r) => r.status === 'eligible' || r.status === 'rewarded').length
                );
              }
            })
            .catch(() => undefined);
        } else {
          setReferralCount(0);
        }
        if (!isViewingSelf && ownProfile) {
          saveRecentProfile(p);
          setRecentProfiles(readRecentProfiles());
        }
        setPosts(
          isViewingSelf
            ? userPosts
            : userPosts.filter(
                (x) =>
                  x.moderationStatus === 'approved' ||
                  (x.moderationStatus === 'followers' && following.has(uid))
              )
        );
        setSavedPosts(saved);
        setSavedIds(viewerSavedIds);
        setSavedCollections(cols);
        const colMap: Record<string, string> = {};
        for (const rec of saveRecs) {
          if (rec.collectionId) colMap[rec.postId] = rec.collectionId;
        }
        setSavedCollectionMap(colMap);
        setIsFollowing(following.has(uid));
        setIsBlocked(blockedIds.has(uid));
        setIsMuted(mutedIds.has(uid));
      } catch {
        if (active) {
          setLoadError('Could not load this profile. Please check your connection and retry.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [targetUid, ownProfile, isViewingSelf, reloadTick]);

  useEffect(() => {
    if (!isViewingSelf && activeTab === 'saved') {
      setActiveTab('videos');
    }
  }, [isViewingSelf, activeTab]);

  // Real derived collections grouped strictly from actual user posts / hashtags
  const collections = useMemo<DerivedCollection[]>(() => {
    const tagMap = new Map<string, Post[]>();
    for (const p of posts) {
      for (const rawTag of p.hashtags) {
        const tag = rawTag.toLowerCase();
        const existing = tagMap.get(tag) || [];
        existing.push(p);
        tagMap.set(tag, existing);
      }
    }
    const list: DerivedCollection[] = [];
    for (const [tag, group] of tagMap.entries()) {
      const cover = group[0]?.thumbnailUrl || group[0]?.mediaUrl || '';
      list.push({
        id: `tag_${tag}`,
        title: tag,
        coverUrl: cover,
        posts: group,
      });
    }
    if (isViewingSelf && savedPosts.length > 0) {
      list.unshift({
        id: 'col_saved_bookmarks',
        title: 'Bookmarks',
        coverUrl: savedPosts[0].thumbnailUrl || savedPosts[0].mediaUrl || '',
        posts: savedPosts,
      });
    }
    return list.sort((a, b) => b.posts.length - a.posts.length);
  }, [posts, savedPosts, isViewingSelf]);

  const videoPosts = useMemo(
    () =>
      posts
        .filter((p) => p.mediaType === 'reel')
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))),
    [posts]
  );

  const photoPosts = useMemo(
    () =>
      posts
        .filter((p) => p.mediaType !== 'reel')
        .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))),
    [posts]
  );

  const filteredSaved = useMemo(() => {
    if (activeSavedColId === 'all') return savedPosts;
    return savedPosts.filter((p) => savedCollectionMap[p.id] === activeSavedColId);
  }, [savedPosts, activeSavedColId, savedCollectionMap]);

  const filteredCollections = collections;

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === openCollectionId) || null,
    [collections, openCollectionId]
  );

  const openEdit = () => {
    if (!ownProfile) return;
    setEditOpen(true);
    setMenuOpen(false);
  };

  const handleProfileSaved = async () => {
    await refreshProfile();
    onProfileUpdated?.();
    showToast('Profile updated', 'success');
  };

  const handleSaveEditedPost = async (
    postId: string,
    payload: {
      overlayText: string;
      caption: string;
      hashtags: string[];
      visibility: PostVisibility;
    }
  ) => {
    await updatePost(postId, payload);
    const apply = (p: Post): Post =>
      p.id === postId
        ? {
            ...p,
            overlayText: payload.overlayText,
            caption: payload.caption,
            hashtags: payload.hashtags,
            visibility: payload.visibility,
            moderationStatus:
              payload.visibility === 'private'
                ? 'private'
                : payload.visibility === 'followers'
                ? 'followers'
                : 'approved',
          }
        : p;
    setPosts((prev) => prev.map(apply));
    setSelectedPost((prev) => (prev ? apply(prev) : null));
    showToast('Post updated', 'success');
  };

  const handleConfirmDeletePost = async () => {
    if (!deletingPost) return;
    setDeleteBusy(true);
    try {
      await deletePost(deletingPost);
      if (deletingPost.mediaUrl) void cleanupUnusedUpload(deletingPost.mediaUrl);
      setPosts((prev) => prev.filter((p) => p.id !== deletingPost.id));
      setSavedPosts((prev) => prev.filter((p) => p.id !== deletingPost.id));
      if (selectedPost?.id === deletingPost.id) setSelectedPost(null);
      await refreshProfile();
      setDeletingPost(null);
      showToast('Post deleted', 'success');
    } catch {
      showToast('Could not delete post', 'error');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleCopyProfileLink = async () => {
    if (!viewedProfile) return;
    const url = `${window.location.origin}/profile?creator=${viewedProfile.username}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      showToast('Profile link copied', 'success', `@${viewedProfile.username}`);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      showToast('Could not copy link', 'error');
    }
    setMenuOpen(false);
  };

  const handleOpenFollowList = async (type: 'followers' | 'following') => {
    if (!isViewingSelf || !ownProfile) return;
    setFollowModalType(type);
    setFollowListLoading(true);
    try {
      const list =
        type === 'followers'
          ? await listFollowerProfiles(ownProfile.uid, 50)
          : await listFollowingProfiles(ownProfile.uid, 50);
      setFollowList(list);
    } catch {
      setFollowList([]);
    } finally {
      setFollowListLoading(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!ownProfile || !viewedProfile || isViewingSelf) return;
    setMenuOpen(false);
    try {
      if (isBlocked) {
        await unblockUser(ownProfile.uid, viewedProfile.uid);
        setIsBlocked(false);
        showToast(`Unblocked @${viewedProfile.username}`, 'success');
      } else {
        await blockUser(ownProfile.uid, viewedProfile.uid);
        setIsBlocked(true);
        showToast(`Blocked @${viewedProfile.username}`, 'success');
      }
    } catch {
      showToast('Could not update block status', 'error');
    }
  };

  const handleToggleMute = async () => {
    if (!ownProfile || !viewedProfile || isViewingSelf) return;
    setMenuOpen(false);
    try {
      if (isMuted) {
        await unmuteUser(ownProfile.uid, viewedProfile.uid);
        setIsMuted(false);
        showToast(`Unmuted @${viewedProfile.username}`, 'success');
      } else {
        await muteUser(ownProfile.uid, viewedProfile.uid);
        setIsMuted(true);
        showToast(`Muted @${viewedProfile.username}`, 'success');
      }
    } catch {
      showToast('Could not update mute status', 'error');
    }
  };

  const handleReportUser = async () => {
    if (!ownProfile || !viewedProfile || isViewingSelf) return;
    setMenuOpen(false);
    try {
      await submitReport({
        reporterUid: ownProfile.uid,
        targetType: 'user',
        targetId: viewedProfile.uid,
        reason: 'User reported from profile',
        details: `Reported @${viewedProfile.username}`,
      });
      showToast('Report submitted for review', 'success');
    } catch {
      showToast('Could not submit report', 'error');
    }
  };

  const handleTogglePin = async (post: Post) => {
    if (!ownProfile || post.authorUid !== ownProfile.uid) return;
    const nextPinned = !post.pinned;
    try {
      await togglePinPost(post.id, nextPinned);
      const apply = (p: Post): Post => (p.id === post.id ? { ...p, pinned: nextPinned } : p);
      setPosts((prev) => prev.map(apply));
      setSelectedPost((prev) => (prev ? apply(prev) : null));
      showToast(nextPinned ? 'Pinned to top of profile' : 'Unpinned post', 'success');
    } catch {
      showToast('Could not update pin state', 'error');
    }
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownProfile || !newCollectionName.trim()) return;
    try {
      const created = await createSavedCollection(ownProfile.uid, newCollectionName);
      setSavedCollections((prev) => [created, ...prev]);
      setNewCollectionName('');
      showToast('Collection created', 'success');
    } catch {
      showToast('Could not create collection', 'error');
    }
  };

  const handleRenameCollection = async (colId: string) => {
    if (!renameValue.trim()) return;
    try {
      await renameSavedCollection(colId, renameValue);
      setSavedCollections((prev) =>
        prev.map((c) => (c.id === colId ? { ...c, name: renameValue.trim().slice(0, 50) } : c))
      );
      setRenamingColId(null);
      setRenameValue('');
      showToast('Collection renamed', 'success');
    } catch {
      showToast('Could not rename collection', 'error');
    }
  };

  const handleDeleteCollection = async (colId: string) => {
    try {
      await deleteSavedCollection(colId);
      setSavedCollections((prev) => prev.filter((c) => c.id !== colId));
      if (activeSavedColId === colId) setActiveSavedColId('all');
      showToast('Collection deleted', 'success');
    } catch {
      showToast('Could not delete collection', 'error');
    }
  };

  const handleAssignPostCollection = async (postId: string, colId: string) => {
    if (!ownProfile) return;
    try {
      await setSavedPostCollection(ownProfile.uid, postId, colId);
      setSavedCollectionMap((prev) => {
        const next = { ...prev };
        if (!colId) delete next[postId];
        else next[postId] = colId;
        return next;
      });
      showToast(colId ? 'Moved to collection' : 'Removed from collection', 'success');
    } catch {
      showToast('Could not move bookmark', 'error');
    }
  };

  const handleClearRecentProfiles = () => {
    try {
      localStorage.removeItem(RECENTLY_VIEWED_KEY);
    } catch {
      // ignore
    }
    setRecentProfiles([]);
    showToast('Cleared recently viewed history', 'success');
  };

  const handleMessageCreator = () => {
    if (!viewedProfile) return;
    if (!ownProfile) {
      onOpenAuth();
      return;
    }
    onMessageCreator?.(viewedProfile.uid);
  };

  const handleFollowToggle = async () => {
    if (!ownProfile) {
      onOpenAuth();
      return;
    }
    if (!viewedProfile || viewedProfile.uid === ownProfile.uid) return;
    try {
      const now = await toggleFollow(ownProfile, viewedProfile.uid);
      setIsFollowing(now);
      setViewedProfile((prev) =>
        prev ? { ...prev, followersCount: Math.max(0, prev.followersCount + (now ? 1 : -1)) } : null
      );
      showToast(now ? `Following @${viewedProfile.username}` : 'Unfollowed', 'success');
    } catch {
      showToast('Could not update follow state', 'error');
    }
  };

  const handleToggleSaveInModal = async (post: Post) => {
    if (!ownProfile) {
      onOpenAuth();
      return;
    }
    const prev = savedIds.has(post.id);
    setSavedIds((s) => {
      const next = new Set(s);
      if (prev) next.delete(post.id);
      else next.add(post.id);
      return next;
    });
    try {
      const nowSaved = await toggleSavePost(ownProfile.uid, post.id);
      setSavedIds((s) => {
        const next = new Set(s);
        if (nowSaved) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      if (isViewingSelf) {
        if (nowSaved) {
          setSavedPosts((arr) => (arr.some((x) => x.id === post.id) ? arr : [post, ...arr]));
        } else {
          setSavedPosts((arr) => arr.filter((x) => x.id !== post.id));
        }
      }
      showToast(nowSaved ? 'Saved to bookmarks' : 'Removed from saved', 'success');
    } catch {
      setSavedIds((s) => {
        const next = new Set(s);
        if (prev) next.add(post.id);
        else next.delete(post.id);
        return next;
      });
      showToast('Could not update bookmark', 'error');
    }
  };

  if (!ownProfile && isViewingSelf) {
    return (
      <div className="animate-view-in mx-auto max-w-md px-4 py-20 text-center">
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border border-[#244438] bg-[#12221B]/90">
          <Avatar name="Creator" size="lg" />
        </div>
        <h1 className="mt-6 font-display text-2xl font-bold tracking-tight text-[#F8FAFC]">
          Your creator profile
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
          Sign in to manage your profile, view uploaded reels and saved bookmarks, and track your coin balance.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-full bg-[#064E3B] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#064E3B]"
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="vr-skeleton h-44 w-full sm:h-52" />
        <div className="flex flex-col items-center px-6 pb-10">
          <div className="vr-skeleton -mt-14 h-28 w-28 rounded-full border-4 border-[#0B1411]" />
          <div className="vr-skeleton mt-4 h-6 w-40 rounded-md" />
          <div className="vr-skeleton mt-2 h-4 w-24 rounded-md" />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="animate-view-in mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="font-display text-xl font-bold text-[#F8FAFC]">Unable to load profile</h1>
        <p className="mt-2 text-sm text-[#94A3B8]">{loadError}</p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setReloadTick((t) => t + 1)}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#064E3B] px-6 text-xs font-semibold text-white hover:bg-[#064E3B]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[#244438] bg-[#12221B]/90 px-5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#172B23]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
          )}
        </div>
      </div>
    );
  }

  if (notFound || !viewedProfile) {
    return (
      <div className="animate-view-in mx-auto max-w-md px-4 py-20 text-center">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#244438] bg-[#12221B]/90 text-[#94A3B8]">
          <Avatar name="?" size="md" />
        </div>
        <h1 className="mt-5 font-display text-xl font-bold text-[#F8FAFC]">Profile not found</h1>
        <p className="mt-2 text-sm text-[#94A3B8]">
          This account may have been removed or the username link may be outdated.
        </p>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#064E3B] px-6 text-xs font-semibold text-white hover:bg-[#064E3B]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Home
          </button>
        )}
      </div>
    );
  }

  const displayedPosts =
    activeTab === 'videos'
      ? videoPosts
      : activeTab === 'photos'
      ? photoPosts
      : activeTab === 'saved'
      ? filteredSaved
      : activeCollection
      ? activeCollection.posts
      : [];

  const avatarStoryState = getUserStoryState(viewedProfile.uid);

  return (
    <div className="animate-view-in mx-auto min-h-screen max-w-3xl bg-[#0B1411] pb-16">
      {/* Profile Cover with Subtle Emerald Diagonal Pattern & Top Actions */}
      <div className="relative h-44 w-full overflow-hidden sm:h-52 lg:rounded-b-2xl">
        {viewedProfile.coverUrl ? (
          <>
            <img
              src={viewedProfile.coverUrl}
              alt={`${viewedProfile.displayName} cover`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-black/45" />
          </>
        ) : (
          <div className="cover-diagonal-pattern h-full w-full" />
        )}

        {/* Owner quick button to change cover */}
        {isViewingSelf && (
          <button
            type="button"
            onClick={openEdit}
            aria-label="Change cover image"
            className="absolute bottom-3 right-4 z-10 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#244438]/80 bg-[#12221B]/92 px-3 text-[11px] font-semibold text-[#F8FAFC] shadow-sm transition-colors hover:bg-[#12221B]/90"
          >
            <Camera className="h-3 w-3" />
            <span className="hidden sm:inline">Edit cover</span>
          </button>
        )}

        {/* Cover Top Bar: Back Left / Three-dot Menu Right */}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={() => onBack?.()}
            aria-label="Go back"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#244438]/80 bg-[#12221B]/92 text-[#F8FAFC] shadow-sm backdrop-blur-xs transition-colors hover:bg-[#12221B]/90"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Profile options"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#244438]/80 bg-[#12221B]/92 text-[#F8FAFC] shadow-sm backdrop-blur-xs transition-colors hover:bg-[#12221B]/90"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="animate-view-in vr-shadow-md absolute right-0 top-12 z-30 w-52 overflow-hidden rounded-xl border border-[#244438] bg-[#12221B]/90 py-1 text-left text-xs text-[#F0FDF4]">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setShareProfileOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                >
                  <Share2 className="h-3.5 w-3.5 text-[#60A5FA]" />
                  Share profile
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyProfileLink()}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-[#34D399]" /> : <Copy className="h-3.5 w-3.5 text-[#94A3B8]" />}
                  Copy profile link
                </button>
                {isViewingSelf ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setAnalyticsOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      <BarChart3 className="h-3.5 w-3.5 text-[#34D399]" />
                      Creator analytics
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setCustomizeOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      <Palette className="h-3.5 w-3.5 text-[#D4AF37]" />
                      Style
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setCloseFriendsOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      <Heart className="h-3.5 w-3.5 text-[#10B981]" />
                      Close Friends
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setSecurityOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      <Shield className="h-3.5 w-3.5 text-[#60A5FA]" />
                      Security
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setRecentModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      <Clock className="h-3.5 w-3.5 text-[#94A3B8]" />
                      Recently viewed
                    </button>
                    <button
                      type="button"
                      onClick={openEdit}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#94A3B8]" />
                      Edit profile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateWallet();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      <Coins className="h-3.5 w-3.5 text-[#D4AF37]" />
                      Rewards & coins
                    </button>
                    <div className="my-1 border-t border-[#244438]" />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void logout();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#FCA5A5] hover:bg-[#C94A4A]/5"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </>
                ) : ownProfile ? (
                  <>
                    <div className="my-1 border-t border-[#244438]" />
                    <button
                      type="button"
                      onClick={() => void handleToggleMute()}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#172B23]"
                    >
                      {isMuted ? <Volume2 className="h-3.5 w-3.5 text-[#34D399]" /> : <VolumeX className="h-3.5 w-3.5 text-[#94A3B8]" />}
                      {isMuted ? 'Unmute creator' : 'Mute creator'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleBlock()}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#FCA5A5] hover:bg-[#C94A4A]/5"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      {isBlocked ? 'Unblock user' : 'Block user'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReportUser()}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#FCA5A5] hover:bg-[#C94A4A]/5"
                    >
                      <Flag className="h-3.5 w-3.5" />
                      Report user
                    </button>
                  </>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Centered Editorial Profile Header */}
      <header className="px-3.5 text-center sm:px-8">
        {/* Followers (left) — Centered Overlapping Avatar — Posts (right) */}
        <div className="mx-auto grid max-w-md grid-cols-3 items-end gap-1.5 sm:gap-2">
          <div className="pb-1.5 text-center sm:pb-2">
            {isViewingSelf ? (
              <button
                type="button"
                onClick={() => void handleOpenFollowList('followers')}
                className="vr-focus rounded-lg px-2 py-0.5 transition-colors hover:bg-[#172B23]"
              >
                <p className="font-mono text-base font-bold tabular-nums text-[#F8FAFC] sm:text-xl">
                  <AnimatedCounter value={viewedProfile.followersCount} formatter={formatCompactNumber} />
                </p>
                <p className="text-[11px] text-[#94A3B8] sm:text-xs">Followers</p>
              </button>
            ) : (
              <>
                <p className="font-mono text-base font-bold tabular-nums text-[#F8FAFC] sm:text-xl">
                  <AnimatedCounter value={viewedProfile.followersCount} formatter={formatCompactNumber} />
                </p>
                <p className="text-[11px] text-[#94A3B8] sm:text-xs">Followers</p>
              </>
            )}
          </div>

          <div className="flex justify-center">
            {isViewingSelf ? (
              <div className="group relative z-10 -mt-10 sm:-mt-14">
                <button
                  type="button"
                  onClick={() =>
                    avatarStoryState !== 'none'
                      ? openStoryViewer(viewedProfile.uid)
                      : openEdit()
                  }
                  aria-label={avatarStoryState !== 'none' ? 'View your story' : 'Change profile photo'}
                  className="vr-focus rounded-full"
                >
                  <Avatar
                    src={viewedProfile.avatarUrl}
                    name={viewedProfile.displayName}
                    size="xl"
                    storyRing={avatarStoryState}
                    className={`h-20 w-20 sm:h-28 sm:w-28 ${
                      avatarStoryState === 'none'
                        ? 'border-4 border-[#0B1411] ring-2 ring-[#D4AF37]/45'
                        : 'ring-4 ring-[#0B1411]'
                    } transition-opacity group-hover:opacity-95`}
                  />
                </button>
                <button
                  type="button"
                  onClick={openEdit}
                  aria-label="Change profile photo"
                  className="absolute bottom-0.5 right-0.5 flex h-7 w-7 items-center justify-center rounded-full border border-[#244438] bg-[#12221B]/90 text-[#F8FAFC] shadow-sm transition-transform hover:scale-105 sm:bottom-1 sm:right-1"
                >
                  <Camera className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : avatarStoryState !== 'none' ? (
              <button
                type="button"
                onClick={() => openStoryViewer(viewedProfile.uid)}
                aria-label={`View ${viewedProfile.displayName}'s story`}
                className="vr-focus relative z-10 -mt-10 rounded-full sm:-mt-14"
              >
                <Avatar
                  src={viewedProfile.avatarUrl}
                  name={viewedProfile.displayName}
                  size="xl"
                  storyRing={avatarStoryState}
                  className="h-20 w-20 ring-4 ring-[#0B1411] sm:h-28 sm:w-28"
                />
              </button>
            ) : (
              <Avatar
                src={viewedProfile.avatarUrl}
                name={viewedProfile.displayName}
                size="xl"
                className="relative z-10 -mt-10 h-20 w-20 border-4 border-[#0B1411] ring-2 ring-[#D4AF37]/45 sm:-mt-14 sm:h-28 sm:w-28"
              />
            )}
          </div>

          <div className="pb-1.5 text-center sm:pb-2">
            <p className="font-mono text-base font-bold tabular-nums text-[#F8FAFC] sm:text-xl">
              <AnimatedCounter value={viewedProfile.postsCount} formatter={formatCompactNumber} />
            </p>
            <p className="text-[11px] text-[#94A3B8] sm:text-xs">Posts</p>
          </div>
        </div>

        {/* Display Name, Handle, Badges, Bio */}
        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <h1 className="break-words font-display text-xl font-bold tracking-tight text-[#F8FAFC] sm:text-2xl">
              {viewedProfile.displayName}
            </h1>
            <TierBadge
              tier={viewedProfile.activeTier || getUserTier(viewedProfile.uid)}
              tierConfigs={tiers}
              size="md"
              interactive
            />
            {viewedProfile.isVerified && (
              <BadgeCheck className="h-4.5 w-4.5 text-[#60A5FA]" aria-label="Verified creator" />
            )}
            {viewedProfile.isPrivate && (
              <Lock className="h-3.5 w-3.5 text-[#94A3B8]" aria-label="Private account" />
            )}
          </div>
          <p className="mt-0.5 text-sm text-[#94A3B8]">
            @{viewedProfile.username}
          </p>

          {(viewedBadges.length > 0 || isViewingSelf) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-1.5">
              {viewedBadges.map((b) => (
                <SpecialBadgeChip key={b.id} badgeId={b.badgeId} />
              ))}
              {isViewingSelf && (
                <button
                  type="button"
                  onClick={() => setTierModalOpen(true)}
                  className="vr-focus inline-flex items-center gap-1 rounded-full border border-[#D4AF37]/65 bg-[#172B23]/85 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#F3D986] transition-colors hover:bg-[#D4AF37]/14"
                >
                  View Tier Progress
                </button>
              )}
            </div>
          )}

          {viewedProfile.bio && (
            <p className="mx-auto mt-3 max-w-md break-words text-sm leading-relaxed text-[#F0FDF4]/80">
              {viewedProfile.bio}
            </p>
          )}

          {/* Secondary quiet inline stats */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[#94A3B8]">
            {isViewingSelf ? (
              <button
                type="button"
                onClick={() => void handleOpenFollowList('following')}
                className="hover:text-[#F8FAFC] hover:underline"
              >
                <strong className="font-mono font-semibold tabular-nums text-[#F8FAFC]">
                  <AnimatedCounter value={viewedProfile.followingCount} formatter={formatCompactNumber} />
                </strong>{' '}
                Following
              </button>
            ) : (
              <span>
                <strong className="font-mono font-semibold tabular-nums text-[#F8FAFC]">
                  <AnimatedCounter value={viewedProfile.followingCount} formatter={formatCompactNumber} />
                </strong>{' '}
                Following
              </span>
            )}
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono font-semibold tabular-nums text-[#F8FAFC]">
                <AnimatedCounter value={viewedProfile.likesCount} formatter={formatCompactNumber} />
              </strong>{' '}
              Likes
            </span>
            {isViewingSelf && wallet && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onNavigateWallet}
                  className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-[#F3D986] hover:underline"
                >
                  <Coins className="h-3 w-3" />
                  <AnimatedCounter value={wallet.availableCoins} formatter={formatCompactNumber} /> coins
                </button>
              </>
            )}
          </div>
        </div>

        {/* Action Buttons (Self-profile actions live in the top-right dropdown for a clean layout) */}
        {!isViewingSelf && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleFollowToggle()}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-6 text-xs font-semibold transition-all ${
                isFollowing
                  ? 'border-[#2F5A4A] bg-[#172B23] text-[#F8FAFC] hover:border-[#10B981]/50'
                  : 'vr-btn-primary border-[#10B981]/40 text-white'
              }`}
            >
              {isFollowing ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
              {isFollowing ? 'Following' : 'Follow'}
            </button>
            <button
              type="button"
              onClick={handleMessageCreator}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#2563EB]/30 bg-[#2563EB]/16 px-5 text-xs font-semibold text-[#60A5FA] transition-colors hover:bg-[#2563EB]/25"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Message
            </button>
            <button
              type="button"
              onClick={() => (ownProfile ? setGiftModalOpen(true) : onOpenAuth())}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#D4AF37]/70 bg-[#172B23]/85 px-4 text-xs font-semibold text-[#F3D986] transition-colors hover:bg-[#D4AF37]/14"
            >
              <Gift className="h-3.5 w-3.5 text-[#D4AF37]" />
              Send Gift
            </button>
            <button
              type="button"
              onClick={() => setShareProfileOpen(true)}
              aria-label="Share profile"
              className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[#244438] bg-[#12221B]/90 text-[#60A5FA] transition-colors hover:bg-[#2563EB]/16"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </header>

      {/* Respect Private Account Permissions for Other Visitors */}
      {!isViewingSelf && viewedProfile.isPrivate ? (
        <section className="vr-card mx-5 mt-8 px-6 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#244438] bg-[#172B23]">
            <Lock className="h-5 w-5 text-[#F8FAFC]" />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-[#F8FAFC]">
            This account is private
          </h2>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-[#94A3B8]">
            @{viewedProfile.username} has chosen to keep their posts, videos, and collections private.
          </p>
        </section>
      ) : (
        <>
          {/* Horizontal Content Navigation Tabs */}
          <nav
            aria-label="Profile content tabs"
            className="no-scrollbar mt-6 flex items-center justify-start gap-5 overflow-x-auto border-b border-[#244438] px-4 sm:justify-center sm:gap-10 sm:px-5"
          >
        {([
          { id: 'videos' as ProfileTab, label: 'Videos', icon: Film, show: true },
          { id: 'photos' as ProfileTab, label: 'Photos', icon: ImageIcon, show: true },
          { id: 'saved' as ProfileTab, label: 'Saved', icon: Bookmark, show: isViewingSelf },
          { id: 'collections' as ProfileTab, label: 'Collections', icon: FolderOpen, show: true },
        ]).filter((t) => t.show).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setOpenCollectionId(null);
              }}
              className={`relative flex shrink-0 items-center gap-2 pb-3.5 text-sm font-medium transition-colors whitespace-nowrap ${
 active
 ? 'text-[#60A5FA] font-semibold'
 : 'text-[#94A3B8] hover:text-[#F8FAFC]'
 }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-t-full bg-[#2563EB]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Content Grid Area */}
      <section className="px-3 pt-4 sm:px-5">
        {activeTab === 'collections' && !activeCollection ? (
          filteredCollections.length === 0 ? (
            <div className="py-16 text-center">
              <FolderOpen className="mx-auto h-6 w-6 text-[#94A3B8]" />
              <p className="mt-3 text-sm font-semibold text-[#F8FAFC]">
                No collections yet
              </p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Add #hashtags when publishing or save bookmarks to organize content into collections.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {filteredCollections.map((col) => (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => setOpenCollectionId(col.id)}
                  className="vr-shadow group overflow-hidden rounded-xl border border-[#244438] bg-[#12221B]/90 text-left transition-colors hover:border-[#10B981]/50"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#064E3B]">
                    {col.coverUrl ? (
                      <img
                        src={col.coverUrl}
                        alt={col.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center">
                        <FolderOpen className="h-6 w-6 text-[#D4AF37]" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1A16]/75 via-transparent to-transparent" />
                  </div>
                  <div className="px-3.5 py-2.5">
                    <p className="truncate text-sm font-semibold text-[#F8FAFC]">
                      {col.title}
                    </p>
                    <p className="font-mono text-xs tabular-nums text-[#94A3B8]">
                      {col.posts.length} {col.posts.length === 1 ? 'item' : 'items'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : (
          <>
            {activeTab === 'saved' && isViewingSelf && (
              <div className="mb-4 rounded-2xl border border-[#244438] bg-[#12221B]/90 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="no-scrollbar flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      onClick={() => setActiveSavedColId('all')}
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                        activeSavedColId === 'all'
                          ? 'border-[#10B981]/35 bg-[#064E3B] text-white'
                          : 'border-[#244438] bg-[#0B1411] text-[#CBD5E1] hover:bg-[#172B23]'
                      }`}
                    >
                      All ({savedPosts.length})
                    </button>
                    {savedCollections.map((col) => {
                      const count = savedPosts.filter((p) => savedCollectionMap[p.id] === col.id).length;
                      const active = activeSavedColId === col.id;
                      if (renamingColId === col.id) {
                        return (
                          <div key={col.id} className="inline-flex shrink-0 items-center gap-1">
                            <input
                              type="text"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              maxLength={50}
                              className="vr-input w-28 rounded-full px-2.5 py-1 text-xs"
                              placeholder="New name"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRenameCollection(col.id)}
                              className="rounded-full bg-[#064E3B] px-2 py-1 text-[10px] font-semibold text-white"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingColId(null)}
                              className="rounded-full bg-[#0B1411] px-2 py-1 text-[10px] text-[#94A3B8]"
                            >
                              Cancel
                            </button>
                          </div>
                        );
                      }
                      return (
                        <div key={col.id} className="inline-flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => setActiveSavedColId(col.id)}
                            className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                              active
                                ? 'border-[#10B981]/35 bg-[#064E3B] text-white'
                                : 'border-[#244438] bg-[#0B1411] text-[#CBD5E1] hover:bg-[#172B23]'
                            }`}
                          >
                            {col.name} ({count})
                          </button>
                          {active && (
                            <>
                              <button
                                type="button"
                                aria-label="Rename collection"
                                onClick={() => {
                                  setRenamingColId(col.id);
                                  setRenameValue(col.name);
                                }}
                                className="flex h-6 w-6 items-center justify-center rounded-full text-[#94A3B8] hover:bg-[#172B23] hover:text-[#F8FAFC]"
                              >
                                <Edit3 className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                aria-label="Delete collection"
                                onClick={() => void handleDeleteCollection(col.id)}
                                className="flex h-6 w-6 items-center justify-center rounded-full text-[#94A3B8] hover:bg-[#EF4444]/16 hover:text-[#FCA5A5]"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <form onSubmit={(e) => void handleCreateCollection(e)} className="mt-2.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={newCollectionName}
                    onChange={(e) => setNewCollectionName(e.target.value)}
                    maxLength={50}
                    placeholder="New private collection name..."
                    className="vr-input min-w-0 flex-1 rounded-full bg-[#0B1411] px-3.5 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!newCollectionName.trim()}
                    className="vr-focus inline-flex shrink-0 items-center gap-1 rounded-full bg-[#064E3B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#064E3B] disabled:opacity-45"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    Add
                  </button>
                </form>
              </div>
            )}

            {activeTab === 'collections' && activeCollection && (
              <div className="mb-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setOpenCollectionId(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#60A5FA] hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  All collections
                </button>
                <span className="text-xs font-semibold text-[#F8FAFC]">
                  {activeCollection.title}
                </span>
              </div>
            )}

            {displayedPosts.length === 0 ? (
              <div className="py-16 text-center">
                <p className="text-sm font-semibold text-[#F8FAFC]">
                  {activeTab === 'saved'
                    ? 'No saved posts yet'
                    : activeTab === 'videos'
                    ? 'No videos uploaded yet'
                    : 'No photos uploaded yet'}
                </p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  {activeTab === 'saved'
                    ? 'Posts you bookmark remain private here.'
                    : 'Published uploads will appear in this grid.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
                {displayedPosts.map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => setSelectedPost(post)}
                    className="group relative aspect-[3/4] overflow-hidden rounded-lg bg-[#064E3B] text-left sm:rounded-xl"
                  >
                    {(() => {
                      const imgSrc = (post.thumbnailUrl || (post.mediaType !== 'reel' ? post.mediaUrl : '')).trim();
                      const vidSrc = (post.mediaUrl || '').trim();
                      if (imgSrc) {
                        return (
                          <img
                            src={imgSrc}
                            alt={post.caption || 'Post'}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            style={{ filter: FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none' }}
                          />
                        );
                      }
                      if (vidSrc) {
                        return (
                          <video
                            src={vidSrc}
                            muted
                            playsInline
                            className="h-full w-full object-cover"
                            style={{ filter: FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none' }}
                          />
                        );
                      }
                      return (
                        <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center p-3 text-center">
                          <p className="line-clamp-4 text-xs font-medium text-[#F5F5F5]">
                            {post.overlayText || post.caption || 'Post'}
                          </p>
                        </div>
                      );
                    })()}
                    <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
                    {post.pinned && (
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-[#064E3B]/90 px-2 py-0.5 text-[10px] font-semibold text-[#D4AF37]">
                        <Pin className="h-2.5 w-2.5" />
                        Pinned
                      </span>
                    )}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[11px] text-[#F5F5F5]">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        {post.mediaType === 'reel' ? (
                          <Play className="h-3 w-3 fill-[#F5F5F5]" />
                        ) : (
                          <ImageIcon className="h-3 w-3" />
                        )}
                        {formatCompactNumber(post.viewsCount)}
                      </span>
                      {isViewingSelf && post.moderationStatus !== 'approved' && (
                        <span className="text-[10px] capitalize text-[#D4AF37]">
                          {post.moderationStatus}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </section>
        </>
      )}

      {/* Post Lightbox Modal */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A16]/75 p-4 backdrop-blur-xs"
          onClick={() => setSelectedPost(null)}
        >
          <div
            className="animate-modal-pop vr-shadow-modal relative w-full max-w-md overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setSelectedPost(null)}
              aria-label="Close post preview"
              className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-[#0B1A16]/70 text-white hover:bg-[#0B1A16]"
            >
              <X className="h-4 w-4" />
            </button>
            {selectedPost.mediaUrl?.trim() ? (
              <div className="aspect-[9/16] max-h-[65vh] w-full bg-[#0B1A16]">
                {selectedPost.mediaType === 'reel' ? (
                  <video
                    src={selectedPost.mediaUrl.trim()}
                    controls
                    autoPlay
                    playsInline
                    className="h-full w-full object-contain"
                    style={{ filter: FILTER_PRESETS[selectedPost.filterPreset]?.cssFilter || 'none' }}
                  />
                ) : (
                  <img
                    src={selectedPost.mediaUrl.trim()}
                    alt={selectedPost.caption || 'Post'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain"
                    style={{ filter: FILTER_PRESETS[selectedPost.filterPreset]?.cssFilter || 'none' }}
                  />
                )}
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-4 p-4 text-[#F0FDF4]">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#F8FAFC]">@{selectedPost.authorUsername}</p>
                {selectedPost.overlayText && (
                  <p className="mt-1 text-sm font-semibold text-[#F0FDF4]">{selectedPost.overlayText}</p>
                )}
                {selectedPost.caption && (
                  <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{selectedPost.caption}</p>
                )}
                <p className="mt-2 font-mono text-[11px] tabular-nums text-[#7C9289]">
                  {formatCompactNumber(selectedPost.viewsCount)} views · {formatCompactNumber(selectedPost.likesCount)} reactions
                  {selectedPost.tipsTotalCoins
                    ? ` · ${formatCompactNumber(selectedPost.tipsTotalCoins)} coins tipped`
                    : ''}
                  {isViewingSelf ? ` · ${selectedPost.visibility || selectedPost.moderationStatus}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {ownProfile?.uid !== selectedPost.authorUid && isVideoPost(selectedPost) && (
                  <button
                    type="button"
                    onClick={() => (ownProfile ? setTipPost(selectedPost) : onOpenAuth())}
                    aria-label="Tip creator"
                    className="inline-flex h-9 items-center gap-1 rounded-full border border-[#D4AF37]/70 bg-[#172B23]/85 px-3 text-xs font-semibold text-[#F3D986] transition-colors hover:bg-[#D4AF37]/14"
                  >
                    <Coins className="h-3.5 w-3.5 text-[#D4AF37]" />
                    Tip
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSharePost(selectedPost)}
                  aria-label="Share post"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#244438] text-[#60A5FA] transition-colors hover:bg-[#2563EB]/16"
                >
                  <Share2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleSaveInModal(selectedPost)}
                  aria-label={savedIds.has(selectedPost.id) ? 'Remove bookmark' : 'Save post'}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[#244438] text-[#60A5FA] transition-colors hover:bg-[#2563EB]/16"
                >
                  <Bookmark
                    className={`h-4 w-4 ${
                      savedIds.has(selectedPost.id) ? 'fill-[#D4AF37] text-[#D4AF37]' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
            {isViewingSelf && savedIds.has(selectedPost.id) && savedCollections.length > 0 && (
              <div className="flex items-center justify-between gap-2 border-t border-[#244438] px-4 py-2 text-xs">
                <span className="font-medium text-[#94A3B8]">Collection:</span>
                <select
                  value={savedCollectionMap[selectedPost.id] || ''}
                  onChange={(e) => void handleAssignPostCollection(selectedPost.id, e.target.value)}
                  className="vr-input rounded-full bg-[#0B1411] px-3 py-1 text-xs font-medium text-[#F8FAFC]"
                >
                  <option value="">All Bookmarks</option>
                  {savedCollections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {ownProfile?.uid === selectedPost.authorUid && (
              <div className="flex items-center justify-end gap-2 border-t border-[#244438] px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => void handleTogglePin(selectedPost)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#D4AF37]/55 bg-[#172B23]/85 px-3.5 text-xs font-semibold text-[#F3D986] hover:bg-[#D4AF37]/14"
                >
                  <Pin className="h-3.5 w-3.5" /> {selectedPost.pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditPost(selectedPost)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#244438] bg-[#0B1411] px-4 text-xs font-semibold text-[#F8FAFC] hover:bg-[#172B23]"
                >
                  <Edit3 className="h-3.5 w-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingPost(selectedPost)}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[#C94A4A]/30 bg-[#EF4444]/16 px-4 text-xs font-semibold text-[#FCA5A5] hover:brightness-95"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <ShareSheetModal
        open={Boolean(sharePost) || shareProfileOpen}
        onClose={() => {
          setSharePost(null);
          setShareProfileOpen(false);
        }}
        post={sharePost}
        profile={shareProfileOpen ? viewedProfile : null}
        onShared={(postId) => {
          const target = posts.find((p) => p.id === postId);
          if (target) void incrementShareCount(target).catch(() => undefined);
        }}
      />

      {isViewingSelf && ownProfile && (
        <CreatorAnalyticsModal
          open={analyticsOpen}
          onClose={() => setAnalyticsOpen(false)}
          profile={ownProfile}
          posts={posts}
        />
      )}

      {/* Followers / Following Modal (Owner's Real Social Lists) */}
      <ModalPortal
        open={Boolean(followModalType)}
        onClose={() => setFollowModalType(null)}
        ariaLabel={followModalType === 'followers' ? 'Followers' : 'Following'}
        align="center"
        zIndexClass="z-[110]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="animate-modal-pop vr-shadow-modal flex max-h-[75vh] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90"
        >
          <div className="flex items-center justify-between border-b border-[#244438] px-4 py-3.5">
            <h3 className="font-display text-base font-bold capitalize text-[#F8FAFC]">
              {followModalType}
            </h3>
            <button
              type="button"
              onClick={() => setFollowModalType(null)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B1411] text-[#CBD5E1] hover:bg-[#172B23]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            {followListLoading ? (
              <div className="space-y-2 p-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="vr-skeleton h-12 rounded-xl" />
                ))}
              </div>
            ) : followList.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#94A3B8]">
                No {followModalType} to show yet.
              </p>
            ) : (
              <div className="divide-y divide-[#244438]">
                {followList.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => {
                      setFollowModalType(null);
                      onViewCreator?.(u.uid);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-[#0B1411]"
                  >
                    <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1 truncate text-sm font-semibold text-[#F8FAFC]">
                        <span className="truncate">{u.displayName}</span>
                        <TierBadge
                          tier={u.activeTier || getUserTier(u.uid)}
                          tierConfigs={tiers}
                          size="xs"
                          interactive={false}
                        />
                        {u.isVerified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />}
                      </p>
                      <p className="truncate text-xs text-[#94A3B8]">@{u.username}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </ModalPortal>

      {/* Recently Viewed Profiles Modal (Privacy Controlled) */}
      <ModalPortal
        open={recentModalOpen}
        onClose={() => setRecentModalOpen(false)}
        ariaLabel="Recently viewed profiles"
        align="center"
        zIndexClass="z-[110]"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="animate-modal-pop vr-shadow-modal flex max-h-[75vh] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-[#244438] bg-[#12221B]/90"
        >
          <div className="flex items-center justify-between border-b border-[#244438] px-4 py-3.5">
            <h3 className="font-display text-base font-bold text-[#F8FAFC]">Recently viewed</h3>
            <div className="flex items-center gap-1.5">
              {recentProfiles.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearRecentProfiles}
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#FCA5A5] hover:bg-[#EF4444]/16"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setRecentModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0B1411] text-[#CBD5E1] hover:bg-[#172B23]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            {recentProfiles.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#94A3B8]">
                Profiles you visit appear here privately on this device.
              </p>
            ) : (
              <div className="divide-y divide-[#244438]">
                {recentProfiles.map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => {
                      setRecentModalOpen(false);
                      onViewCreator?.(u.uid);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left hover:bg-[#0B1411]"
                  >
                    <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1 truncate text-sm font-semibold text-[#F8FAFC]">
                        <span className="truncate">{u.displayName}</span>
                        <TierBadge tier={getUserTier(u.uid)} tierConfigs={tiers} size="xs" interactive={false} />
                      </p>
                      <p className="truncate text-xs text-[#94A3B8]">@{u.username}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </ModalPortal>

      {/* Tier Progress Modal */}
      {isViewingSelf && viewedProfile && (
        <ModalPortal
          open={tierModalOpen}
          onClose={() => setTierModalOpen(false)}
          ariaLabel="VIP Membership Tier Progress"
          align="center"
          zIndexClass="z-[115]"
        >
          {(() => {
            const evaluated = evaluateUserTier(
              {
                totalCoinsEarned: wallet?.totalEarned || 0,
                successfulReferrals: referralCount,
                postsCount: viewedProfile.postsCount || 0,
                likesReceived: viewedProfile.likesCount || 0,
              },
              tiers
            );
            return (
              <div
                onClick={(e) => e.stopPropagation()}
                className="animate-modal-pop vr-shadow-modal w-full max-w-2xl overflow-hidden rounded-3xl border border-[#244438] bg-[#12221B]/90"
              >
                <div className="flex items-center justify-between border-b border-[#244438] bg-[#064E3B] px-5 py-4 text-white">
                  <div className="flex items-center gap-3">
                    <TierBadge tier={evaluated.current.id} tierConfigs={tiers} size="lg" interactive={false} />
                    <div>
                      <h3 className="font-display text-base font-bold">{evaluated.current.name}</h3>
                      <p className="text-xs text-[#D8EAE0]">
                        {evaluated.next
                          ? `${evaluated.progressPct}% toward ${evaluated.next.name}`
                          : 'Highest tier unlocked'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTierModalOpen(false)}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="max-h-[75vh] overflow-y-auto p-5">
                  <TierProgressionLine evaluated={evaluated} tierConfigs={tiers} compact />
                  {evaluated.next && (
                    <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      {[
                        { label: 'Coins Earned', need: evaluated.nextDeficits.coins, met: evaluated.requirementsMet.coins },
                        { label: 'Referrals', need: evaluated.nextDeficits.referrals, met: evaluated.requirementsMet.referrals },
                        { label: 'Posts', need: evaluated.nextDeficits.posts, met: evaluated.requirementsMet.posts },
                        { label: 'Likes', need: evaluated.nextDeficits.likes, met: evaluated.requirementsMet.likes },
                      ].map((req) => (
                        <div
                          key={req.label}
                          className={`rounded-xl border p-3 text-center ${
                            req.met
                              ? 'border-[#10B981]/40 bg-[#172B23] text-[#F8FAFC]'
                              : 'border-[#244438] bg-[#0B1411] text-[#CBD5E1]'
                          }`}
                        >
                          <p className="text-[10.5px] font-semibold uppercase tracking-wide">{req.label}</p>
                          <p className="mt-1 font-mono text-xs font-bold tabular-nums">
                            {req.met ? 'Complete' : `${req.need.toLocaleString()} left`}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-5 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setTierModalOpen(false);
                        onNavigateWallet();
                      }}
                      className="min-h-[38px] rounded-full bg-[#064E3B] px-5 text-xs font-semibold text-white hover:bg-[#064E3B]"
                    >
                      Open Rewards Hub
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </ModalPortal>
      )}

      <PostEditModal
        open={Boolean(editPost)}
        onClose={() => setEditPost(null)}
        post={editPost}
        onSave={handleSaveEditedPost}
      />

      <TipCreatorModal
        open={Boolean(tipPost)}
        onClose={() => setTipPost(null)}
        post={tipPost}
        onOpenAuth={onOpenAuth}
        onOpenRewards={onNavigateWallet}
        onTipped={(res) => {
          setPosts((prev) =>
            prev.map((p) =>
              p.id === res.postId
                ? { ...p, tipsCount: res.tipsCount, tipsTotalCoins: res.tipsTotalCoins }
                : p
            )
          );
          setSelectedPost((prev) =>
            prev && prev.id === res.postId
              ? { ...prev, tipsCount: res.tipsCount, tipsTotalCoins: res.tipsTotalCoins }
              : prev
          );
          showToast(`Sent ${res.amount} coins!`, 'success');
        }}
      />

      <ConfirmDeleteModal
        open={Boolean(deletingPost)}
        onClose={() => setDeletingPost(null)}
        onConfirm={handleConfirmDeletePost}
        busy={deleteBusy}
        title="Delete this post?"
        description="This permanently removes your post and media from VeloReels."
      />

      {/* Advanced Profile Editor Modal with Real Image Upload & Crop */}
      {editOpen && ownProfile && (
        <ProfileEditorModal
          profile={ownProfile}
          onClose={() => setEditOpen(false)}
          onSaved={handleProfileSaved}
        />
      )}

      <ProfileCustomizationModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        onSaved={() => setReloadTick((t) => t + 1)}
      />

      <CloseFriendsModal
        open={closeFriendsOpen}
        onClose={() => setCloseFriendsOpen(false)}
      />

      <SettingsSecurityModal
        open={securityOpen}
        onClose={() => setSecurityOpen(false)}
      />

      {!isViewingSelf && viewedProfile && (
        <VirtualGiftsModal
          open={giftModalOpen}
          onClose={() => setGiftModalOpen(false)}
          recipientUid={viewedProfile.uid}
          recipientUsername={viewedProfile.username}
          availableCoins={wallet?.availableCoins || 0}
        />
      )}
    </div>
  );
}
