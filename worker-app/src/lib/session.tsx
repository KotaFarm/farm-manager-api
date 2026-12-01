import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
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
      setSessionState(s && new Date(s.expiresAt).getTime() > Date.now() ? s : null);
      setReady(true);
    })();
  }, []);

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

export function useSession(): SessionState {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
