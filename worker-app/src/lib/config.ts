/**
 * Where the Farm Manager API lives. Set EXPO_PUBLIC_API_URL in `.env`
 * (or in EAS / Vercel build settings), e.g. https://farm-api.vercel.app
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000').replace(/\/+$/, '');

/**
 * Supabase project for owner (Google) sign-in. Workers never use it.
 * The publishable (anon) key is public by design; never put the service-role key here.
 */
export const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';

/** Sentry project for crash reports. Empty: reporting is off. Public by design (it only allows sending reports). */
export const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN || '';
