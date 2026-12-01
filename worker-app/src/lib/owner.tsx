import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { ApiError, api } from './api';
import { KEYS, load, remove, removeAll, save } from './storage';
import {
  autoRefresh,
  finishGoogleSignIn,
  ownerAccessToken, ownerName, ownerSignInEnabled,
  signInWithGoogle,
  signOutOwner,
} from './supabase';
import type { MemberFarm } from './types';

/** Roles that may use the owner screens (and the old names: 'admin' is Owner, 'supervisor' is Manager). */
export const OWNER_ROLES = ['owner', 'manager', 'viewer', 'admin', 'supervisor'];

export const NOT_AN_OWNER =
  "This Google account isn't an owner or manager of a farm. Ask the farm owner to invite you.";

interface OwnerState {
  /** False when the app was built without the Supabase settings. */
  enabled: boolean;
  /** False until the saved owner sign-in has been read from the phone. */
  ready: boolean;
  /** The farm the signed-in owner manages, or null when nobody is signed in. */
  farm: MemberFarm | null;
  /** The owner's name from their Google profile, or null if unknown. */
  name: string | null;
  /** Google sign-in. Resolves false if the owner closed the window. */
  signIn: () => Promise<boolean>;
  /** Web: finishes Google sign-in when Google sends the page back (/auth-callback?code=…). */
  finishSignIn: (returnUrl: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** A fresh access token for API calls; signs out if the session is gone. */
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
    await removeAll(KEYS.reads); // farm data stays on the phone only while someone is signed in
    setFarm(null);
    setName(null);
  }, []);

  useEffect(() => {
    if (!ownerSignInEnabled) return;
    void (async () => {
      const saved = await load<MemberFarm>(KEYS.ownerFarm);
      const token = saved ? await ownerAccessToken() : null;
      if (saved && token) {
        setFarm(saved);
        setName(await ownerName());
      } else if (saved) await remove(KEYS.ownerFarm);
      setReady(true);
      // An Owner may have changed this person's access since: refresh quietly.
      if (saved && token) {
        const fresh = await api.myFarms(token).then(
          (farms) => farms.find((f) => f.id === saved.id && OWNER_ROLES.includes(f.role)),
          () => saved,
        );
        if (fresh) {
          await save(KEYS.ownerFarm, fresh);
          setFarm(fresh);
        } else await clear();
      }
    })();
    // Refresh the Google session only while the app is open.
    const sub = AppState.addEventListener('change', (state) => autoRefresh(state === 'active'));
    return () => sub.remove();
  }, [clear]);

  /** After Google: record the login (turns an invite into membership), then find the farm. */
  const join = useCallback(async () => {
    const token = (await ownerAccessToken()) as string;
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
      await signOutOwner();
      throw new Error(NOT_AN_OWNER);
    }
    await save(KEYS.ownerFarm, managed);
    setName(await ownerName());
    setFarm(managed);
  }, []);

  const signIn = useCallback(async () => {
    if (!(await signInWithGoogle())) return false;
    await join();
    return true;
  }, [join]);

  const finishSignIn = useCallback(
    async (returnUrl: string) => {
      await finishGoogleSignIn(returnUrl);
      await join();
    },
    [join],
  );

  const signOut = useCallback(async () => {
    await signOutOwner();
    await clear();
  }, [clear]);

  const token = useCallback(async () => {
    const t = await ownerAccessToken();
    if (t) return t;
    await clear();
    throw new ApiError('Signed out. Please sign in again.', 401);
  }, [clear]);

  const value = useMemo(
    () => ({ enabled: ownerSignInEnabled, ready, farm, name, signIn, finishSignIn, signOut, token }),
    [ready, farm, name, signIn, finishSignIn, signOut, token],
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
