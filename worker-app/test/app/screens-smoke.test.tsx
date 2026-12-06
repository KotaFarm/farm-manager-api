/**
 * Every screen, under every kind of person, with the REAL sign-in plumbing
 * (SessionProvider, OwnerProvider, "View as"), not the stand-ins the other
 * screen tests use. Gagan, Dec 2026: "View as Worker" looped the worker
 * Home ("Maximum update depth exceeded") because `useSession` handed out a
 * new function each render, and every screen test mocked `useSession`, so
 * nothing ever ran the two together.
 *
 * Each screen must settle: few renders, no React error, nothing logged
 * with console.error. The network is off (every call fails like no
 * signal), which every screen must handle; "View as Worker" gets its
 * read-only login. Add a new screen to `src/app` and it is checked here
 * automatically. A screen that re-renders forever starves the test, so
 * it fails as a timeout on that screen (that is how the Home loop shows).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import { Profiler, useEffect, type ComponentType, type ReactNode } from 'react';
import { OwnerProvider, useOwner } from '../../src/lib/owner';
import { SessionProvider } from '../../src/lib/session';
import { KEYS } from '../../src/lib/storage';
import { setPeekingAs, setPreviewing } from '../../src/lib/preview';
import { resetTipSession } from '../../src/lib/whatsNew';
import type { MemberFarm, Session } from '../../src/lib/types';

type OwnerState = ReturnType<typeof useOwner>;

// Node's file and path helpers (the app's tsconfig has no Node types).
declare const __dirname: string;
type Dirent = { name: string; isDirectory: () => boolean };
const fs = require('fs') as { readdirSync: (dir: string, o: { withFileTypes: true }) => Dirent[] };
const path = require('path') as { join: (...p: string[]) => string; relative: (a: string, b: string) => string };

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/supabase', () => ({
  ownerSignInEnabled: true,
  signInWithGoogle: jest.fn(async () => false),
  finishGoogleSignIn: jest.fn(async () => undefined),
  ownerAccessToken: jest.fn(async () => 'gtok'),
  ownerName: jest.fn(async () => 'Gagan Mani'),
  signOutOwner: jest.fn(async () => undefined),
  autoRefresh: jest.fn(),
}));

/** Every route file but the layout (it only wires the providers tested here). */
const SCREENS: Record<string, ComponentType> = (() => {
  const root = path.join(__dirname, '../../src/app');
  const files: string[] = [];
  const walk = (dir: string) =>
    fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.tsx$/.test(e.name) && !e.name.startsWith('_layout')) files.push(full);
    });
  walk(root);
  return Object.fromEntries(files.map((f) => [path.relative(root, f), require(f).default as ComponentType]));
})();

const farm = { id: 'f1', name: 'Kovana Natural Farm', slug: 'kovana' };
const workerSession: Session = { token: 'wtok', expiresAt: '2999-01-01T00:00:00Z', worker: { id: 'w1', name: 'Ramesh' }, farm };
const previewSession: Session = { ...workerSession, token: 'ptok', expiresAt: '2999-01-01T00:00:00Z' };
const managerPreview = { token: 'mtok', expiresAt: '2999-01-01T00:00:00Z', member: { id: '7', name: 'Sita' }, role: 'manager', permissions: [], preview: true };
const member = (role: string): MemberFarm => ({ ...farm, role });

type Scenario = { name: string; worker?: boolean; role?: string; view?: (o: OwnerState) => unknown };
const SCENARIOS: Scenario[] = [
  { name: 'worker', worker: true },
  { name: 'owner', role: 'owner' },
  { name: 'manager', role: 'manager' },
  { name: 'admin (office)', role: 'office' },
  { name: 'viewer', role: 'viewer' },
  { name: 'owner viewing as manager', role: 'owner', view: (o) => o.viewAsRole('manager') },
  { name: 'owner viewing as admin', role: 'owner', view: (o) => o.viewAsRole('office') },
  { name: 'owner viewing as viewer', role: 'owner', view: (o) => o.viewAsRole('viewer') },
  { name: 'owner viewing as one manager', role: 'owner', view: (o) => o.viewAsPerson('7') },
  { name: 'owner viewing as worker', role: 'owner', view: (o) => o.viewAsWorker('w1') },
];

/** A screen that settled renders a handful of times; a loop renders hundreds. */
const MAX_COMMITS = 40;

let owner: OwnerState;
function Grab() {
  owner = useOwner();
  return null;
}
function Ready({ onReady }: { onReady: () => void }) {
  useEffect(onReady, [onReady]);
  return null;
}

const errors: string[] = [];
const onUnhandled = (e: unknown) => errors.push(`unhandled: ${String((e as Error)?.message ?? e)}`);

beforeAll(() => process.on('unhandledRejection', onUnhandled));
afterAll(() => process.off('unhandledRejection', onUnhandled));

beforeEach(async () => {
  errors.length = 0;
  setPreviewing(false);
  setPeekingAs(null);
  resetTipSession();
  await AsyncStorage.clear();
  jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  });
  // No signal, except the one call each "View as" login needs.
  globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
    if (String(url).endsWith('/workers/w1/preview')) {
      return { ok: true, status: 200, text: async () => JSON.stringify(previewSession) } as Response;
    }
    if (String(url).endsWith('/people/7/preview')) {
      return { ok: true, status: 200, text: async () => JSON.stringify(managerPreview) } as Response;
    }
    throw new TypeError('Network request failed');
  }) as typeof fetch;
});
afterEach(() => jest.restoreAllMocks());

const settle = async (rounds = 6) => {
  for (let i = 0; i < rounds; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
};

describe.each(SCENARIOS)('$name', (scenario) => {
  test.each(Object.keys(SCREENS))('%s settles without errors', async (route) => {
    if (scenario.worker) await AsyncStorage.setItem(KEYS.session, JSON.stringify(workerSession));
    if (scenario.role) await AsyncStorage.setItem(KEYS.ownerFarm, JSON.stringify(member(scenario.role)));
    const Screen = SCREENS[route];
    let commits = 0;
    let mounted = false;
    const tree = (children: ReactNode) => (
      <SessionProvider>
        <OwnerProvider>
          <Grab />
          {children}
        </OwnerProvider>
      </SessionProvider>
    );
    const view = await render(tree(null));
    await settle(3);
    if (scenario.view) await act(async () => void (await scenario.view?.(owner)));
    await view.rerender(
      tree(
        <Profiler id={route} onRender={() => void (commits += 1)}>
          <Ready onReady={() => void (mounted = true)} />
          <Screen />
        </Profiler>,
      ),
    );
    await settle();
    expect(mounted).toBe(true);
    expect(errors).toEqual([]);
    expect(commits).toBeLessThan(MAX_COMMITS);
    view.unmount();
  }, 10_000);
});
