import { useQueryClient } from '@tanstack/react-query';
import type { AuthUser, SignInResult } from '@usms/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onTokenChange, refreshSession, setAccessToken, shareToken } from './api';
import { session } from './session';

/** `unreachable` only in the phone app: signed in, but the server can't be asked yet. */
type Status = 'loading' | 'signed-in' | 'signed-out' | 'unreachable';

/** Null: not in yet, a code from the authenticator app comes next (`needsCode`). */
export type SignedIn = AuthUser | null;

/** "Not now" on the two-step screen lasts until the next sign-in in this tab. */
export const TWO_STEP_SKIP = 'usms.two-step.skip';

export interface AuthState {
  status: Status;
  user: AuthUser | null;
  /** Password sign-in: an email (anyone) or a mobile number (parents). */
  signIn: (id: string | { email?: string; phone?: string }, password: string) => Promise<SignedIn>;
  /** "Sign in with Google": the ID token from Google Identity Services. */
  signInWithGoogle: (credential: string) => Promise<SignedIn>;
  /** Parents: sign in with the code texted to their phone. */
  signInWithCode: (target: { phone?: string; email?: string }, code: string) => Promise<SignedIn>;
  /** The first step went through and a code from the authenticator app is needed. */
  needsCode: boolean;
  finishSignIn: (code: string) => Promise<void>;
  cancelSignIn: () => void;
  signOut: () => Promise<void>;
  /** After `unreachable`: asks the server again. */
  retry: () => void;
  /** Replace the signed-in user (e.g. after changing password). */
  updateUser: (u: AuthUser) => void;
  /** Resolves once the initial silent refresh has finished. Router guards await it. */
  ready: Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

let resolveReady!: () => void;
const ready = new Promise<void>((r) => (resolveReady = r));
let currentStatus: Status = 'loading';
export const authSnapshot = {
  get status() {
    return currentStatus;
  },
  ready,
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);

  const [challenge, setChallenge] = useState<string | null>(null);

  const apply = useCallback((s: Status, u: AuthUser | null) => {
    currentStatus = s;
    setStatus(s);
    setUser(u);
  }, []);

  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    apply('loading', null);
    setAttempt((n) => n + 1);
  }, [apply]);
  useEffect(() => {
    let alive = true;
    refreshSession()
      .then((res) => {
        if (!alive) return;
        apply(res ? 'signed-in' : 'signed-out', res?.user ?? null);
        resolveReady();
      })
      .catch(() => {
        if (!alive) return;
        // Router guards keep waiting; the phone app shows "No connection" meanwhile.
        if (session().certain) return apply('unreachable', null);
        apply('signed-out', null);
        resolveReady();
      });
    return () => {
      alive = false;
    };
  }, [apply, attempt]);

  // Another tab signed out → follow it.
  useEffect(
    () =>
      onTokenChange((t) => {
        if (t === null && currentStatus === 'signed-in') {
          qc.clear();
          apply('signed-out', null);
        }
      }),
    [apply, qc],
  );

  const accept = useCallback(
    (res: SignInResult): SignedIn => {
      if ('challenge' in res) {
        setChallenge(res.challenge);
        return null;
      }
      setChallenge(null);
      sessionStorage.removeItem(TWO_STEP_SKIP);
      setAccessToken(res.accessToken);
      shareToken(res.accessToken);
      apply('signed-in', res.user);
      return res.user;
    },
    [apply],
  );

  const signIn = useCallback(
    async (id: string | { email?: string; phone?: string }, password: string) => {
      const who = typeof id === 'string' ? { email: id } : id;
      return accept(await session().signIn('login', { ...who, password }));
    },
    [accept],
  );

  const signInWithGoogle = useCallback(
    async (credential: string) => accept(await session().signIn('google', { credential })),
    [accept],
  );

  const signInWithCode = useCallback(
    async (target: { phone?: string; email?: string }, code: string) =>
      accept(await session().signIn('otp/verify', { ...target, code })),
    [accept],
  );

  const finishSignIn = useCallback(
    async (code: string) => {
      if (!challenge) return;
      accept(await session().signIn('two-step', { challenge, code }));
    },
    [accept, challenge],
  );
  const cancelSignIn = useCallback(() => setChallenge(null), []);

  const signOut = useCallback(async () => {
    await session()
      .signOut()
      .catch(() => undefined);
    setAccessToken(null);
    shareToken(null);
    qc.clear();
    apply('signed-out', null);
  }, [apply, qc]);

  const updateUser = useCallback((u: AuthUser) => setUser(u), []);

  const value = useMemo(
    () => ({
      status,
      user,
      signIn,
      signInWithGoogle,
      signInWithCode,
      needsCode: challenge !== null,
      finishSignIn,
      cancelSignIn,
      signOut,
      retry,
      updateUser,
      ready,
    }),
    [
      status,
      user,
      signIn,
      signInWithGoogle,
      signInWithCode,
      challenge,
      finishSignIn,
      cancelSignIn,
      signOut,
      retry,
      updateUser,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside <AuthProvider>');
  return v;
}
