import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { ApiError, api } from './api';
import { forgetPush } from './push';
import { KEYS, load, remove, removeAll, save } from './storage';
import {
  autoRefresh,
  finishGoogleSignIn,
  ownerAccessToken, ownerName, ownerSignInEnabled,
  signInWithGoogle,
  signOutOwner,
} from './supabase';
import type { MemberFarm, Session } from './types';

/** Roles that may use the owner screens (and the old names: 'admin' is Owner, 'supervisor' is Manager). */
export const OWNER_ROLES = ['owner', 'manager', 'office', 'viewer', 'admin', 'supervisor'];

export const NOT_AN_OWNER =
  "This Google account isn't linked to a farm yet. Workers: ask the owner to add your Gmail, or use your farm code and PIN. Owners and managers: ask to be invited.";

/**
 * Where a Google sign-in leads: the owner screens, a worker's home (with
 * their worker login), or back to the worker who just linked Google.
 */
export type SignInResult = { kind: 'owner' } | { kind: 'worker'; session: Session } | { kind: 'linked' };

interface OwnerState {
  /** False when the app was built without the Supabase settings. */
  enabled: boolean;
  /** False until the saved owner sign-in has been read from the phone. */
  ready: boolean;
  /** The farm the signed-in owner manages, or null when nobody is signed in. */
  farm: MemberFarm | null;
  /** The owner's name from their Google profile, or null if unknown. */
  name: string | null;
  /** Google sign-in for everyone; the account decides owner or worker. False if the window was closed. */
  signIn: () => Promise<SignInResult | false>;
  /** Web: finishes Google sign-in when Google sends the page back (/auth-callback?code=…). */
  finishSignIn: (returnUrl: string) => Promise<SignInResult>;
  /** "Link Google" for a worker logged in with their PIN. False if the window was closed. */
  linkGoogle: (workerToken: string) => Promise<SignInResult | false>;
  signOut: () => Promise<void>;
  /** A fresh access token for API calls; signs out only if the session is really gone (offline throws status 0). */
  token: () => Promise<string>;
}

const OwnerContext = createContext<OwnerState | null>(null);

/** Keeps the farm owner's (Google) sign-in, separate from worker PIN logins. */
export function OwnerProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!ownerSignInEnabled);
  const [farm, setFarm] = useState<MemberFarm | null>(null);
  const [name, setName] = useState<string | null>(null);

  const clear = useCallback(async () => {
    await remove(KEYS.ownerFarm);
    await remove(KEYS.ownerName);
    await remove(KEYS.push);
    // Farm data stays on the phone only while someone is signed in.
    await removeAll(KEYS.reads);
    await removeAll(KEYS.today);
    setFarm(null);
    setName(null);
  }, []);

  /** Show the name from the Google profile, and keep it for opening offline. */
  const keepName = useCallback(async () => {
    const n = await ownerName();
    if (!n) return;
    await save(KEYS.ownerName, n);
    setName(n);
  }, []);

  useEffect(() => {
    if (!ownerSignInEnabled) return;
    void (async () => {
      const [saved, savedName] = await Promise.all([load<MemberFarm>(KEYS.ownerFarm), load<string>(KEYS.ownerName)]);
      // Open at once with what the phone kept (like any app): the Google
      // session is checked behind it, and only a real sign-out ends it.
      if (saved) {
        setFarm(saved);
        setName(savedName);
      }
      setReady(true);
      if (!saved) return;
      let token: string | null;
      try {
        token = await ownerAccessToken();
      } catch {
        return; // no signal: stay signed in, Supabase refreshes later
      }
      if (!token) return clear();
      await keepName();
      // An Owner may have changed this person's access since: refresh quietly.
      const fresh = await api.myFarms(token).then(
        (farms) => farms.find((f) => f.id === saved.id && OWNER_ROLES.includes(f.role)),
        () => saved,
      );
      if (fresh) {
        await save(KEYS.ownerFarm, fresh);
        setFarm(fresh);
      } else await clear();
    })();
    // Refresh the Google session only while the app is open.
    const sub = AppState.addEventListener('change', (state) => autoRefresh(state === 'active'));
    return () => sub.remove();
  }, [clear, keepName]);

  /**
   * After Google. A worker linking Google: link and stop. Otherwise record
   * the login (turns an invite into membership) and find a farm they
   * manage; failing that, a worker linked to this Google account. Workers
   * keep only their worker login, not the Google session.
   */
  const join = useCallback(async (): Promise<SignInResult> => {
    const token = (await ownerAccessToken()) as string;
    const linking = await load<string>(KEYS.linkGoogle);
    if (linking) {
      await remove(KEYS.linkGoogle);
      try {
        await api.linkGoogle(token, linking);
      } finally {
        await signOutOwner();
      }
      return { kind: 'linked' };
    }
    // First sign-in: this turns the owner's invite into farm membership.
    const invited = await api.recordLogin(token).then(
      () => true,
      (e: unknown) => {
        if (e instanceof ApiError && e.status === 403) return false;
        throw e;
      },
    );
    const farms = invited ? await api.myFarms(token) : [];
    const managed = farms.find((f) => OWNER_ROLES.includes(f.role));
    if (!managed) {
      try {
        const session = await api.workerGoogleLogin(token).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 403) throw new Error(NOT_AN_OWNER);
          throw e;
        });
        return { kind: 'worker', session: { ...session, google: true } };
      } finally {
        await signOutOwner();
      }
    }
    await save(KEYS.ownerFarm, managed);
    await keepName();
    setFarm(managed);
    return { kind: 'owner' };
  }, [keepName]);

  const signIn = useCallback(async () => {
    if (!(await signInWithGoogle())) return false;
    return join();
  }, [join]);

  const linkGoogle = useCallback(
    async (workerToken: string) => {
      await save(KEYS.linkGoogle, workerToken);
      if (await signInWithGoogle()) return join();
      await remove(KEYS.linkGoogle);
      return false;
    },
    [join],
  );

  const finishSignIn = useCallback(
    async (returnUrl: string) => {
      await finishGoogleSignIn(returnUrl);
      return join();
    },
    [join],
  );

  const signOut = useCallback(async () => {
    // Stop notifications to this phone while the Google sign-in still works.
    await forgetPush(await ownerAccessToken().catch(() => null));
    await signOutOwner();
    await clear();
  }, [clear]);

  /** No signal throws an offline ApiError (status 0) and keeps the sign-in; only a real sign-out clears it. */
  const token = useCallback(async () => {
    const t = await ownerAccessToken();
    if (t) return t;
    await clear();
    throw new ApiError('Signed out. Please sign in again.', 401);
  }, [clear]);

  const value = useMemo(
    () => ({ enabled: ownerSignInEnabled, ready, farm, name, signIn, finishSignIn, linkGoogle, signOut, token }),
    [ready, farm, name, signIn, finishSignIn, linkGoogle, signOut, token],
  );
  return <OwnerContext.Provider value={value}>{children}</OwnerContext.Provider>;
}

export function useOwner(): OwnerState {
  const value = useContext(OwnerContext);
  if (!value) throw new Error('useOwner must be used inside <OwnerProvider>');
  return value;
}

/** "Gagan Mani" → "Gagan", for a friendly greeting. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0];
}
