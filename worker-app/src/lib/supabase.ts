import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { ApiError } from './api';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

const OFFLINE = 'No internet connection';

/** Owner sign-in works only when the Supabase project is configured. */
export const ownerSignInEnabled = !!SUPABASE_URL && !!SUPABASE_KEY;

let client: Promise<SupabaseClient> | null = null;

/**
 * The Supabase client, created on first use (owners only). The library
 * (~280 KB) is downloaded only then, so workers' phones never load it.
 */
export function supabase(): Promise<SupabaseClient> {
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        // We read the redirect ourselves (below), on web and phones alike.
        detectSessionInUrl: false,
        flowType: 'pkce',
      },
    }),
  );
  return client;
}

/**
 * Keep the Google session fresh only while the app is open. Does nothing
 * until an owner has used sign-in, so worker phones never load Supabase.
 */
export function autoRefresh(on: boolean): void {
  void client?.then((c) => (on ? c.auth.startAutoRefresh() : c.auth.stopAutoRefresh()));
}

/** Where Google sends the owner back to: farmwork://auth-callback, or /auth-callback on web. */
export function redirectUrl(): string {
  return Linking.createURL('auth-callback');
}

/**
 * Sign in with Google and keep the session on the phone. Returns false if
 * the owner closed the window.
 *
 * On web the whole page goes to Google and comes back to /auth-callback,
 * which calls finishGoogleSignIn; this promise never resolves there. A popup
 * can't be used: Safari blocks window.open() once the tap is a few awaits old.
 */
export async function signInWithGoogle(): Promise<boolean> {
  const redirectTo = redirectUrl();
  const { data, error } = await (await supabase()).auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) throw new Error(error?.message ?? 'Could not start Google sign-in');

  if (Platform.OS === 'web') {
    window.location.assign(data.url);
    return new Promise<boolean>(() => undefined);
  }

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return false;
  await finishGoogleSignIn(result.url);
  return true;
}

/** Trades the code Google sent back (in the return address) for a session. */
export async function finishGoogleSignIn(returnUrl: string): Promise<void> {
  const params = new URL(returnUrl).searchParams;
  const code = params.get('code');
  if (!code) throw new Error(params.get('error_description') ?? 'Google sign-in failed');
  const exchanged = await (await supabase()).auth.exchangeCodeForSession(code);
  if (exchanged.error) throw new Error(exchanged.error.message);
}

/**
 * The current Google access token (refreshed if needed), or null when the
 * person is really signed out. With no signal to refresh an expired token it
 * throws an offline `ApiError` (status 0) instead: Supabase keeps the session
 * and refreshes it later, so being offline must never sign anyone out.
 */
export async function ownerAccessToken(): Promise<string | null> {
  let result: Awaited<ReturnType<SupabaseClient['auth']['getSession']>>;
  try {
    result = await (await supabase()).auth.getSession();
  } catch {
    throw new ApiError(OFFLINE, 0);
  }
  if (result.data.session) return result.data.session.access_token;
  if (result.error?.name === 'AuthRetryableFetchError') throw new ApiError(OFFLINE, 0);
  return null;
}

export async function signOutOwner(): Promise<void> {
  await (await supabase()).auth.signOut();
}

/**
 * The signed-in owner's name from their Google profile ("Gagan Mani"),
 * falling back to the part of their email before the @, or null if signed out.
 */
export async function ownerName(): Promise<string | null> {
  const { data } = await (await supabase()).auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as { full_name?: unknown; name?: unknown };
  const fromGoogle = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && v.trim() !== '');
  return fromGoogle?.trim() ?? user.email?.split('@')[0] ?? null;
}
