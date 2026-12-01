import type { MemberFarm } from '../../src/lib/types';

/** Mutable owner (Google sign-in) state for screen tests. */
export const ownerState: {
  enabled: boolean;
  ready: boolean;
  farm: MemberFarm | null;
  name: string | null;
  signIn: jest.Mock;
  signOut: jest.Mock;
  token: jest.Mock;
} = {
  enabled: true,
  ready: true,
  farm: null,
  name: 'Gagan Mani',
  signIn: jest.fn(async () => true),
  signOut: jest.fn(async () => undefined),
  token: jest.fn(async () => 'gtok'),
};
export const useOwner = () => ownerState;

export const ownerFarm: MemberFarm = { id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana', role: 'admin' };

export const OwnerProvider = ({ children }: { children: unknown }) => children;
export const OWNER_ROLES = ['admin', 'supervisor'];
export const firstName = (name: string): string => jest.requireActual('../../src/lib/owner').firstName(name);
