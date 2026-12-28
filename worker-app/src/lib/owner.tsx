import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { ApiError, api } from './api';
import { setFarmZone } from './farmTime';
import { farmCan } from './permissions';
import { PREVIEW_ONLY, PreviewSessionContext, previewing, setPeekingAs, setPreviewing } from './preview';
import { forgetPush } from './push';
import { forgetSavedPhotos } from './savedPhotos';
import { KEYS, load, remove, removeAll, save } from './storage';
import {
  autoRefresh,
  finishGoogleSignIn,
  ownerAccessToken, ownerName, ownerSignInEnabled,
  signInWithGoogle,
  signOutOwner,
} from './supabase';
import type { MemberFarm, Session } from './types';

/** The longest wait setTimeout takes (2^31 - 1 ms). */
const MAX_TIMER_MS = 2_147_483_647;

/** Roles that may use the owner screens (and the old names: 'admin' is Owner, 'supervisor' is Manager). */
export const OWNER_ROLES = ['owner', 'manager', 'office', 'viewer', 'admin', 'supervisor'];

/** Shown on the "set up a new farm" screen to an account in no farm. */
export const NOT_AN_OWNER =
  "This Google account isn't part of a farm yet. Workers: ask the owner to add your Gmail, or use your farm code and PIN. Managers: ask the Owner to invite you. Starting your own farm? Set it up here.";

/**
 * Where a Google sign-in leads: the owner screens, a worker's home (with
 * their worker login), back to the worker who just linked Google, or, for
 * an account in no farm at all, the "set up a new farm" screen (`new`: the
 * Google sign-in is kept, with no farm yet).
 */
/** The roles an Owner can view the app as ("View as"). `office` is shown as Admin. */
export type ViewAsRole = 'manager' | 'office' | 'viewer';

/**
 * One member the Owner views the app as (e.g. one Manager): their read-only
 * one-hour login from `POST /people/:id/preview`, so screens show exactly
 * what they get (their own tasks).
 */
export interface PersonPreview {
  id: string;
  name: string;
  token: string;
  expiresAt: string;
}

/**
 * What the Owner is previewing: a member role (generic, or as one `person`
 * with that role), or one worker's screens (read-only login).
 */
export type ViewAs = { role: ViewAsRole; person?: PersonPreview } | { role: 'worker'; session: Session };

export type SignInResult = { kind: 'owner' } | { kind: 'worker'; session: Session } | { kind: 'linked' } | { kind: 'new' };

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
  /** Open a farm this person just set up (POST /farms answered with it). */
  adopt: (farm: MemberFarm) => Promise<void>;
  /**
   * A fresh access token for API calls; signs out only if the session is really gone (offline throws status 0).
   * While viewing the app as one person it is their read-only preview login.
   */
  token: () => Promise<string>;
  /** The signed-in person's own token, even while viewing as someone (View as card only). */
  ownToken: () => Promise<string>;
  /**
   * "View as": what the Owner is previewing, or null. While a member role
   * is previewed, `farm.role` is that role, so every screen shows what it
   * would; `realRole` keeps the person's own. Nothing is saved meanwhile.
   */
  viewAs: ViewAs | null;
  /** The signed-in person's own role on the farm (never changed by a preview). */
  realRole: string | null;
  /** Only an Owner (setup:write) may view the app as someone else. */
  canViewAs: boolean;
  /** Show the owner screens as a Manager, Admin or Viewer would see them. */
  viewAsRole: (role: ViewAsRole) => void;
  /** Show the owner screens as this one member sees them (asks the API for a read-only login as them). */
  viewAsPerson: (memberId: string) => Promise<void>;
  /** Show the worker screens as this worker sees them (asks the API for a read-only login). */
  viewAsWorker: (workerId: string) => Promise<void>;
  /** Back to the Owner's own view. */
  stopViewAs: () => void;
}

const OwnerContext = createContext<OwnerState | null>(null);

/** Keeps the farm owner's (Google) sign-in, separate from worker PIN logins. */
export function OwnerProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!ownerSignInEnabled);
  const [farm, setFarm] = useState<MemberFarm | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [viewAs, setViewAs] = useState<ViewAs | null>(null);

  const preview = useCallback((next: ViewAs | null) => {
    setPreviewing(next !== null);
    setPeekingAs(next && next.role !== 'worker' && next.person ? next.person.id : null);
    setViewAs(next);
  }, []);
  const stopViewAs = useCallback(() => preview(null), [preview]);

  // Entry days ("today") follow this farm's time zone, wherever the phone is.
  const zone = farm?.timezone;
  useEffect(() => {
    if (farm) setFarmZone(zone);
  }, [farm, zone]);

  const clear = useCallback(async () => {
    preview(null);
    await remove(KEYS.ownerFarm);
    await remove(KEYS.ownerName);
    await remove(KEYS.push);
    // Farm data stays on the phone only while someone is signed in.
    await removeAll(KEYS.reads);
    await removeAll(KEYS.today);
    forgetSavedPhotos();
    setFarm(null);
    setName(null);
  }, [preview]);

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
      let session: Session;
      try {
        session = await api.workerGoogleLogin(token);
      } catch (e) {
        // In no farm and not a worker: keep the Google sign-in so they can set up a farm.
        if (e instanceof ApiError && e.status === 403) return { kind: 'new' };
        await signOutOwner();
        throw e;
      }
      await signOutOwner();
      return { kind: 'worker', session: { ...session, google: true } };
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
      if (previewing()) throw new ApiError(PREVIEW_ONLY, 403);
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
    preview(null);
    // Stop notifications to this phone while the Google sign-in still works.
    await forgetPush(await ownerAccessToken().catch(() => null));
    await signOutOwner();
    await clear();
  }, [clear, preview]);

  const adopt = useCallback(
    async (made: MemberFarm) => {
      await save(KEYS.ownerFarm, made);
      await keepName();
      setFarm(made);
    },
    [keepName],
  );

  /** No signal throws an offline ApiError (status 0) and keeps the sign-in; only a real sign-out clears it. */
  const ownToken = useCallback(async () => {
    const t = await ownerAccessToken();
    if (t) return t;
    await clear();
    throw new ApiError('Signed out. Please sign in again.', 401);
  }, [clear]);

  // Viewing as one person: every screen asks the API with their read-only login.
  const peek = viewAs && viewAs.role !== 'worker' ? (viewAs.person?.token ?? null) : null;
  const token = useMemo(() => (peek ? () => Promise.resolve(peek) : ownToken), [peek, ownToken]);

  const canViewAs = farmCan(farm, 'setup:write');

  const viewAsRole = useCallback(
    (role: ViewAsRole) => {
      if (canViewAs) preview({ role });
    },
    [canViewAs, preview],
  );

  const viewAsWorker = useCallback(
    async (workerId: string) => {
      if (!farm || !canViewAs) return;
      // The one call a preview makes that isn't a read (switching from another preview too).
      const was = previewing();
      setPreviewing(false);
      let session: Session;
      try {
        session = await api.previewWorker(await ownToken(), farm.id, workerId);
      } finally {
        setPreviewing(was);
      }
      preview({ role: 'worker', session });
    },
    [farm, canViewAs, ownToken, preview],
  );

  const viewAsPerson = useCallback(
    async (memberId: string) => {
      if (!farm || !canViewAs) return;
      // Like a worker preview: the one call that isn't a read, made with the Owner's own login.
      const was = previewing();
      setPreviewing(false);
      let answer: Awaited<ReturnType<typeof api.previewMember>>;
      try {
        answer = await api.previewMember(await ownToken(), farm.id, memberId);
      } finally {
        setPreviewing(was);
      }
      preview({
        role: answer.role as ViewAsRole,
        person: { id: answer.member.id, name: answer.member.name, token: answer.token, expiresAt: answer.expiresAt },
      });
    },
    [farm, canViewAs, ownToken, preview],
  );

  // A worker's or one person's preview login lasts an hour: leave the preview when it ends.
  const expires = viewAs?.role === 'worker' ? viewAs.session.expiresAt : viewAs?.person?.expiresAt;
  const until = expires ? new Date(expires).getTime() : null;
  useEffect(() => {
    if (until === null) return;
    // setTimeout can't wait longer than ~24.8 days (it would fire at once).
    const timer = setTimeout(() => preview(null), Math.min(MAX_TIMER_MS, Math.max(0, until - Date.now())));
    return () => clearTimeout(timer);
  }, [until, preview]);

  // Screens see the previewed role; the real one stays on the phone and on the server.
  const shown = useMemo(
    () => (farm && viewAs && viewAs.role !== 'worker' ? { ...farm, role: viewAs.role, permissions: undefined } : farm),
    [farm, viewAs],
  );

  const value = useMemo(
    () => ({
      enabled: ownerSignInEnabled, ready, farm: shown, name, signIn, finishSignIn, linkGoogle, signOut, adopt, token, ownToken,
      viewAs, realRole: farm?.role ?? null, canViewAs, viewAsRole, viewAsPerson, viewAsWorker, stopViewAs,
    }),
    [ready, shown, farm, name, signIn, finishSignIn, linkGoogle, signOut, adopt, token, ownToken, viewAs, canViewAs, viewAsRole, viewAsPerson, viewAsWorker, stopViewAs],
  );
  const peekSession = useMemo(
    () => (viewAs?.role === 'worker' ? { session: viewAs.session, end: stopViewAs } : null),
    [viewAs, stopViewAs],
  );
  return (
    <OwnerContext.Provider value={value}>
      <PreviewSessionContext.Provider value={peekSession}>{children}</PreviewSessionContext.Provider>
    </OwnerContext.Provider>
  );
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
