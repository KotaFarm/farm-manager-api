import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

/** Owner sign-in works only when the Supabase project is configured. */
export const ownerSignInEnabled = !!SUPABASE_URL && !!SUPABASE_KEY;

let client: SupabaseClient | null = null;

/** The Supabase client, created on first use (owners only). */
export function supabase(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      // We read the redirect ourselves (below), on web and phones alike.
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
  return client;
}

/** Where Google sends the owner back to: farmwork://auth-callback, or /auth-callback on web. */
export function redirectUrl(): string {
  return Linking.createURL('auth-callback');
}

/**
 * Sign in with Google in a browser window and keep the session on the
 * phone. Returns false if the owner closed the window.
 */
export async function signInWithGoogle(): Promise<boolean> {
  const redirectTo = redirectUrl();
  const { data, error } = await supabase().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) throw new Error(error?.message ?? 'Could not start Google sign-in');

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') return false;

  const params = new URL(result.url).searchParams;
  const code = params.get('code');
  if (!code) throw new Error(params.get('error_description') ?? 'Google sign-in failed');
  const exchanged = await supabase().auth.exchangeCodeForSession(code);
  if (exchanged.error) throw new Error(exchanged.error.message);
  return true;
}

/** The current Google access token (refreshed if needed), or null if signed out. */
export async function ownerAccessToken(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signOutOwner(): Promise<void> {
  await supabase().auth.signOut();
}

/**
 * The signed-in owner's name from their Google profile ("Gagan Mani"),
 * falling back to the part of their email before the @, or null if signed out.
 */
export async function ownerName(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  const user = data.session?.user;
  if (!user) return null;
  const meta = (user.user_metadata ?? {}) as { full_name?: unknown; name?: unknown };
  const fromGoogle = [meta.full_name, meta.name].find((v): v is string => typeof v === 'string' && v.trim() !== '');
  return fromGoogle?.trim() ?? user.email?.split('@')[0] ?? null;
}
