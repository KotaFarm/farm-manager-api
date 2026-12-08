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

/**
 * The farm (slug) whose workers sign in without a farm code (Gagan, Dec 2026:
 * the code was too complicated for them): the worker sign-in opens straight on
 * its names. The API must list it in `WORKER_OPEN_FARMS`. Holding "Tap your name"
 * still takes another farm's code. `EXPO_PUBLIC_DEFAULT_FARM=-` turns it off.
 */
const defaultFarm = (process.env.EXPO_PUBLIC_DEFAULT_FARM || 'kovana').trim().toLowerCase();
export const DEFAULT_FARM = defaultFarm === '-' ? '' : defaultFarm;

/** Sentry project for crash reports. Empty: reporting is off. Public by design (it only allows sending reports). */
export const SENTRY_DSN = process.env.EXPO_PUBLIC_SENTRY_DSN || '';

/**
 * Firebase (Google) sends and checks workers' sign-in codes by SMS (public
 * web-app values from the Firebase console). Unset = no "code by SMS" option.
 */
export const FIREBASE_CONFIG = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || '',
};
export function phoneCodesEnabled(): boolean {
  return !!(FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId && FIREBASE_CONFIG.appId);
}
