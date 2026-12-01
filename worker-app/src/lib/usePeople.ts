import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from './api';
import { useOwner } from './owner';
import { PRESETS } from './permissions';
import type { AccessInput, MemberRole, PeopleList, Permission } from './types';

/**
 * Data and actions for the People screen (Admins with people.manage).
 * Like Workers, changes go straight to the server for a clear answer.
 * Each action resolves to an error message, or null when it worked.
 */
export function usePeople() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const [people, setPeople] = useState<PeopleList | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    [token, farmId],
  );

  const refresh = useCallback(async () => {
    setError(await run(async () => undefined));
  }, [run]);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  return {
    people,
    error,
    refresh,
    invite: (email: string, access: AccessInput) => run((t) => api.invitePerson(t, farmId, email.trim(), access)),
    updateInvite: (id: string, access: AccessInput) => run((t) => api.updateInvite(t, farmId, id, access)),
    removeInvite: (id: string) => run((t) => api.removeInvite(t, farmId, id)),
    updatePerson: (id: string, access: AccessInput) => run((t) => api.updatePerson(t, farmId, id, access)),
    removePerson: (id: string) => run((t) => api.removePerson(t, farmId, id)),
  };
}

/** What to send: just the role when the ticks match its preset (so it follows the preset), else the ticks too. */
export function accessFor(role: MemberRole, ticked: Permission[]): AccessInput {
  const preset = PRESETS[role];
  const same = preset.length === ticked.length && preset.every((p) => ticked.includes(p));
  return same ? { role } : { role, permissions: ticked };
}

/** A loose email check before asking the server. */
export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());
}
