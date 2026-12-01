import * as WebBrowser from 'expo-web-browser';

const auth = {
  signInWithOAuth: jest.fn(),
  exchangeCodeForSession: jest.fn(),
  getSession: jest.fn(),
  signOut: jest.fn(),
  startAutoRefresh: jest.fn(),
  stopAutoRefresh: jest.fn(),
};
const mockCreateClient = jest.fn((..._args: unknown[]) => ({ auth }));

jest.mock('@supabase/supabase-js', () => ({ createClient: (...args: unknown[]) => mockCreateClient(...args) }));
jest.mock('expo-linking', () => ({ createURL: (path: string) => `farmwork://${path}` }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('../../src/lib/config', () => ({ SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_KEY: 'pk' }));

import {
  autoRefresh,
  ownerAccessToken,
  ownerName,
  ownerSignInEnabled,
  redirectUrl,
  signInWithGoogle,
  signOutOwner,
  supabase,
} from '../../src/lib/supabase';

const openAuth = WebBrowser.openAuthSessionAsync as jest.Mock;

beforeEach(() => {
  Object.values(auth).forEach((f) => f.mockReset());
  openAuth.mockReset();
  auth.signInWithOAuth.mockResolvedValue({ data: { url: 'https://abc.supabase.co/authorize' }, error: null });
  auth.exchangeCodeForSession.mockResolvedValue({ error: null });
});

test('loads nothing until an owner signs in: session refresh is a no-op before that', async () => {
  autoRefresh(true);
  autoRefresh(false);
  await Promise.resolve();
  expect(mockCreateClient).not.toHaveBeenCalled();
});

test('is enabled when configured, and creates one client with phone storage and PKCE', async () => {
  expect(ownerSignInEnabled).toBe(true);
  const first = supabase();
  expect(supabase()).toBe(first);
  await first;
  expect(mockCreateClient).toHaveBeenCalledTimes(1);
  const [url, key, options] = mockCreateClient.mock.calls[0] as [string, string, { auth: Record<string, unknown> }];
  expect([url, key]).toEqual(['https://abc.supabase.co', 'pk']);
  expect(options.auth).toMatchObject({ persistSession: true, detectSessionInUrl: false, flowType: 'pkce' });
});

test('refreshes the Google session only while the app is open, once a client exists', async () => {
  await supabase();
  autoRefresh(true);
  autoRefresh(false);
  await new Promise((r) => setTimeout(r, 0));
  expect(auth.startAutoRefresh).toHaveBeenCalledTimes(1);
  expect(auth.stopAutoRefresh).toHaveBeenCalledTimes(1);
});

test('redirects back into the app', () => {
  expect(redirectUrl()).toBe('farmwork://auth-callback');
});

test('signs in: opens Google, then trades the returned code for a session', async () => {
  openAuth.mockResolvedValue({ type: 'success', url: 'farmwork://auth-callback?code=abc' });
  expect(await signInWithGoogle()).toBe(true);
  expect(auth.signInWithOAuth).toHaveBeenCalledWith({
    provider: 'google',
    options: { redirectTo: 'farmwork://auth-callback', skipBrowserRedirect: true },
  });
  expect(openAuth).toHaveBeenCalledWith('https://abc.supabase.co/authorize', 'farmwork://auth-callback');
  expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc');
});

test('closing the window is not an error', async () => {
  openAuth.mockResolvedValue({ type: 'cancel' });
  expect(await signInWithGoogle()).toBe(false);
  expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
});

test('reports sign-in failures', async () => {
  auth.signInWithOAuth.mockResolvedValueOnce({ data: { url: null }, error: { message: 'provider disabled' } });
  await expect(signInWithGoogle()).rejects.toThrow('provider disabled');

  auth.signInWithOAuth.mockResolvedValueOnce({ data: { url: null }, error: null });
  await expect(signInWithGoogle()).rejects.toThrow('Could not start Google sign-in');

  openAuth.mockResolvedValueOnce({ type: 'success', url: 'farmwork://auth-callback?error_description=Access+denied' });
  await expect(signInWithGoogle()).rejects.toThrow('Access denied');

  openAuth.mockResolvedValueOnce({ type: 'success', url: 'farmwork://auth-callback' });
  await expect(signInWithGoogle()).rejects.toThrow('Google sign-in failed');

  openAuth.mockResolvedValueOnce({ type: 'success', url: 'farmwork://auth-callback?code=x' });
  auth.exchangeCodeForSession.mockResolvedValueOnce({ error: { message: 'code expired' } });
  await expect(signInWithGoogle()).rejects.toThrow('code expired');
});

test('reads the access token and signs out', async () => {
  auth.getSession.mockResolvedValueOnce({ data: { session: { access_token: 'gtok' } } });
  expect(await ownerAccessToken()).toBe('gtok');
  auth.getSession.mockResolvedValueOnce({ data: { session: null } });
  expect(await ownerAccessToken()).toBeNull();
  await signOutOwner();
  expect(auth.signOut).toHaveBeenCalled();
});


test('owner name: Google full name, then name, then the email before the @', async () => {
  const session = (user: unknown) => auth.getSession.mockResolvedValueOnce({ data: { session: user ? { user } : null } });
  session({ user_metadata: { full_name: ' Gagan Mani ', name: 'G' }, email: 'g@x.com' });
  expect(await ownerName()).toBe('Gagan Mani');
  session({ user_metadata: { full_name: '  ', name: 'Gagan' }, email: 'g@x.com' });
  expect(await ownerName()).toBe('Gagan');
  session({ user_metadata: { full_name: 42 }, email: 'gagan.m@x.com' });
  expect(await ownerName()).toBe('gagan.m');
  session({ email: 'farm@x.com' });
  expect(await ownerName()).toBe('farm');
  session({ user_metadata: {} });
  expect(await ownerName()).toBeNull();
  session(null);
  expect(await ownerName()).toBeNull();
});
