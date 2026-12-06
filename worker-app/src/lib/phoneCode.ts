import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { APP_URL } from './share';

/**
 * Sign-in codes by SMS on phones: Firebase's phone sign-in needs a web page
 * (reCAPTCHA), so the app opens our web app's /phone-code page in a sign-in
 * window. The worker types the code there; the page sends Firebase's ID
 * token back to farmwork://phone-code. Answers it, or null if they closed
 * the window. (The web app uses `phoneCode.web.ts` directly instead.)
 */
export async function codeByBrowser(phone: string): Promise<string | null> {
  const back = Linking.createURL('phone-code');
  const page = `${APP_URL}/phone-code#${new URLSearchParams({ phone, return: back })}`;
  const result = await WebBrowser.openAuthSessionAsync(page, back);
  if (result.type !== 'success') return null;
  return new URLSearchParams(result.url.split('#')[1] ?? '').get('token');
}

/** Only on the web app: see `phoneCode.web.ts`. */
export async function sendPhoneCode(_phone: string): Promise<(code: string) => Promise<string>> {
  throw new Error('Codes are typed in the sign-in window on phones');
}

export function codeErrorMessage(_e: unknown): string {
  return "Couldn't send the code. Try again, or use your PIN.";
}
