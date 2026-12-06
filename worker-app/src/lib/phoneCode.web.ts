import { FIREBASE_CONFIG } from './config';

/**
 * Sign-in codes by SMS on the web (Gagan, Dec 2026): Firebase Phone Auth
 * texts the code and checks it; we only keep its ID token for the API. The
 * library is downloaded only when a worker asks for a code.
 */

type FirebaseAuthModule = typeof import('firebase/auth');
let loaded: Promise<{ fb: FirebaseAuthModule; auth: import('firebase/auth').Auth }> | null = null;

function firebase() {
  loaded ??= Promise.all([import('firebase/app'), import('firebase/auth')]).then(([app, fb]) => {
    const auth = fb.getAuth(app.initializeApp(FIREBASE_CONFIG, 'phone-codes'));
    auth.useDeviceLanguage();
    return { fb, auth };
  });
  return loaded;
}

/** The invisible reCAPTCHA needs an element on the page. */
function captchaBox(): HTMLElement {
  let box = document.getElementById('phone-code-captcha');
  if (!box) {
    box = document.createElement('div');
    box.id = 'phone-code-captcha';
    document.body.appendChild(box);
  }
  return box;
}

/** What people see for Firebase's error codes. */
export function codeErrorMessage(e: unknown): string {
  const code = (e as { code?: string } | null)?.code ?? '';
  if (code === 'auth/invalid-verification-code') return 'Wrong code. Check the SMS and try again.';
  if (code === 'auth/code-expired') return 'This code has expired. Ask for a new one.';
  if (code === 'auth/too-many-requests' || code === 'auth/quota-exceeded') return 'Too many codes for now. Use your PIN, or try later.';
  if (code === 'auth/network-request-failed') return 'No internet connection';
  return "Couldn't send the code. Try again, or use your PIN.";
}

/**
 * Text a code to this number (E.164). Answers a function that takes the
 * typed code and answers Firebase's ID token (then signs out of Firebase:
 * the API's own login is what the app keeps).
 */
export async function sendPhoneCode(phone: string): Promise<(code: string) => Promise<string>> {
  const { fb, auth } = await firebase();
  const verifier = new fb.RecaptchaVerifier(auth, captchaBox(), { size: 'invisible' });
  try {
    const confirmation = await fb.signInWithPhoneNumber(auth, phone, verifier);
    return async (code: string) => {
      const { user } = await confirmation.confirm(code);
      const token = await user.getIdToken();
      await fb.signOut(auth);
      return token;
    };
  } finally {
    verifier.clear();
  }
}

/** Only on phones: see `phoneCode.ts`. */
export async function codeByBrowser(_phone: string): Promise<string | null> {
  throw new Error('The web app asks Firebase directly');
}
