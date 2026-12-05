import { useEffect } from 'react';
import { api } from './api';
import { useOwner } from './owner';
import { farmCan } from './permissions';
import { KEYS } from './storage';
import { useSaved } from './useSaved';

/**
 * One line per crop from the monthly farm review (GET /v1/farm-review), by
 * crop id, for Owners and Managers only: an empty map for everyone else,
 * before the first review, and when it can't be read (it's an extra, so a
 * failure shows nothing). Last time's copy shows at once and with no signal.
 */
export function useCropInsights(): Record<string, string> {
  const { farm, token } = useOwner();
  const farmId = farm && farmCan(farm, 'field:write') ? farm.id : null;
  const [lines, setLines] = useSaved<Record<string, string>>(farmId ? `${KEYS.reads}.review.${farmId}` : null, {});

  useEffect(() => {
    if (!farmId) return;
    void (async () => {
      try {
        const view = await api.farmReview(await token(), farmId);
        setLines(Object.fromEntries((view.review?.crops ?? []).filter((c) => c.line).map((c) => [c.cropId, c.line])));
      } catch {
        // Keep the saved copy.
      }
    })();
  }, [farmId, token, setLines]);

  return farmId ? lines : {};
}
