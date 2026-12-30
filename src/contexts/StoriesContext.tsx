import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  recordStoryView,
  subscribeActiveStories,
  subscribeViewerStoryViews,
} from '../lib/db.ts';
import { fetchServerTimeMs } from '../lib/username.ts';
import type { Story } from '../types.ts';
import { useAuth } from './AuthContext.tsx';

export type StoryRingState = 'none' | 'unviewed' | 'viewed';

const GUEST_VIEWED_KEY = 'veloreels_viewed_stories_guest_v2';

function loadGuestViewed(): Set<string> {
  try {
    const raw = localStorage.getItem(GUEST_VIEWED_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveGuestViewed(ids: Set<string>) {
  try {
    localStorage.setItem(GUEST_VIEWED_KEY, JSON.stringify(Array.from(ids).slice(-200)));
  } catch {
    // ignore storage errors
  }
}

export interface CreatorStoryGroup {
  authorUid: string;
  authorUsername: string;
  authorDisplayName: string;
  authorAvatarUrl: string;
  stories: Story[];
  hasUnviewed: boolean;
  latestCreatedAt: unknown;
}

interface StoriesContextValue {
  stories: Story[];
  groups: CreatorStoryGroup[];
  loading: boolean;
  viewedIds: Set<string>;
  getUserStoryState: (uid?: string | null) => StoryRingState;
  getUserStories: (uid?: string | null) => Story[];
  markStorySeen: (story: Story) => void;
  prependStory: (story: Story) => void;
  removeStory: (storyId: string) => void;
  viewerGroupUid: string | null;
  openStoryViewer: (authorUid: string) => void;
  closeStoryViewer: () => void;
}

const StoriesContext = createContext<StoriesContextValue | null>(null);

export function StoriesProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const [stories, setStories] = useState<Story[]>([]);
  const [loading, setLoading] = useState(true);
  const [serverViewedIds, setServerViewedIds] = useState<Set<string>>(new Set());
  const [localViewedIds, setLocalViewedIds] = useState<Set<string>>(() => loadGuestViewed());
  const [viewerGroupUid, setViewerGroupUid] = useState<string | null>(null);

  // Real-time subscription to active non-expired stories (synced to server clock)
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    void (async () => {
      const { serverNowMs } = await fetchServerTimeMs();
      if (!active) return;
      unsubscribe = subscribeActiveStories(
        serverNowMs,
        (next) => {
          if (!active) return;
          setStories(next);
          setLoading(false);
        },
        () => {
          if (active) setLoading(false);
        }
      );
    })();

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  // Real-time subscription to the authenticated viewer's storyViews history
  useEffect(() => {
    if (!profile?.uid) {
      setServerViewedIds(new Set());
      return;
    }
    const unsub = subscribeViewerStoryViews(profile.uid, (ids) => {
      setServerViewedIds(ids);
    });
    return () => unsub();
  }, [profile?.uid]);

  const viewedIds = useMemo(() => {
    if (profile?.uid) {
      return new Set<string>([...serverViewedIds, ...localViewedIds]);
    }
    return localViewedIds;
  }, [profile?.uid, serverViewedIds, localViewedIds]);

  const groups = useMemo<CreatorStoryGroup[]>(() => {
    const map = new Map<string, CreatorStoryGroup>();
    for (const s of stories) {
      const existing = map.get(s.authorUid);
      const isSeen = viewedIds.has(s.id);
      if (existing) {
        existing.stories.push(s);
        if (!isSeen) existing.hasUnviewed = true;
      } else {
        map.set(s.authorUid, {
          authorUid: s.authorUid,
          authorUsername: s.authorUsername,
          authorDisplayName: s.authorDisplayName,
          authorAvatarUrl: s.authorAvatarUrl,
          stories: [s],
          hasUnviewed: !isSeen,
          latestCreatedAt: s.createdAt,
        });
      }
    }

    // Order each creator's stories chronologically oldest -> newest when playing
    for (const group of map.values()) {
      group.stories.reverse();
    }

    // Sort: current user first (if active), then unviewed groups, then viewed groups
    return Array.from(map.values()).sort((a, b) => {
      if (profile?.uid) {
        if (a.authorUid === profile.uid && b.authorUid !== profile.uid) return -1;
        if (b.authorUid === profile.uid && a.authorUid !== profile.uid) return 1;
      }
      if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
      return 0;
    });
  }, [stories, viewedIds, profile?.uid]);

  const getUserStories = useCallback(
    (uid?: string | null): Story[] => {
      if (!uid) return [];
      return groups.find((g) => g.authorUid === uid)?.stories || [];
    },
    [groups]
  );

  const getUserStoryState = useCallback(
    (uid?: string | null): StoryRingState => {
      if (!uid) return 'none';
      const group = groups.find((g) => g.authorUid === uid);
      if (!group || group.stories.length === 0) return 'none';
      return group.hasUnviewed ? 'unviewed' : 'viewed';
    },
    [groups]
  );

  const markStorySeen = useCallback(
    (story: Story) => {
      setLocalViewedIds((prev) => {
        if (prev.has(story.id)) return prev;
        const next = new Set(prev);
        next.add(story.id);
        saveGuestViewed(next);
        return next;
      });
      if (profile && story.authorUid !== profile.uid) {
        void recordStoryView(story, profile);
      }
    },
    [profile]
  );

  const prependStory = useCallback((story: Story) => {
    setStories((prev) => {
      if (prev.some((s) => s.id === story.id)) return prev;
      return [story, ...prev];
    });
  }, []);

  const removeStory = useCallback((storyId: string) => {
    setStories((prev) => prev.filter((s) => s.id !== storyId));
  }, []);

  const openStoryViewer = useCallback((authorUid: string) => {
    setViewerGroupUid(authorUid);
  }, []);

  const closeStoryViewer = useCallback(() => {
    setViewerGroupUid(null);
  }, []);

  return (
    <StoriesContext.Provider
      value={{
        stories,
        groups,
        loading,
        viewedIds,
        getUserStoryState,
        getUserStories,
        markStorySeen,
        prependStory,
        removeStory,
        viewerGroupUid,
        openStoryViewer,
        closeStoryViewer,
      }}
    >
      {children}
    </StoriesContext.Provider>
  );
}

export function useStories() {
  const ctx = useContext(StoriesContext);
  if (!ctx) throw new Error('useStories must be used inside StoriesProvider');
  return ctx;
}
