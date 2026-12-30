import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase.ts';
import {
  ensureUserProvisioned,
  getUserRoles,
  getWallet,
  getPublicProfile,
} from '../lib/db.ts';
import type { PrivateUser, PublicProfile, Wallet } from '../types.ts';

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
  dismissNewAccountSetup: () => void;
  signInWithGoogle: (referralCode?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshWallet: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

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

  const dismissNewAccountSetup = useCallback(() => {
    setIsNewAccount(false);
  }, []);

  const syncUser = useCallback(async (user: User | null, pendingReferral?: string) => {
    if (!user) {
      setProfile(null);
      setPrivateUser(null);
      setWallet(null);
      setIsAdmin(false);
      setIsModerator(false);
      setIsSuperAdmin(false);
      setIsNewAccount(false);
      return;
    }

    try {
      const refFromStorage =
        pendingReferral || (() => {
          try {
            return sessionStorage.getItem('veloreels_pending_ref') || undefined;
          } catch {
            return undefined;
          }
        })();

      const data = await ensureUserProvisioned(user, refFromStorage);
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
      if (refFromStorage) {
        try {
          sessionStorage.removeItem('veloreels_pending_ref');
        } catch {
          // ignore
        }
      }
    } catch (err) {
      console.error('Failed to sync user account:', err);
    }
  }, []);

  useEffect(() => {
    // Capture referral query parameter if user arrived via invite link
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get('ref');
    if (refParam) {
      try {
        sessionStorage.setItem('veloreels_pending_ref', refParam.toUpperCase().slice(0, 16));
      } catch {
        // ignore
      }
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
          try {
            sessionStorage.setItem('veloreels_pending_ref', referralCode.toUpperCase().slice(0, 16));
          } catch {
            // ignore
          }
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
        dismissNewAccountSetup,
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
