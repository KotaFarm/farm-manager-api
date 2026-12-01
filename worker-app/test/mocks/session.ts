import type { Device, Session } from '../../src/lib/types';

/** Mutable session state for screen tests. */
export const state: {
  ready: boolean;
  device: Device | null;
  session: Session | null;
  setDevice: jest.Mock;
  setSession: jest.Mock;
} = {
  ready: true,
  device: null,
  session: null,
  setDevice: jest.fn(async () => undefined),
  setSession: jest.fn(async () => undefined),
};
export const useSession = () => state;

export const farm = { id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana' };
export const device: Device = {
  joinCode: 'QWVW-P8YN',
  farm,
  workers: [
    { id: 'w1', name: 'Ramesh' },
    { id: 'w2', name: 'Sita' },
  ],
};
export const session: Session = {
  token: 'tok',
  expiresAt: '2999-01-01T00:00:00Z',
  worker: { id: 'w1', name: 'Ramesh' },
  farm,
};

export const SessionProvider = ({ children }: { children: unknown }) => children;
