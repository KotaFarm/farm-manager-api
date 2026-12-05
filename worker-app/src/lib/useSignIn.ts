import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { introAfterSignIn } from './intro';
import type { SignInResult } from './owner';
import { useSession } from './session';

/**
 * Opens the right screens after a Google sign-in: the owner screens for
 * owners, managers and viewers; the worker home (with their worker login
 * saved on the phone) for workers; "set up a new farm" for an account in
 * no farm at all. A real sign-in (owner or worker) asks for the
 * first-time intro (`introAfterSignIn`); linking Google doesn't.
 */
export function useAfterSignIn() {
  const router = useRouter();
  const { session, setSession } = useSession();
  return useCallback(
    async (result: SignInResult) => {
      if (result.kind === 'owner') {
        await introAfterSignIn('owner');
        router.replace('/owner');
        return;
      }
      if (result.kind === 'new') {
        router.replace('/new-farm');
        return;
      }
      if (result.kind === 'worker') await Promise.all([setSession(result.session), introAfterSignIn('worker')]);
      else if (session) await setSession({ ...session, google: true });
      router.replace('/home');
    },
    [router, session, setSession],
  );
}
