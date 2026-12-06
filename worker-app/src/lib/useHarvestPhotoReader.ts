import { useCallback, useEffect } from 'react';
import { ApiError, NO_INTERNET, api } from './api';
import { photoForReading } from './device';
import type { PendingPhoto } from './outbox';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import type { HarvestPhotoRead } from './types';

/** Reads a harvest photo; answers what was read, or a message to show instead. */
export type HarvestPhotoReader = (photo: PendingPhoto) => Promise<HarvestPhotoRead | string>;

export const READ_FAILED = 'Couldn’t read the photo. Fill in the form by hand.';
export const READ_OFFLINE = 'No signal to read the photo. Fill in the form by hand.';

/**
 * Whether Claude's form help is on for this farm and this person (they
 * add work and harvests): the last answer is kept on the phone, so the
 * buttons don't flicker; no signal keeps it.
 */
export function useAssistOn(): boolean {
  const { farm, token } = useOwner();
  const farmId = farm?.id ?? null;
  const allowed = farmCan(farm, 'field:write');
  const [on, setOn] = useSaved<boolean>(farmId && allowed ? `${KEYS.reads}.assist.${farmId}` : null, false);

  useEffect(() => {
    if (!farmId || !allowed) return;
    let live = true;
    void (async () => {
      try {
        const status = await api.assistStatus(await token(), farmId);
        if (live) setOn(status.on);
      } catch {
        // No signal or refused: keep the last answer.
      }
    })();
    return () => {
      live = false;
    };
  }, [farmId, allowed, token, setOn]);

  return on && allowed;
}

/**
 * "Photo fills the form" on the owner's Add harvest: Claude reads the
 * weight on the scale and the crop (`POST /assist/harvest-photo`). Only
 * for people who add harvests, and only when the farm has it on (last
 * answer kept on the phone, so the button doesn't flicker). null = off.
 */
export function useHarvestPhotoReader(): HarvestPhotoReader | null {
  const { farm, token } = useOwner();
  const farmId = farm?.id ?? null;
  const on = useAssistOn();

  const read = useCallback<HarvestPhotoReader>(
    async (photo) => {
      const image = await photoForReading(photo.uri);
      if (!image || !farmId) return READ_FAILED;
      try {
        return await api.readHarvestPhoto(await token(), farmId, image, 'image/jpeg');
      } catch (e) {
        const err = e as ApiError;
        // "No signal" only when that is what it was (an online browser gets the real reason).
        if (err.status === 0) return err.message === NO_INTERNET ? READ_OFFLINE : `${err.message} Fill in the form by hand.`;
        // The server's own words for its limits ("paused until next month"…); anything else, the plain message.
        return err.status === 429 || err.status === 403 ? err.message : READ_FAILED;
      }
    },
    [farmId, token],
  );

  return on && farmId ? read : null;
}
