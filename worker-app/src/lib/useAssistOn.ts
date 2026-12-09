import { useEffect } from 'react';
import { api } from './api';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';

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
