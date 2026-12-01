/**
 * Where the Farm Manager API lives. Set EXPO_PUBLIC_API_URL in `.env`
 * (or in EAS / Vercel build settings), e.g. https://farm-api.vercel.app
 */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000').replace(/\/+$/, '');
