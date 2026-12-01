import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import { KEYS } from './storage';
import { useSaved } from './useSaved';
import { normalize, presetOf } from './permissions';
import type { AccessInput, MemberRole, PeopleList, Permission } from './types';

/**
 * Data and actions for the People screen (team:read to look, team:write to change).
 * Like Workers, changes go straight to the server for a clear answer.
 * Each action resolves to an error message, or null when it worked.
 */
export function usePeople() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  // Last time's list shows at once (and with no signal); the server's answer replaces it.
  const [people, setPeople] = useSaved<PeopleList | null>(farmId ? `${KEYS.reads}.people.${farmId}` : null, null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const run = useCallback(
    async (action: (t: string) => Promise<unknown>): Promise<string | null> => {
      try {
        const t = await token();
        await action(t);
        setPeople(await api.people(t, farmId));
        return null;
      } catch (e) {
        return (e as ApiError).message;
      }
    },
    [token, farmId, setPeople],
  );

  const refresh = useCallback(async () => {
    try {
      setPeople(await api.people(await token(), farmId));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId, setPeople]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  return {
    people,
    error,
    offline,
    refresh,
    invite: (email: string, access: AccessInput) => run((t) => api.invitePerson(t, farmId, email.trim(), access)),
    updateInvite: (id: string, access: AccessInput) => run((t) => api.updateInvite(t, farmId, id, access)),
    removeInvite: (id: string) => run((t) => api.removeInvite(t, farmId, id)),
    updatePerson: (id: string, access: AccessInput) => run((t) => api.updatePerson(t, farmId, id, access)),
    removePerson: (id: string) => run((t) => api.removePerson(t, farmId, id)),
  };
}

/** What to send: just the role when the ticks match its preset (so it follows the preset), else the ticks too. */
export function accessFor(role: MemberRole, granted: Permission[]): AccessInput {
  const preset = presetOf(granted);
  return preset ? { role: preset } : { role, permissions: normalize(granted) };
}

/** A loose email check before asking the server. */
export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
}
