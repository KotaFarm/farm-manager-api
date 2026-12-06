import { useCallback } from 'react';
import { ApiError, NO_INTERNET, api } from './api';
import { useOwner } from './owner';
import type { WorkRead } from './types';
import { useAssistOn } from './useHarvestPhotoReader';

/** Turns what was said or typed into the work form's fields; or a message to show instead. */
export type WorkTeller = (text: string) => Promise<WorkRead | string>;

export const TELL_FAILED = 'Couldn’t understand that. Fill in the form by hand.';
export const TELL_OFFLINE = 'No signal to read that. Fill in the form by hand.';

/**
 * "Tell the app" on the owner's Add work: the manager speaks (the phone
 * keyboard's mic) or types what was done, in Hindi, English or both, and
 * Claude fills in the form (`POST /assist/tell-work`). Same switch as the
 * harvest photo (`useAssistOn`). null = off.
 */
export function useWorkTeller(): WorkTeller | null {
  const { farm, token } = useOwner();
  const farmId = farm?.id ?? null;
  const on = useAssistOn();

  const tell = useCallback<WorkTeller>(
    async (text) => {
      try {
        return await api.tellWork(await token(), farmId as string, text.trim());
      } catch (e) {
        const err = e as ApiError;
        // "No signal" only when that is what it was (an online browser gets the real reason).
        if (err.status === 0) return err.message === NO_INTERNET ? TELL_OFFLINE : `${err.message} Fill in the form by hand.`;
        // The server's own words for its limits; anything else, the plain message.
        return err.status === 429 || err.status === 403 ? err.message : TELL_FAILED;
      }
    },
    [farmId, token],
  );

  return on && farmId ? tell : null;
}
