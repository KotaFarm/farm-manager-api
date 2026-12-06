import type { ViewAs } from '../../src/lib/owner';
import type { MemberFarm } from '../../src/lib/types';

/** Mutable owner (Google sign-in) state for screen tests. */
export const ownerState: {
  enabled: boolean;
  ready: boolean;
  farm: MemberFarm | null;
  name: string | null;
  signIn: jest.Mock;
  finishSignIn: jest.Mock;
  linkGoogle: jest.Mock;
  signOut: jest.Mock;
  adopt: jest.Mock;
  token: jest.Mock;
  ownToken: jest.Mock;
  viewAs: ViewAs | null;
  realRole: string | null;
  canViewAs: boolean;
  viewAsRole: jest.Mock;
  viewAsPerson: jest.Mock;
  viewAsWorker: jest.Mock;
  stopViewAs: jest.Mock;
} = {
  enabled: true,
  ready: true,
  farm: null,
  name: 'Gagan Mani',
  signIn: jest.fn(async (): Promise<unknown> => ({ kind: 'owner' })),
  finishSignIn: jest.fn(async (): Promise<unknown> => ({ kind: 'owner' })),
  linkGoogle: jest.fn(async (): Promise<unknown> => ({ kind: 'linked' })),
  signOut: jest.fn(async () => undefined),
  adopt: jest.fn(async () => undefined),
  token: jest.fn(async () => 'gtok'),
  ownToken: jest.fn(async () => 'gtok'),
  viewAs: null,
  realRole: null,
  canViewAs: false,
  viewAsRole: jest.fn(),
  viewAsPerson: jest.fn(async () => undefined),
  viewAsWorker: jest.fn(async () => undefined),
  stopViewAs: jest.fn(),
};
export const useOwner = () => ownerState;

/** The owner: Owner, with Write on every area. */
export const ownerFarm: MemberFarm = {
  id: 'f1',
  name: 'Kovana Natural Farm',
  slug: 'kovana',
  role: 'owner',
  permissions: ['field:write', 'sales:write', 'team:write', 'hours:read', 'setup:write'],
};

/** A Manager on the usual preset (an older saved farm without a list). */
export const managerFarm: MemberFarm = { id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana', role: 'manager' };

export const OwnerProvider = ({ children }: { children: unknown }) => children;
export const OWNER_ROLES = ['owner', 'manager', 'office', 'viewer', 'admin', 'supervisor'];
export const firstName = (name: string): string => jest.requireActual('../../src/lib/owner').firstName(name);
