import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase.ts';
import {
  ensureUserProvisioned,
  getPublicProfile,
  getTierConfigs,
  getUserRoles,
  getWallet,
  listMyReferrals,
  listPendingReferralRewards,
  listUserTierUpgrades,
  markTierUpgradeSeen,
  recordTierUpgradeIfEligible,
} from '../lib/db.ts';
import { evaluateUserTier, getTierIndex, type MembershipTierId } from '../lib/tiers.ts';
import type {
  PendingReferralReward,
  PrivateUser,
  PublicProfile,
  TierUpgradeRecord,
  Wallet,
} from '../types.ts';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: PublicProfile | null;
  privateUser: PrivateUser | null;
  wallet: Wallet | null;
  isAdmin: boolean;
  isModerator: boolean;
  isSuperAdmin: boolean;
  authReady: boolean;
  signingIn: boolean;
  isNewAccount: boolean;
  pendingReferralRewards: PendingReferralReward[];
  unseenTierUpgrade: TierUpgradeRecord | null;
  dismissNewAccountSetup: () => void;
  dismissUnseenTierUpgrade: () => Promise<void>;
  refreshGamification: () => Promise<void>;
  signInWithGoogle: (referralCode?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const REF_CODE_KEY = 'veloreels_pending_ref';
const REF_SRC_KEY = 'veloreels_pending_ref_src';

function readStoredRef(): { code?: string; source?: string } {
  try {
    const code = localStorage.getItem(REF_CODE_KEY) || sessionStorage.getItem(REF_CODE_KEY) || undefined;
    const source = localStorage.getItem(REF_SRC_KEY) || sessionStorage.getItem(REF_SRC_KEY) || undefined;
    return { code, source };
  } catch {
    return {};
  }
}

function storeRef(code: string, source?: string) {
  const cleanCode = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
  if (!cleanCode) return;
  try {
    localStorage.setItem(REF_CODE_KEY, cleanCode);
    if (source) {
      localStorage.setItem(
        REF_SRC_KEY,
        source.trim().toLowerCase().replace(/[^a-z0-9_\-]/g, '').slice(0, 64)
      );
    }
  } catch {
    // ignore storage errors
  }
}

function clearStoredRef() {
  try {
    localStorage.removeItem(REF_CODE_KEY);
    localStorage.removeItem(REF_SRC_KEY);
    sessionStorage.removeItem(REF_CODE_KEY);
    sessionStorage.removeItem(REF_SRC_KEY);
  } catch {
    // ignore
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [privateUser, setPrivateUser] = useState<PrivateUser | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [pendingReferralRewards, setPendingReferralRewards] = useState<PendingReferralReward[]>([]);
  const [unseenTierUpgrade, setUnseenTierUpgrade] = useState<TierUpgradeRecord | null>(null);
  const syncingUidRef = useRef<string | null>(null);

  const dismissNewAccountSetup = useCallback(() => {
    setIsNewAccount(false);
  }, []);

  const checkGamification = useCallback(
    async (uid: string, activeProfile: PublicProfile, activeWallet: Wallet) => {
      try {
        const [pendingRefs, myRefs, tierDefs, upgrades] = await Promise.all([
          listPendingReferralRewards(uid),
          listMyReferrals(uid).catch(() => []),
          getTierConfigs(),
          listUserTierUpgrades(uid),
        ]);
        setPendingReferralRewards(pendingRefs);

        // Compute real qualified referrals count
        const qualifiedReferrals = myRefs.filter(
          (r) => r.status === 'eligible' || r.status === 'rewarded'
        ).length;

        const { current: currentTier } = evaluateUserTier(
          {
            totalCoinsEarned: activeWallet.totalEarned || 0,
            successfulReferrals: qualifiedReferrals,
            postsCount: activeProfile.postsCount || 0,
            likesReceived: activeProfile.likesCount || 0,
          },
          tierDefs
        );

        const storedTier = (activeProfile.activeTier as MembershipTierId) || 'bronze';
        const storedIdx = getTierIndex(storedTier);
        const earnedIdx = getTierIndex(currentTier.id);

        if (earnedIdx > storedIdx) {
          const created = await recordTierUpgradeIfEligible(
            uid,
            storedTier,
            currentTier.id,
            tierDefs
          );
          if (created) {
            setUnseenTierUpgrade(created);
            setProfile((prev) => (prev ? { ...prev, activeTier: currentTier.id } : prev));
            const w = await getWallet(uid);
            if (w) setWallet(w);
            return;
          }
        }

        const unseen = upgrades.find((u) => !u.seen) || null;
        setUnseenTierUpgrade(unseen);
      } catch {
        // non-fatal background sync
      }
    },
    []
  );

  const syncUser = useCallback(
    async (user: User | null, pendingReferral?: string) => {
      if (!user) {
        setProfile(null);
        setPrivateUser(null);
        setWallet(null);
        setIsAdmin(false);
        setIsModerator(false);
        setIsSuperAdmin(false);
        setIsNewAccount(false);
        setPendingReferralRewards([]);
        setUnseenTierUpgrade(null);
        return;
      }

      if (syncingUidRef.current === user.uid) return;
      syncingUidRef.current = user.uid;
      try {
        const stored = readStoredRef();
        const refCode = pendingReferral || stored.code;
        const refSource = stored.source || 'direct_link';

        const data = await ensureUserProvisioned(user, refCode, refSource);
        setProfile(data.profile);
        setPrivateUser(data.privateUser);
        setWallet(data.wallet);
        if (data.isNew) {
          setIsNewAccount(true);
        }
        const roles = await getUserRoles(user.uid, user.email, user.emailVerified);
        setIsAdmin(roles.isAdmin);
        setIsModerator(roles.isModerator);
        setIsSuperAdmin(roles.isSuperAdmin);
        if (refCode) {
          clearStoredRef();
        }
        void checkGamification(user.uid, data.profile, data.wallet);
      } catch (err) {
        console.error('Failed to sync user account:', err);
      } finally {
        if (syncingUidRef.current === user.uid) syncingUidRef.current = null;
      }
    },
    [checkGamification]
  );

  useEffect(() => {
    // Capture referral query parameter and platform source if user arrived via invite link
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get('ref');
    const srcParam = params.get('src') || params.get('utm_source') || undefined;
    if (refParam) {
      storeRef(refParam, srcParam);
    }

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      await syncUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, [syncUser]);

  const signInWithGoogle = useCallback(
    async (referralCode?: string) => {
      setSigningIn(true);
      try {
        if (referralCode) {
          storeRef(referralCode, 'manual_code');
        }
        const cred = await signInWithPopup(auth, googleProvider);
        setFirebaseUser(cred.user);
        await syncUser(cred.user, referralCode);
      } finally {
        setSigningIn(false);
      }
    },
    [syncUser]
  );

  const logout = useCallback(async () => {
    await signOut(auth);
    setFirebaseUser(null);
    setProfile(null);
    setPrivateUser(null);
    setWallet(null);
    setIsAdmin(false);
    setIsModerator(false);
    setIsSuperAdmin(false);
    setPendingReferralRewards([]);
    setUnseenTierUpgrade(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!firebaseUser) return;
    const p = await getPublicProfile(firebaseUser.uid);
    if (p) setProfile(p);
  }, [firebaseUser]);

  const refreshWallet = useCallback(async () => {
    if (!firebaseUser) return;
    const w = await getWallet(firebaseUser.uid);
    if (w) setWallet(w);
  }, [firebaseUser]);

  const refreshGamification = useCallback(async () => {
    if (!firebaseUser) return;
    const [p, w] = await Promise.all([
      getPublicProfile(firebaseUser.uid),
      getWallet(firebaseUser.uid),
    ]);
    if (p) setProfile(p);
    if (w) setWallet(w);
    if (p && w) {
      await checkGamification(firebaseUser.uid, p, w);
    }
  }, [firebaseUser, checkGamification]);

  const dismissUnseenTierUpgrade = useCallback(async () => {
    if (!unseenTierUpgrade) return;
    const id = unseenTierUpgrade.id;
    setUnseenTierUpgrade(null);
    await markTierUpgradeSeen(id);
  }, [unseenTierUpgrade]);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        privateUser,
        wallet,
        isAdmin,
        isModerator,
        isSuperAdmin,
        authReady,
        signingIn,
        isNewAccount,
        pendingReferralRewards,
        unseenTierUpgrade,
        dismissNewAccountSetup,
        dismissUnseenTierUpgrade,
        refreshGamification,
        signInWithGoogle,
        logout,
        refreshProfile,
        refreshWallet,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

