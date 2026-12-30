import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  MoreHorizontal,
  Film,
  Image as ImageIcon,
  Bookmark,
  FolderOpen,
  Lock,
  UserPlus,
  UserCheck,
  Edit3,
  Copy,
  Check,
  Coins,
  X,
  Play,
  Share2,
  LogOut,
  MessageSquare,
  Camera,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useStories } from '../contexts/StoriesContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';
import {
  getPublicProfile,
  listFollowingIds,
  listSavedPostIds,
  listSavedPosts,
  listUserPosts,
  toggleFollow,
  toggleSavePost,
} from '../lib/db.ts';
import { formatCompactNumber, FILTER_PRESETS } from '../lib/validation.ts';
import type { Post, PublicProfile } from '../types.ts';
import { Avatar } from './Avatar.tsx';
import { ProfileEditorModal } from './ProfileEditorModal.tsx';

interface ProfileViewProps {
  targetUid?: string | null;
  onBack?: () => void;
  onOpenAuth: () => void;
  onNavigateWallet: () => void;
  onMessageCreator?: (uid: string) => void;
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
  onProfileUpdated,
}: ProfileViewProps) {
  const { profile: ownProfile, wallet, refreshProfile, logout } = useAuth();
  const { getUserStoryState, openStoryViewer } = useStories();
  const { showToast } = useToast();

  const isViewingSelf = !targetUid || targetUid === ownProfile?.uid;
  const [viewedProfile, setViewedProfile] = useState<PublicProfile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [savedPosts, setSavedPosts] = useState<Post[]>([]);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState<ProfileTab>('videos');
  const [openCollectionId, setOpenCollectionId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFollowing, setIsFollowing] = useState(false);

  // Menus & Modals
  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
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
        setLoading(false);
        return;
      }
      setLoading(true);
      setOpenCollectionId(null);
      try {
        const [p, userPosts, following, saved, viewerSavedIds] = await Promise.all([
          isViewingSelf && ownProfile ? Promise.resolve(ownProfile) : getPublicProfile(uid),
          listUserPosts(uid, 48),
          ownProfile && !isViewingSelf
            ? listFollowingIds(ownProfile.uid)
            : Promise.resolve(new Set<string>()),
          isViewingSelf && ownProfile ? listSavedPosts(ownProfile.uid) : Promise.resolve([]),
          ownProfile ? listSavedPostIds(ownProfile.uid) : Promise.resolve(new Set<string>()),
        ]);
        if (!active) return;
        setViewedProfile(p);
        setPosts(isViewingSelf ? userPosts : userPosts.filter((x) => x.moderationStatus === 'approved'));
        setSavedPosts(saved);
        setSavedIds(viewerSavedIds);
        setIsFollowing(following.has(uid));
      } catch {
        // non-fatal
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [targetUid, ownProfile, isViewingSelf]);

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
    () => posts.filter((p) => p.mediaType === 'reel'),
    [posts]
  );

  const photoPosts = useMemo(
    () => posts.filter((p) => p.mediaType !== 'reel'),
    [posts]
  );

  const filteredSaved = savedPosts;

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

  const handleCopyProfileLink = async () => {
    if (!viewedProfile) return;
    const url = `${window.location.origin}/?creator=${viewedProfile.username}`;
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
        <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border border-[#DCE5DF] bg-white">
          <Avatar name="Creator" size="lg" />
        </div>
        <h1 className="mt-6 font-display text-2xl font-bold tracking-tight text-[#123C32]">
          Your creator profile
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#68756E]">
          Sign in to manage your profile, view uploaded reels and saved bookmarks, and track your coin balance.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-6 min-h-[44px] rounded-full bg-[#123C32] px-7 text-sm font-semibold text-white transition-colors hover:bg-[#164B3D]"
        >
          Sign in with Google
        </button>
      </div>
    );
  }

  if (loading || !viewedProfile) {
    return (
      <div className="mx-auto max-w-3xl">
        <div className="cover-diagonal-pattern h-44 w-full animate-pulse sm:h-52" />
        <div className="flex flex-col items-center px-6 pb-10">
          <div className="-mt-14 h-28 w-28 animate-pulse rounded-full border-4 border-[#F5F7F5] bg-[#EAF2ED]" />
          <div className="mt-4 h-6 w-40 animate-pulse rounded bg-[#EAF2ED]" />
          <div className="mt-2 h-4 w-24 animate-pulse rounded bg-[#EAF2ED]" />
        </div>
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
    <div className="animate-view-in mx-auto min-h-screen max-w-3xl bg-[#F5F7F5] pb-16">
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
            className="absolute bottom-3 right-4 z-10 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#DCE5DF]/80 bg-white/90 px-3 text-[11px] font-semibold text-[#123C32] shadow-sm transition-colors hover:bg-white"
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
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE5DF]/80 bg-white/90 text-[#123C32] shadow-sm backdrop-blur-xs transition-colors hover:bg-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label="Profile options"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE5DF]/80 bg-white/90 text-[#123C32] shadow-sm backdrop-blur-xs transition-colors hover:bg-white"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="animate-view-in absolute right-0 top-12 z-30 w-48 overflow-hidden rounded-xl border border-[#DCE5DF] bg-white py-1 text-left text-xs text-[#17251F] shadow-xl">
                <button
                  type="button"
                  onClick={() => void handleCopyProfileLink()}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#EAF2ED]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5 text-[#26845F]" /> : <Copy className="h-3.5 w-3.5 text-[#68756E]" />}
                  Copy profile link
                </button>
                {isViewingSelf && (
                  <>
                    <button
                      type="button"
                      onClick={openEdit}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#EAF2ED]"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#68756E]" />
                      Edit profile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateWallet();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 hover:bg-[#EAF2ED]"
                    >
                      <Coins className="h-3.5 w-3.5 text-[#B89446]" />
                      Rewards & coins
                    </button>
                    <div className="my-1 border-t border-[#DCE5DF]" />
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void logout();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-[#C94A4A] hover:bg-[#C94A4A]/5"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign out
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Centered Editorial Profile Header */}
      <header className="px-5 text-center sm:px-8">
        {/* Followers (left) — Centered Overlapping Avatar — Posts (right) */}
        <div className="mx-auto grid max-w-md grid-cols-3 items-end gap-2">
          <div className="pb-2 text-center">
            <p className="font-mono text-lg font-bold tabular-nums text-[#123C32] sm:text-xl">
              {formatCompactNumber(viewedProfile.followersCount)}
            </p>
            <p className="text-xs text-[#68756E]">Followers</p>
          </div>

          <div className="flex justify-center">
            {isViewingSelf ? (
              <div className="group relative z-10 -mt-14">
                <button
                  type="button"
                  onClick={() =>
                    avatarStoryState !== 'none'
                      ? openStoryViewer(viewedProfile.uid)
                      : openEdit()
                  }
                  aria-label={avatarStoryState !== 'none' ? 'View your story' : 'Change profile photo'}
                  className="rounded-full focus:outline-none focus:ring-2 focus:ring-[#26845F]/40"
                >
                  <Avatar
                    src={viewedProfile.avatarUrl}
                    name={viewedProfile.displayName}
                    size="xl"
                    storyRing={avatarStoryState}
                    className={`h-28 w-28 ${
                      avatarStoryState === 'none'
                        ? 'border-4 border-[#F5F7F5] ring-2 ring-[#D6B76A]/45'
                        : 'ring-4 ring-[#F5F7F5]'
                    } transition-opacity group-hover:opacity-95`}
                  />
                </button>
                <button
                  type="button"
                  onClick={openEdit}
                  aria-label="Change profile photo"
                  className="absolute bottom-1 right-1 flex h-7 w-7 items-center justify-center rounded-full border border-[#DCE5DF] bg-white text-[#123C32] shadow-sm transition-transform hover:scale-105"
                >
                  <Camera className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : avatarStoryState !== 'none' ? (
              <button
                type="button"
                onClick={() => openStoryViewer(viewedProfile.uid)}
                aria-label={`View ${viewedProfile.displayName}'s story`}
                className="relative z-10 -mt-14 rounded-full focus:outline-none focus:ring-2 focus:ring-[#26845F]/40"
              >
                <Avatar
                  src={viewedProfile.avatarUrl}
                  name={viewedProfile.displayName}
                  size="xl"
                  storyRing={avatarStoryState}
                  className="h-28 w-28 ring-4 ring-[#F5F7F5]"
                />
              </button>
            ) : (
              <Avatar
                src={viewedProfile.avatarUrl}
                name={viewedProfile.displayName}
                size="xl"
                className="relative z-10 -mt-14 h-28 w-28 border-4 border-[#F5F7F5] ring-2 ring-[#D6B76A]/45"
              />
            )}
          </div>

          <div className="pb-2 text-center">
            <p className="font-mono text-lg font-bold tabular-nums text-[#123C32] sm:text-xl">
              {formatCompactNumber(viewedProfile.postsCount)}
            </p>
            <p className="text-xs text-[#68756E]">Posts</p>
          </div>
        </div>

        {/* Display Name, Handle, Bio */}
        <div className="mt-4">
          <div className="flex items-center justify-center gap-1.5">
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#123C32]">
              {viewedProfile.displayName}
            </h1>
            {viewedProfile.isPrivate && (
              <Lock className="h-3.5 w-3.5 text-[#68756E]" aria-label="Private account" />
            )}
          </div>
          <p className="mt-0.5 text-sm text-[#68756E]">
            @{viewedProfile.username}
          </p>

          {viewedProfile.bio && (
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#17251F]/80">
              {viewedProfile.bio}
            </p>
          )}

          {/* Secondary quiet inline stats */}
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[#68756E]">
            <span>
              <strong className="font-mono font-semibold tabular-nums text-[#123C32]">
                {formatCompactNumber(viewedProfile.followingCount)}
              </strong>{' '}
              Following
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="font-mono font-semibold tabular-nums text-[#123C32]">
                {formatCompactNumber(viewedProfile.likesCount)}
              </strong>{' '}
              Likes
            </span>
            {isViewingSelf && wallet && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onNavigateWallet}
                  className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-[#9A782C] hover:underline"
                >
                  <Coins className="h-3 w-3" />
                  {formatCompactNumber(wallet.availableCoins)} coins
                </button>
              </>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          {isViewingSelf ? (
            <>
              <button
                type="button"
                onClick={openEdit}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-full bg-[#123C32] px-6 text-xs font-semibold text-white transition-colors hover:bg-[#164B3D]"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Profile
              </button>
              <button
                type="button"
                onClick={onNavigateWallet}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#D6B76A]/65 bg-[#F5F0E4] px-5 text-xs font-semibold text-[#8E6D28] transition-colors hover:border-[#B89446]"
              >
                <Coins className="h-3.5 w-3.5" />
                Rewards
              </button>
              <button
                type="button"
                onClick={() => void handleCopyProfileLink()}
                aria-label="Share profile link"
                className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[#DCE5DF] bg-white text-[#1769E8] transition-colors hover:bg-[#EAF1FF]"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-[#26845F]" /> : <Share2 className="h-3.5 w-3.5" />}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleFollowToggle()}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border px-6 text-xs font-semibold transition-colors ${
 isFollowing
 ? 'border-[#C3D4CA] bg-[#EAF2ED] text-[#123C32]'
 : 'border-[#123C32] bg-[#123C32] text-white hover:bg-[#164B3D]'
 }`}
              >
                {isFollowing ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                {isFollowing ? 'Following' : 'Follow'}
              </button>
              <button
                type="button"
                onClick={handleMessageCreator}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-full border border-[#1769E8]/30 bg-[#EAF1FF] px-5 text-xs font-semibold text-[#1769E8] transition-colors hover:bg-[#DCE9FF]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Message
              </button>
              <button
                type="button"
                onClick={() => void handleCopyProfileLink()}
                aria-label="Copy profile link"
                className="flex h-[40px] w-[40px] items-center justify-center rounded-full border border-[#DCE5DF] bg-white text-[#68756E] transition-colors hover:bg-[#EAF2ED] hover:text-[#123C32]"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-[#26845F]" /> : <MoreHorizontal className="h-4 w-4" />}
              </button>
            </>
          )}
        </div>
      </header>

      {/* Respect Private Account Permissions for Other Visitors */}
      {!isViewingSelf && viewedProfile.isPrivate ? (
        <section className="vr-shadow mx-5 mt-8 rounded-2xl border border-[#DCE5DF] bg-white px-6 py-16 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#DCE5DF] bg-[#EAF2ED]">
            <Lock className="h-5 w-5 text-[#123C32]" />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-[#123C32]">
            This account is private
          </h2>
          <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-[#68756E]">
            @{viewedProfile.username} has chosen to keep their posts, videos, and collections private.
          </p>
        </section>
      ) : (
        <>
          {/* Horizontal Content Navigation Tabs */}
          <nav
            aria-label="Profile content tabs"
            className="no-scrollbar mt-6 flex items-center justify-start gap-6 overflow-x-auto border-b border-[#DCE5DF] px-5 sm:justify-center sm:gap-10"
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
 ? 'text-[#1769E8] font-semibold'
 : 'text-[#68756E] hover:text-[#123C32]'
 }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-t-full bg-[#1769E8]" />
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
              <FolderOpen className="mx-auto h-6 w-6 text-[#68756E]" />
              <p className="mt-3 text-sm font-semibold text-[#123C32]">
                No collections yet
              </p>
              <p className="mt-1 text-xs text-[#68756E]">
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
                  className="vr-shadow group overflow-hidden rounded-xl border border-[#DCE5DF] bg-white text-left transition-colors hover:border-[#26845F]/50"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#123C32]">
                    {col.coverUrl ? (
                      <img
                        src={col.coverUrl}
                        alt={col.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="cover-diagonal-pattern flex h-full w-full items-center justify-center">
                        <FolderOpen className="h-6 w-6 text-[#B89446]" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0B1A16]/75 via-transparent to-transparent" />
                  </div>
                  <div className="px-3.5 py-2.5">
                    <p className="truncate text-sm font-semibold text-[#123C32]">
                      {col.title}
                    </p>
                    <p className="font-mono text-xs tabular-nums text-[#68756E]">
                      {col.posts.length} {col.posts.length === 1 ? 'item' : 'items'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : (
          <>
            {activeTab === 'collections' && activeCollection && (
              <div className="mb-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setOpenCollectionId(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1769E8] hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  All collections
                </button>
                <span className="text-xs font-semibold text-[#123C32]">
                  {activeCollection.title}
                </span>
              </div>
            )}

            {displayedPosts.length === 0 ? (
              <div className="py-16 text-center">
                <p className="text-sm font-semibold text-[#123C32]">
                  {activeTab === 'saved'
                    ? 'No saved posts yet'
                    : activeTab === 'videos'
                    ? 'No videos uploaded yet'
                    : 'No photos uploaded yet'}
                </p>
                <p className="mt-1 text-xs text-[#68756E]">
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
                    className="group relative aspect-[3/4] overflow-hidden rounded-lg bg-[#123C32] text-left sm:rounded-xl"
                  >
                    {post.thumbnailUrl || post.mediaType !== 'reel' ? (
                      <img
                        src={post.thumbnailUrl || post.mediaUrl}
                        alt={post.caption || 'Post'}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        style={{ filter: FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none' }}
                      />
                    ) : (
                      <video
                        src={post.mediaUrl}
                        muted
                        playsInline
                        className="h-full w-full object-cover"
                        style={{ filter: FILTER_PRESETS[post.filterPreset]?.cssFilter || 'none' }}
                      />
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 to-transparent" />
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
                        <span className="text-[10px] capitalize text-[#D6B76A]">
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
            className="animate-view-in relative w-full max-w-md overflow-hidden rounded-2xl border border-[#DCE5DF] bg-white shadow-2xl"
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
            <div className="aspect-[9/16] max-h-[65vh] w-full bg-[#0B1A16]">
              {selectedPost.mediaType === 'reel' ? (
                <video
                  src={selectedPost.mediaUrl}
                  controls
                  autoPlay
                  playsInline
                  className="h-full w-full object-contain"
                  style={{ filter: FILTER_PRESETS[selectedPost.filterPreset]?.cssFilter || 'none' }}
                />
              ) : (
                <img
                  src={selectedPost.mediaUrl}
                  alt={selectedPost.caption || 'Post'}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                  style={{ filter: FILTER_PRESETS[selectedPost.filterPreset]?.cssFilter || 'none' }}
                />
              )}
            </div>
            <div className="flex items-start justify-between gap-4 p-4 text-[#17251F]">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[#123C32]">@{selectedPost.authorUsername}</p>
                {selectedPost.caption && (
                  <p className="mt-1 text-xs leading-relaxed text-[#68756E]">{selectedPost.caption}</p>
                )}
                <p className="mt-2 font-mono text-[11px] tabular-nums text-[#84928B]">
                  {formatCompactNumber(selectedPost.viewsCount)} views · {formatCompactNumber(selectedPost.likesCount)} likes
                  {isViewingSelf ? ` · ${selectedPost.moderationStatus}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleSaveInModal(selectedPost)}
                aria-label={savedIds.has(selectedPost.id) ? 'Remove bookmark' : 'Save post'}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#DCE5DF] text-[#1769E8] transition-colors hover:bg-[#EAF1FF]"
              >
                <Bookmark
                  className={`h-4 w-4 ${
 savedIds.has(selectedPost.id) ? 'fill-[#B89446] text-[#B89446]' : ''
 }`}
                />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Advanced Profile Editor Modal with Real Image Upload & Crop */}
      {editOpen && ownProfile && (
        <ProfileEditorModal
          profile={ownProfile}
          onClose={() => setEditOpen(false)}
          onSaved={handleProfileSaved}
        />
      )}
    </div>
  );
}
