import { useCallback, useEffect, useState } from 'react';
import { api, uploadPhoto } from './api';
import { saveThenReload } from './saveThenReload';
import { readFailure, useRetryWhileOffline } from './offline';
import { useOwner } from './owner';
import type { DocumentInput, FarmDocument } from './types';

/** A file picked for a new document: a local address the upload can read, and its type. */
export interface PickedFile {
  uri: string;
  mimeType: string;
  name?: string;
}

/**
 * The farm's documents (Owners only). Not kept on the phone: the list
 * carries signed links to private files, so it is read fresh each time.
 * Adding uploads the file first, then saves the record. Each action
 * resolves to an error message, or null when it worked, then reloads.
 */
export function useFarmDocuments() {
  const { farm, token } = useOwner();
  const farmId = farm?.id as string;
  const [documents, setDocuments] = useState<FarmDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setDocuments(await api.documents(await token(), farmId));
      setError(null);
      setOffline(false);
    } catch (e) {
      const failed = readFailure(e);
      setError(failed.error);
      setOffline(failed.offline);
    }
  }, [token, farmId]);
  useRetryWhileOffline(offline, refresh);

  useEffect(() => {
    void (async () => {
      if (farm) await refresh();
    })();
  }, [farm, refresh]);

  const run = useCallback(
    (action: (t: string) => Promise<unknown>): Promise<string | null> =>
      saveThenReload(token, action, async (t) => setDocuments(await api.documents(t, farmId)), () => void refresh()),
    [token, farmId, refresh],
  );

  const add = useCallback(
    (file: PickedFile, input: DocumentInput) =>
      run(async (t) => {
        const signed = await api.documentUpload(t, farmId, file.mimeType);
        const url = await uploadPhoto(signed, file.uri);
        await api.addDocument(t, farmId, { ...input, url, contentType: file.mimeType });
      }),
    [run, farmId],
  );
  const update = useCallback((id: string, input: DocumentInput) => run((t) => api.updateDocument(t, farmId, id, input)), [run, farmId]);
  const remove = useCallback((id: string) => run((t) => api.deleteDocument(t, farmId, id)), [run, farmId]);

  return { documents, error, offline, refresh, add, update, remove };
}
