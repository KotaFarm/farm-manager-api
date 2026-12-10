import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';
import { setFarmZone } from './farmTime';
import { PreviewSessionContext } from './preview';
import { KEYS, load, remove, save } from './storage';
import type { Device, Session } from './types';

interface SessionState {
  /** False until saved device/session have been read from the phone. */
  ready: boolean;
  device: Device | null;
  session: Session | null;
  setDevice: (device: Device | null) => Promise<void>;
  setSession: (session: Session | null) => Promise<void>;
}

/**
 * Worker logins last 30 days. One with less than this left is swapped for a
 * fresh one in the background when the app opens, so a worker who uses the
 * app stays signed in (like any app) and never types the PIN again.
 */
export const RENEW_WHEN_LEFT_MS = 25 * 24 * 60 * 60 * 1000;

const SessionContext = createContext<SessionState | null>(null);

/** Keeps "which farm is this phone for" and "who is logged in" on the phone. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [device, setDeviceState] = useState<Device | null>(null);
  const [session, setSessionState] = useState<Session | null>(null);

  useEffect(() => {
    void (async () => {
      const [d, s] = await Promise.all([load<Device>(KEYS.device), load<Session>(KEYS.session)]);
      setDeviceState(d);
      // An expired login is as good as none.
      const left = s ? new Date(s.expiresAt).getTime() - Date.now() : 0;
      const current = s && left > 0 ? s : null;
      setSessionState(current);
      setReady(true);
      if (!current || left > RENEW_WHEN_LEFT_MS) return;
      try {
        const fresh = await api.renewLogin(current.token);
        // Unless someone switched worker meanwhile.
        if ((await load<Session>(KEYS.session))?.token !== current.token) return;
        const next = { ...fresh, google: current.google };
        await save(KEYS.session, next);
        setSessionState(next);
      } catch {
        // No signal or an older API: try on the next open. A login that
        // really ended (PIN changed) is caught by the next sync's 401.
      }
    })();
  }, []);

  // Entry days ("today") follow the worker's farm's time zone.
  useEffect(() => {
    if (session) setFarmZone(session.farm.timezone);
  }, [session]);

  const setDevice = useCallback(async (next: Device | null) => {
    if (next) await save(KEYS.device, next);
    else await remove(KEYS.device);
    setDeviceState(next);
  }, []);

  const setSession = useCallback(async (next: Session | null) => {
    if (next) await save(KEYS.session, next);
    else await remove(KEYS.session);
    setSessionState(next);
  }, []);

  const value = useMemo(
    () => ({ ready, device, session, setDevice, setSession }),
    [ready, device, session, setDevice, setSession],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

/**
 * The phone's worker login, or during an Owner's "View as Worker" preview
 * the preview's read-only login. A preview never touches what the phone
 * keeps: signing out of it only ends the preview.
 */
export function useSession(): SessionState {
  const value = useContext(SessionContext);
  const peek = useContext(PreviewSessionContext);
  // Kept the same between renders: screens list setSession in their effects'
  // dependencies, and a new one each render looped Home during a preview
  // ("Maximum update depth exceeded", Dec 2026).
  const previewed = useMemo(() => {
    if (!value || !peek) return null;
    const end = async () => peek.end();
    return { ...value, session: peek.session, setSession: end, setDevice: end };
  }, [value, peek]);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return previewed ?? value;
}
