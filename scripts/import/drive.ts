/**
 * Read the AppSheet workbook and photo folders straight from Google Drive,
 * using a Google service account (for the cloud import job). Plain REST +
 * `jose` for the sign-in, so no Google SDK is needed.
 */
import { importPKCS8, SignJWT } from 'jose';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
const SHEET = 'application/vnd.google-apps.spreadsheet';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface ServiceAccount {
  client_email: string;
  private_key: string;
}

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  /** Drive's MD5 of the file's bytes (binary files only). */
  md5Checksum?: string;
}

/** A read-only Drive access token for the service account. */
export async function driveToken(sa: ServiceAccount, fetchFn: typeof fetch = fetch): Promise<string> {
  const key = await importPKCS8(sa.private_key, 'RS256');
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/drive.readonly' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`Google sign-in failed (${res.status}): ${await res.text()}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

export class Drive {
  constructor(
    private readonly token: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async get(url: string): Promise<Response> {
    const res = await this.fetchFn(url, { headers: { Authorization: `Bearer ${this.token}` } });
    if (!res.ok) throw new Error(`Google Drive ${res.status}: ${await res.text()}`);
    return res;
  }

  /** Children of one folder (all pages). */
  async list(folderId: string): Promise<DriveFile[]> {
    const out: DriveFile[] = [];
    let pageToken = '';
    do {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
      const url = `${DRIVE}?q=${q}&fields=nextPageToken,files(id,name,mimeType,md5Checksum)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ''}`;
      const page = (await (await this.get(url)).json()) as { files: DriveFile[]; nextPageToken?: string };
      out.push(...page.files);
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return out;
  }

  /** Every non-folder file under a folder, any depth. */
  async listTree(folderId: string): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    for (const f of await this.list(folderId)) {
      if (f.mimeType === FOLDER) files.push(...(await this.listTree(f.id)));
      else files.push(f);
    }
    return files;
  }

  /** A file's bytes. A Google Sheet is exported as .xlsx. */
  async download(file: Pick<DriveFile, 'id' | 'mimeType'>): Promise<Buffer> {
    const url =
      file.mimeType === SHEET
        ? `${DRIVE}/${file.id}/export?mimeType=${encodeURIComponent(XLSX)}`
        : `${DRIVE}/${file.id}?alt=media&supportsAllDrives=true`;
    return Buffer.from(await (await this.get(url)).arrayBuffer());
  }

  /** One file's name and type. */
  async meta(id: string): Promise<DriveFile> {
    return (await (await this.get(`${DRIVE}/${id}?fields=id,name,mimeType&supportsAllDrives=true`)).json()) as DriveFile;
  }
}
