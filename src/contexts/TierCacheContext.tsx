import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { getPublicProfile, getTierConfigs, listUserBadges } from '../lib/db.ts';
import {
  DEFAULT_TIERS,
  type MembershipTierId,
  type TierDefinition,
} from '../lib/tiers.ts';
import type { UserBadgeRecord } from '../types.ts';

interface TierCacheContextValue {
  tiers: TierDefinition[];
  reloadTiers: () => Promise<void>;
  getUserTier: (uid: string) => MembershipTierId;
  getUserBadges: (uid: string) => UserBadgeRecord[];
  primeUser: (uid: string, tier?: MembershipTierId) => void;
  refreshUserBadges: (uid: string) => Promise<void>;
}

const TierCacheContext = createContext<TierCacheContextValue | null>(null);

export function TierCacheProvider({ children }: { children: ReactNode }) {
  const [tiers, setTiers] = useState<TierDefinition[]>(DEFAULT_TIERS);
  const [tierMap, setTierMap] = useState<Record<string, MembershipTierId>>({});
  const [badgeMap, setBadgeMap] = useState<Record<string, UserBadgeRecord[]>>({});
  const [inFlight, setInFlight] = useState<Set<string>>(() => new Set());

  const reloadTiers = useCallback(async () => {
    const loaded = await getTierConfigs();
    setTiers(loaded);
  }, []);

  useEffect(() => {
    void reloadTiers();
  }, [reloadTiers]);

  const primeUser = useCallback(
    (uid: string, tier?: MembershipTierId) => {
      if (!uid) return;
      if (tier) {
        setTierMap((prev) => (prev[uid] === tier ? prev : { ...prev, [uid]: tier }));
        return;
      }
      if (tierMap[uid] || inFlight.has(uid)) return;
      setInFlight((prev) => new Set(prev).add(uid));
      void getPublicProfile(uid)
        .then((p) => {
          const resolved: MembershipTierId = (p?.activeTier as MembershipTierId) || 'bronze';
          setTierMap((prev) => ({ ...prev, [uid]: resolved }));
        })
        .catch(() => undefined)
        .finally(() => {
          setInFlight((prev) => {
            const next = new Set(prev);
            next.delete(uid);
            return next;
          });
        });
    },
    [tierMap, inFlight]
  );

  const getUserTier = useCallback(
    (uid: string): MembershipTierId => {
      if (!uid) return 'bronze';
      return tierMap[uid] || 'bronze';
    },
    [tierMap]
  );

  const refreshUserBadges = useCallback(async (uid: string) => {
    if (!uid) return;
    const list = await listUserBadges(uid);
    setBadgeMap((prev) => ({ ...prev, [uid]: list }));
  }, []);

  const getUserBadges = useCallback(
    (uid: string): UserBadgeRecord[] => {
      if (!uid) return [];
      return badgeMap[uid] || [];
    },
    [badgeMap]
  );

  return (
    <TierCacheContext.Provider
      value={{
        tiers,
        reloadTiers,
        getUserTier,
        getUserBadges,
        primeUser,
        refreshUserBadges,
      }}
    >
      {children}
    </TierCacheContext.Provider>
  );
}

export function useTierCache() {
  const ctx = useContext(TierCacheContext);
  if (!ctx) {
    return {
      tiers: DEFAULT_TIERS,
      reloadTiers: async () => undefined,
      getUserTier: () => 'bronze' as MembershipTierId,
      getUserBadges: () => [] as UserBadgeRecord[],
      primeUser: () => undefined,
      refreshUserBadges: async () => undefined,
    };
  }
  return ctx;
}
