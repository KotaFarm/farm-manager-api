import type { MemberFarm } from '../../src/lib/types';

/** Mutable owner (Google sign-in) state for screen tests. */
export const ownerState: {
  enabled: boolean;
  ready: boolean;
  farm: MemberFarm | null;
  name: string | null;
  signIn: jest.Mock;
  finishSignIn: jest.Mock;
  signOut: jest.Mock;
  token: jest.Mock;
} = {
  enabled: true,
  ready: true,
  farm: null,
  name: 'Gagan Mani',
  signIn: jest.fn(async () => true),
  finishSignIn: jest.fn(async () => undefined),
  signOut: jest.fn(async () => undefined),
  token: jest.fn(async () => 'gtok'),
};
export const useOwner = () => ownerState;

/** The owner: Admin with every box ticked. */
export const ownerFarm: MemberFarm = {
  id: 'f1',
  name: 'Kovana Natural Farm',
  slug: 'kovana',
  role: 'admin',
  permissions: [
    'work:write',
    'harvests:write',
    'plantings:write',
    'trees:write',
    'sales:write',
    'reports:read',
    'workers:write',
    'people:write',
    'setup:write',
  ],
};

/** A Manager on the usual preset (an older saved farm without a list). */
export const managerFarm: MemberFarm = { id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana', role: 'manager' };

export const OwnerProvider = ({ children }: { children: unknown }) => children;
export const OWNER_ROLES = ['admin', 'manager', 'supervisor'];
export const firstName = (name: string): string => jest.requireActual('../../src/lib/owner').firstName(name);
