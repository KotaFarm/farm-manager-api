import { describe, expect, it, vi } from 'vitest';
import { exportPKCS8, generateKeyPair, decodeJwt } from 'jose';
import { Drive, driveToken } from '../../../scripts/import/drive';

function json(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new TextEncoder().encode('bytes').buffer };
}

describe('Google Drive reader', () => {
  it('signs in as the service account with read-only Drive access', async () => {
    const { privateKey } = await generateKeyPair('RS256', { extractable: true });
    const sa = { client_email: 'import@x.iam.gserviceaccount.com', private_key: await exportPKCS8(privateKey) };
    const fetchFn = vi.fn().mockResolvedValue(json({ access_token: 'tok' }));
    expect(await driveToken(sa, fetchFn as never)).toBe('tok');
    const body = fetchFn.mock.calls[0][1].body as URLSearchParams;
    const claims = decodeJwt(body.get('assertion') as string);
    expect(claims).toMatchObject({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/drive.readonly', aud: 'https://oauth2.googleapis.com/token' });
    fetchFn.mockResolvedValue(json({ error: 'nope' }, false, 401));
    await expect(driveToken(sa, fetchFn as never)).rejects.toThrow('Google sign-in failed (401)');
  });

  it('lists a folder tree across pages and downloads files and sheets', async () => {
    const fetchFn = vi.fn(async (url: string, _init?: unknown) => {
      if (url.includes("'root'") && !url.includes('pageToken')) return json({ files: [{ id: 'sub', name: 'Daily Work_Images', mimeType: 'application/vnd.google-apps.folder' }], nextPageToken: 'p2' });
      if (url.includes("'root'")) return json({ files: [{ id: 'a', name: 'a.jpg', mimeType: 'image/jpeg' }] });
      if (url.includes("'sub'")) return json({ files: [{ id: 'b', name: 'b.jpg', mimeType: 'image/jpeg' }] });
      if (url.includes('fields=id,name,mimeType')) return json({ id: 's', name: 'Kota Farm Activities', mimeType: 'application/vnd.google-apps.spreadsheet' });
      return json({});
    });
    const drive = new Drive('tok', fetchFn as never);
    expect((await drive.listTree('root')).map((f) => f.name)).toEqual(['b.jpg', 'a.jpg']);
    expect(fetchFn.mock.calls[0][1]).toEqual({ headers: { Authorization: 'Bearer tok' } });
    const sheet = await drive.meta('s');
    expect((await drive.download(sheet)).toString()).toBe('bytes');
    expect(fetchFn).toHaveBeenLastCalledWith(expect.stringContaining('/s/export?mimeType='), expect.anything());
    await drive.download({ id: 'a', mimeType: 'image/jpeg' });
    expect(fetchFn).toHaveBeenLastCalledWith(expect.stringContaining('/a?alt=media'), expect.anything());
  });

  it('reports Drive errors', async () => {
    const drive = new Drive('tok', vi.fn().mockResolvedValue(json({ error: 'not shared' }, false, 404)) as never);
    await expect(drive.meta('x')).rejects.toThrow('Google Drive 404');
  });
});
