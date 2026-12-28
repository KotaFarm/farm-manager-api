import type { TopUpdaters } from './topUpdaters';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { API_URL, DEFAULT_FARM } from './config';
import { reportError } from './errors';
import { readPhoto } from './photoFiles';
import { PREVIEW_ONLY, previewing } from './preview';
import type { UsageBatch } from './usage';
import type {
  WorkLogPage,
  MemberPreview,
  AccessInput,
  ActivityType,
  ActivityView,
  CreateActivityPayload,
  CreateHarvestPayload,
  Crop,
  CropInput,
  ManagedCrop,
  Device,
  FarmKey,
  HarvestGroup,
  HarvestMonths,
  SalePrices,
  HarvestShare,
  HarvestShareStatus,
  HarvestShareSaved,
  HarvestReport,
  FarmHarvestView,
  HarvestView,
  JoinCode,
  LabourGroup,
  FarmHealthView,
  FarmReviewView,
  LabourReport,
  ManagedWorker,
  CodeRequest,
  MemberFarm,
  PeopleList,
  Permission,
  Session,
  SignedUpload,
  DriveTicket,
  WorkerInvite,
  WorkerPatch,
  Zone,
  RecordsSnapshot,
  PhotoFeed,
  PhotoFeedKind,
  PhotoAlbums,
  PhotoLabelChange,
  PhotoLabels,
  PhotoQuery,
  PhotoSearchPage,
  SaleView,
  ExpenseView,
  CustomerView,
  PlantingView,
  TreeView,
  TreeCheckView,
  HarvestFix,
  HarvestPhotoRead,
  PushDeviceInput,
  PushPrefs,
  FarmProfile,
  FarmProfileInput,
  NewFarmInput,
  ManagedZone,
  ZoneInput,
  ManagedActivityType,
  ActivityTypeInput,
  FarmAsset,
  AssetInput,
  FarmDocument,
  ZonePlant,
  DocumentInput,
  UsageSummary,
  WorkRead,
  TaskDonePayload,
  TaskInput,
  TasksAnswer,
  TodayAnswer,
  TaskView,
} from './types';

type Body = Record<string, unknown>;

/** Give up on an API call after this long: a stuck call on weak signal must not hold up everything behind it. */
/** Work entries per page of the owner's work log. */
export const WORK_LOG_PAGE = 60;

export const REQUEST_TIMEOUT_MS = 20_000;
/** A photo is bigger, so it gets longer. */
export const UPLOAD_TIMEOUT_MS = 90_000;

/** A call that got no answer within its time limit. */
export class TimedOut extends Error {
  constructor(ms: number) {
    super(`no answer in ${ms / 1000} s`);
    this.name = 'TimedOut';
  }
}

/** fetch that gives up after `ms` (the caller sees it like no signal). */
async function fetchWithin(url: string, init: RequestInit, ms: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    throw controller.signal.aborted ? new TimedOut(ms) : e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A read that fails at once is tried once more after this long (ms).
 * Dec 2026: Safari on an iPhone, back after 24 minutes in the background,
 * failed the first GET /records 27 ms after waking ("TypeError: Load
 * failed") on a connection it had kept while asleep; the same call worked
 * a minute earlier and would have a second later. Only reads (GET/HEAD)
 * are tried again, never writes (the outbox retries those), and never a
 * call that already waited out REQUEST_TIMEOUT_MS.
 */
export const READ_RETRY_MS = 1_000;
const RETRIED_METHODS = ['GET', 'HEAD'];

export const NO_INTERNET = 'No internet connection';
/** The device says it is online, yet the call failed (server down, blocked or too slow). */
export const SERVER_UNREACHABLE = "Couldn't reach the farm server. Check your signal and try again.";

/**
 * What to tell someone when a call got no answer. A browser says whether it
 * is online; when it is, "No internet" would be wrong (Dec 2026: a server
 * setting made browsers refuse every change and the app blamed the internet).
 * Phones can't tell, so they keep the old words. Status stays 0 either way,
 * so queued entries still wait and retry.
 */
export function unreachable(): string {
  const online = typeof navigator !== 'undefined' ? (navigator as { onLine?: boolean }).onLine : undefined;
  return Platform.OS === 'web' && online === true ? SERVER_UNREACHABLE : NO_INTERNET;
}

/** An API failure. status 0 means the phone couldn't reach the server. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Worth trying again later (offline, or a server-side hiccup). */
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500;
  }

  /**
   * A queued change that got this stays queued and goes later: no signal,
   * a server hiccup, a login to renew (401) or an app too old for the API
   * (426: it goes once the app is updated). Anything else is a refusal.
   */
  get keepQueued(): boolean {
    return this.retryable || this.status === 401 || this.status === 426;
  }
}

/** Pull a readable message out of the API's error body. */
export function errorMessage(body: unknown): string | undefined {
  const b = body as { error?: { message?: unknown } | string; message?: unknown } | null;
  const raw = typeof b?.error === 'object' ? b.error.message : (b?.error ?? b?.message);
  if (Array.isArray(raw)) return raw.join(', ');
  return typeof raw === 'string' ? raw : undefined;
}

/**
 * Which app is calling, on every request: the API answers 426 ("please
 * update") to apps older than its MIN_APP_VERSION. Bump `version` in
 * app.json when the app must have a change the API relies on.
 */
export function appHeaders(): Record<string, string> {
  const version = Constants.expoConfig?.version;
  return { ...(version ? { 'X-App-Version': version } : {}), 'X-App-Platform': Platform.OS };
}

/** How long the "is the server there?" check may take before we give up on it (ms). */
export const PROBE_TIMEOUT_MS = 5_000;

/**
 * A call in a browser that says it is online got no answer. Tell Sentry
 * (method and path only, ids as :id) only when that can be a bug: the tab
 * is in front, and the API's `/v1/health` still answers a plain no-cors
 * GET (which needs no CORS permission). Then the server is up but refused
 * the app, as when a CORS setting blocked every edit for four days (Dec
 * 2026). If the check gets no answer either, the phone went offline, to
 * sleep or to the background (Safari "Load failed", Chrome "Failed to
 * fetch"…), which is not a bug: Dec 2026 (Sentry KOVANA-APP-5/6/7) an
 * iPhone dropped GET /harvests and GET /activities in the same second. A
 * real outage is caught by the API's own 5xx reports and Uptime.
 */
export async function reportIfRefused(method: string, path: string, failure: unknown): Promise<void> {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  try {
    await fetchWithin(`${API_URL}/v1/health`, { method: 'GET', mode: 'no-cors', cache: 'no-store' }, PROBE_TIMEOUT_MS);
  } catch {
    return;
  }
  const route = path.split('?')[0].replace(/\/(?=[^/]*\d)[0-9a-f-]+(?=\/|$)/gi, '/:id');
  await reportError(new Error(`Unreachable: ${method} ${route} (${String(failure)})`));
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string;
    farmId?: string;
    version?: number;
    /**
     * Sent on its own in the background (app-use events): when it gets no
     * answer it isn't reported to Sentry, because the caller keeps it and
     * sends it again, and a browser cuts such calls off when a tab is hidden
     * or a laptop sleeps. Calls a person waits on still report.
     */
    background?: boolean;
    /** Answer the body as text (a CSV download), not JSON. */
    raw?: boolean;
  },
): Promise<T> {
  // "View as" preview: look only, never save (the API refuses a preview login's changes too).
  if (previewing() && !['GET', 'HEAD'].includes(options.method ?? 'GET')) throw new ApiError(PREVIEW_ONLY, 403);
  const headers: Record<string, string> = appHeaders();
  // Edit only the version we saw; the server answers 409 if someone changed it since.
  if (options.version !== undefined) headers['If-Match'] = String(options.version);
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.farmId) headers['X-Farm-Id'] = options.farmId;

  const method = options.method ?? 'GET';
  const send = () =>
    fetchWithin(
      `${API_URL}/v1${path}`,
      { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) },
      REQUEST_TIMEOUT_MS,
    );
  let res: Response;
  try {
    res = await send().catch(async (first: unknown) => {
      if (!RETRIED_METHODS.includes(method) || first instanceof TimedOut) throw first;
      await new Promise((resolve) => setTimeout(resolve, READ_RETRY_MS));
      return send();
    });
  } catch (e) {
    const message = unreachable();
    if (message === SERVER_UNREACHABLE && !options.background) void reportIfRefused(method, path, e);
    throw new ApiError(message, 0);
  }

  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    throw new ApiError(errorMessage(body) ?? `Something went wrong (${res.status})`, res.status);
  }
  return (options.raw ? text : body) as T;
}

/**
 * The key a saved phone setup signs in with: the default farm by its slug
 * (also phones set up with its code before it needed none, so a new code
 * never locks them out), any other farm by its farm code.
 */
export function deviceKey(device: Device): FarmKey {
  if (device.joinCode && device.farm.slug !== DEFAULT_FARM) return { joinCode: device.joinCode };
  return { farm: device.farm.slug };
}

export const api = {
  /** Farm join code (or the default farm's slug) → the farm and the workers to pick from. */
  deviceSetup: (key: FarmKey) =>
    request<Omit<Device, 'joinCode'>>('/worker-auth/device', { method: 'POST', body: key }),

  login: (key: FarmKey, workerId: string, pin: string) =>
    request<Session>('/worker-auth/login', { method: 'POST', body: { ...key, workerId, pin } }),

  /**
   * Ask for a sign-in code by SMS: answers the saved number for Firebase to text (429 when asked too often).
   * Without a farm code the worker types their own `phone`, and only the saved one is answered.
   */
  sendCode: (key: FarmKey, workerId: string, phone?: string) =>
    request<CodeRequest>('/worker-auth/code', { method: 'POST', body: { ...key, workerId, ...(phone ? { phone } : {}) } }),

  /** After the code was typed: Firebase's ID token → the same login as a PIN. */
  codeLogin: (key: FarmKey, workerId: string, idToken: string) =>
    request<Session>('/worker-auth/code-login', { method: 'POST', body: { ...key, workerId, idToken } }),

  /** Google sign-in for a worker (Google token). 403 if the account isn't linked to a worker. */
  workerGoogleLogin: (googleToken: string) =>
    request<Session>('/worker-auth/google', { method: 'POST', body: {}, token: googleToken }),

  /** A fresh worker login for one that still works, so a phone in use stays signed in. */
  renewLogin: (token: string) => request<Session>('/worker-auth/renew', { method: 'POST', body: {}, token }),

  /** A worker changes their own name. 409 if another worker on the farm has it. */
  renameMe: (token: string, name: string) =>
    request<{ id: string; name: string }>('/worker-auth/me', { method: 'PATCH', body: { name }, token }),

  /** "Link Google" after a PIN login. */
  linkGoogle: (googleToken: string, workerToken: string) =>
    request<ManagedWorker>('/worker-auth/link-google', { method: 'POST', body: { workerToken }, token: googleToken }),

  zones: (token: string, farmId?: string) => request<Zone[]>('/zones', { token, farmId }),

  activityTypes: (token: string, farmId?: string) => request<ActivityType[]>('/activity-types', { token, farmId }),

  /** The farm's work log for owners, newest first, a page at a time (`cursor` = the previous page's `nextCursor`). */
  workLog: (token: string, farmId: string, cursor?: string, limit = WORK_LOG_PAGE) =>
    request<WorkLogPage>(`/activities?paged=true&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { token, farmId }),

  recentActivities: (token: string, limit = 20) =>
    request<ActivityView[]>(`/activities?limit=${limit}`, { token }),

  /** Workers' entries are their own; owners pass their farmId and may name the worker (`workerId`). */
  createActivity: (token: string, payload: CreateActivityPayload, farmId?: string) =>
    request<ActivityView>('/activities', { method: 'POST', body: payload, token, farmId }),

  /** Delete a work entry (a worker: their own, for 24 hours after saving). */
  deleteActivity: (token: string, id: string, farmId?: string) =>
    request<{ deleted: boolean }>(`/activities/${id}`, { method: 'DELETE', token, farmId }),

  /** Fix a harvest (a worker: their own, for 24 hours after saving). */
  /** `photos` (uploaded) are added after the harvest's own. */
  updateHarvest: (token: string, id: string, fix: HarvestFix & { photos?: object[] }, farmId?: string) =>
    request<HarvestView>(`/harvests/${id}`, { method: 'PATCH', body: fix, token, farmId }),

  signPhotoUpload: (token: string, contentType: string, farmId?: string) =>
    request<SignedUpload>('/uploads/photo', { method: 'POST', body: { contentType }, token, farmId }),

  /** An expense's bill: a PDF invoice or a photo (Owners and Managers). */
  signExpenseFile: (token: string, contentType: string, farmId?: string) =>
    request<SignedUpload>('/expenses/upload', { method: 'POST', body: { contentType }, token, farmId }),

  driveTicket: (token: string, url: string, contentType: string, farmId?: string) =>
    request<DriveTicket>('/uploads/drive-original', { method: 'POST', body: { url, contentType }, token, farmId }),

  // ── Harvests (workers and owners; owners pass their farmId) ──

  crops: (token: string, farmId?: string) => request<Crop[]>('/crops', { token, farmId }),

  recentHarvests: (token: string, limit = 20, farmId?: string) =>
    request<HarvestView[]>(`/harvests?limit=${limit}`, { token, farmId }),

  /** Everyone's harvests of the last `days` farm days (workers too), so nobody enters a picking twice. */
  farmHarvests: (token: string, days = 2, farmId?: string) =>
    request<FarmHarvestView[]>(`/harvests/farm?days=${days}`, { token, farmId }),

  /** Last week's top updaters: the Monday trophy (`lib/topUpdaters.ts`). */
  topUpdaters: (token: string, farmId?: string) => request<TopUpdaters>('/top-updaters', { token, farmId }),

  createHarvest: (token: string, payload: CreateHarvestPayload, farmId?: string) =>
    request<HarvestView>('/harvests', { method: 'POST', body: payload, token, farmId }),

  deleteHarvest: (token: string, farmId: string | undefined, id: string) =>
    request<{ deleted: boolean }>(`/harvests/${id}`, { method: 'DELETE', token, farmId }),

  harvestReport: (token: string, farmId: string, groupBy: HarvestGroup, from?: string) =>
    request<HarvestReport>(`/reports/harvest?groupBy=${groupBy}${from ? `&from=${from}` : ''}`, { token, farmId }),

  /** Each crop's kilograms per calendar month (all time) and its best months. */
  harvestMonths: (token: string, farmId: string) => request<HarvestMonths>('/reports/harvest-months', { token, farmId }),

  /** Each crop's price per kg by calendar month (all time) and the months that paid best. */
  salePrices: (token: string, farmId: string) => request<SalePrices>('/reports/sale-prices', { token, farmId }),

  /** Shareable harvest reports made and left this week (Owners and Managers). */
  harvestShareStatus: (token: string, farmId: string) => request<HarvestShareStatus>('/reports/harvest-share', { token, farmId }),

  /** Make the shareable harvest report picture for `from`–`to` (counts against the farm's 10 a week); `photos`: add the best harvest photos. */
  harvestShare: (token: string, farmId: string, from: string, to: string, photos = false) =>
    request<HarvestShare>('/reports/harvest-share', { method: 'POST', body: { from, to, photos }, token, farmId }),

  /** The farm's saved harvest reports, newest first (fresh links). */
  harvestShareSaved: (token: string, farmId: string) => request<HarvestShareSaved[]>('/reports/harvest-share/saved', { token, farmId }),

  /** Delete a saved harvest report and its picture. */
  deleteHarvestShare: (token: string, farmId: string, id: string) =>
    request<void>(`/reports/harvest-share/saved/${id}`, { method: 'DELETE', token, farmId }),

  /** People × hours, grouped (owners only). */
  labourReport: (token: string, farmId: string, groupBy: LabourGroup, from?: string) =>
    request<LabourReport>(`/reports/labour?groupBy=${groupBy}${from ? `&from=${from}` : ''}`, { token, farmId }),

  /** The weekly farm health report from the photos (members only). No week = the latest. */
  farmHealth: (token: string, farmId: string, week?: string) =>
    request<FarmHealthView>(`/farm-health${week ? `?week=${week}` : ''}`, { token, farmId }),

  /** The latest monthly farm review (Owners and Managers). */
  farmReview: (token: string, farmId: string) => request<FarmReviewView>('/farm-review', { token, farmId }),

  /** Whether Claude's form help ("Tell the app") is on for this farm (Owners and Managers). */
  assistStatus: (token: string, farmId: string) => request<{ on: boolean }>('/assist', { token, farmId }),

  /** Claude reads a harvest photo: the weight on the scale and the crop (either may be null). Nothing is saved. */
  readHarvestPhoto: (token: string, farmId: string, image: string, mediaType: 'image/jpeg') =>
    request<HarvestPhotoRead>('/assist/harvest-photo', { method: 'POST', body: { image, mediaType }, token, farmId }),

  /** "Tell the app": Claude turns what was said or typed about the work into the work form's fields. Nothing is saved. */
  tellWork: (token: string, farmId: string, text: string) => request<WorkRead>('/assist/tell-work', { method: 'POST', body: { text }, token, farmId }),

  // ── Tasks (Owners write them; any one of the Managers named marks it done) ──

  /** Open tasks and those done in the last 30 days (Owners: all, with who they can give one to; others: theirs). */
  tasks: (token: string, farmId: string) => request<TasksAnswer>('/tasks', { token, farmId }),

  /** The owner's Today tab in one request: month totals, who worked today, tasks, latest photos. */
  today: (token: string, farmId: string) => request<TodayAnswer>('/today', { token, farmId }),

  addTask: (token: string, farmId: string, input: TaskInput) => request<TaskView>('/tasks', { method: 'POST', body: { ...input }, token, farmId }),

  updateTask: (token: string, farmId: string, id: string, input: TaskInput) =>
    request<TaskView>(`/tasks/${id}`, { method: 'PATCH', body: { ...input }, token, farmId }),

  deleteTask: (token: string, farmId: string, id: string) => request<void>(`/tasks/${id}`, { method: 'DELETE', token, farmId }),

  /** Mark done with the day, note and photos. The first one counts; a repeat answers the task as it is. */
  completeTask: (token: string, farmId: string | undefined, id: string, body: Omit<TaskDonePayload, 'clientId'> & { photos?: unknown[] }) =>
    request<TaskView>(`/tasks/${id}/done`, { method: 'POST', body, token, farmId }),

  /** App use from this phone (screen visits and actions), for the Owner's insights. Workers pass no farmId. */
  sendUsage: (token: string, batch: UsageBatch, farmId?: string) =>
    request<void>('/usage', { method: 'POST', body: batch, token, farmId, background: true }),

  /** Who used the app and how, the last `days` days (Owners). */
  usageSummary: (token: string, farmId: string, days = 30) => request<UsageSummary>(`/usage?days=${days}`, { token, farmId }),

  // ── Owner screens (Google sign-in token) ──

  /** Records the Google sign-in. Turns a pending invite into farm membership (403 if not invited). */
  recordLogin: (token: string) =>
    request<void>('/auth/login-event', { method: 'POST', body: {}, token }),

  /** Deletes the signed-in person's account: their Google sign-in, profile and farm access (409 if they are a farm's only Owner). */
  deleteAccount: (token: string) => request<void>('/auth/me', { method: 'DELETE', token }),

  /** Registers this phone for notifications about new harvests / sales, or changes its switches. */
  savePushDevice: (token: string, device: PushDeviceInput) =>
    request<PushPrefs>('/push-devices', { method: 'PUT', body: device, token }),

  /** Stops notifications to this phone (sign-out). */
  removePushDevice: (token: string, pushToken: string) =>
    request<{ deleted: boolean }>(`/push-devices/${encodeURIComponent(pushToken)}`, { method: 'DELETE', token }),

  /** Registers this phone for the signed-in worker's Monday "your week" message. */
  saveWorkerPush: (token: string, device: { token: string; platform: 'ios' | 'android' }) =>
    request<{ token: string }>('/worker-push', { method: 'PUT', body: device, token }),

  /** Stops the worker's Monday message to this phone (sign-out). */
  removeWorkerPush: (token: string, pushToken: string) =>
    request<void>(`/worker-push/${encodeURIComponent(pushToken)}`, { method: 'DELETE', token }),

  /** Farms the signed-in owner belongs to, with their role on each. */
  myFarms: (token: string) => request<MemberFarm[]>('/farms', { token }),

  // ── Farm setup (Owners: setup:write) ──

  /** Set up a new farm; the signed-in person becomes its Owner. Answers like one entry of myFarms. */
  /** Whether new farms can be set up right now (the server can close it). */
  farmSignup: (token: string) => request<{ open: boolean }>('/farms/signup', { token }),

  createFarm: (token: string, input: NewFarmInput) =>
    request<MemberFarm>('/farms', { method: 'POST', body: { ...input }, token }),

  farmProfile: (token: string, farmId: string) => request<FarmProfile>('/farms/profile', { token, farmId }),

  updateFarmProfile: (token: string, farmId: string, input: FarmProfileInput) =>
    request<FarmProfile>('/farms/profile', { method: 'PATCH', body: { ...input }, token, farmId }),

  /** Every field, hidden ones too. */
  allZones: (token: string, farmId: string) => request<ManagedZone[]>('/zones?includeInactive=true', { token, farmId }),

  addZone: (token: string, farmId: string, input: ZoneInput) =>
    request<ManagedZone>('/zones', { method: 'POST', body: { ...input }, token, farmId }),

  /** Hindi names for every zone that has none (Claude, one call); answers the active zones. */
  fillZoneHindi: (token: string, farmId: string) => request<ManagedZone[]>('/zones/hindi', { method: 'POST', token, farmId }),
  updateZone: (token: string, farmId: string, id: string, input: ZoneInput) =>
    request<ManagedZone>(`/zones/${id}`, { method: 'PATCH', body: { ...input }, token, farmId }),

  /** Infrastructure (tubewells, tanks, irrigation systems…), hidden ones too. */
  allAssets: (token: string, farmId: string) => request<FarmAsset[]>('/farm-assets?all=true', { token, farmId }),

  addAsset: (token: string, farmId: string, input: AssetInput) =>
    request<FarmAsset>('/farm-assets', { method: 'POST', body: { ...input }, token, farmId }),

  updateAsset: (token: string, farmId: string, id: string, input: AssetInput) =>
    request<FarmAsset>(`/farm-assets/${id}`, { method: 'PATCH', body: { ...input }, token, farmId }),

  /** What was planted in the farm's zones, one row per species (e.g. the Miyawaki forest). */
  zonePlants: (token: string, farmId: string) => request<ZonePlant[]>('/zone-plants', { token, farmId }),

  /** The farm's documents (Owners only). */
  documents: (token: string, farmId: string) => request<FarmDocument[]>('/farm-documents', { token, farmId }),

  /** Where to upload one document file (then addDocument with its publicUrl). */
  documentUpload: (token: string, farmId: string, contentType: string) =>
    request<SignedUpload>('/farm-documents/upload', { method: 'POST', body: { contentType }, token, farmId }),

  addDocument: (token: string, farmId: string, input: DocumentInput) =>
    request<FarmDocument>('/farm-documents', { method: 'POST', body: { ...input }, token, farmId }),

  updateDocument: (token: string, farmId: string, id: string, input: DocumentInput) =>
    request<FarmDocument>(`/farm-documents/${id}`, { method: 'PATCH', body: { ...input }, token, farmId }),

  deleteDocument: (token: string, farmId: string, id: string) =>
    request<void>(`/farm-documents/${id}`, { method: 'DELETE', token, farmId }),

  /** Every work type, hidden ones too. */
  allActivityTypes: (token: string, farmId: string) =>
    request<ManagedActivityType[]>('/activity-types?includeInactive=true', { token, farmId }),

  addActivityType: (token: string, farmId: string, input: ActivityTypeInput) =>
    request<ManagedActivityType>('/activity-types', { method: 'POST', body: { ...input }, token, farmId }),

  updateActivityType: (token: string, farmId: string, id: string, input: ActivityTypeInput) =>
    request<ManagedActivityType>(`/activity-types/${id}`, { method: 'PATCH', body: { ...input }, token, farmId }),

  workers: (token: string, farmId: string) => request<ManagedWorker[]>('/workers', { token, farmId }),

  addWorker: (token: string, farmId: string, name: string, pin: string, permissions?: Permission[], email?: string) =>
    request<ManagedWorker>('/workers', { method: 'POST', body: { name, pin, permissions, email }, token, farmId }),

  /**
   * People & roles → Worker: give a worker this Gmail so Google signs them
   * straight in to their worker account (an existing worker, or a new one
   * with no PIN). `added` says whether a new worker was made.
   */
  inviteWorker: (token: string, farmId: string, email: string, pick: WorkerInvite) =>
    request<ManagedWorker & { added: boolean }>('/workers/invite', { method: 'POST', body: { email, ...pick }, token, farmId }),

  updateWorker: (token: string, farmId: string, id: string, patch: WorkerPatch) =>
    request<ManagedWorker>(`/workers/${id}`, { method: 'PATCH', body: patch, token, farmId }),

  /** Owner's "View as Worker": a read-only one-hour login as this worker (the API refuses its changes). */
  previewWorker: (token: string, farmId: string, workerId: string) =>
    request<Session>(`/workers/${workerId}/preview`, { method: 'POST', body: {}, token, farmId }),

  /** Owner's "View as" one person (e.g. one Manager): a read-only one-hour login as them (the API refuses its changes). */
  previewMember: (token: string, farmId: string, memberId: string) =>
    request<MemberPreview>(`/people/${memberId}/preview`, { method: 'POST', body: {}, token, farmId }),

  joinCode: (token: string, farmId: string) => request<JoinCode>('/workers/join-code', { token, farmId }),

  newJoinCode: (token: string, farmId: string) =>
    request<JoinCode>('/workers/join-code', { method: 'POST', token, farmId }),

  // ── Crops (Owners and Managers change them; workers only read) ──

  /** Every crop, hidden ones too, with how many records use each. */
  allCrops: (token: string, farmId: string) => request<ManagedCrop[]>('/crops?all=true', { token, farmId }),

  addCrop: (token: string, farmId: string, input: CropInput) =>
    request<Crop>('/crops', { method: 'POST', body: { ...input }, token, farmId }),

  /** Rename (every record shows the new name), Hindi name, hide (`active: false`) or show again. */
  updateCrop: (token: string, farmId: string, id: string, input: CropInput) =>
    request<Crop>(`/crops/${id}`, { method: 'PATCH', body: { ...input }, token, farmId }),

  /** Deletes an unused crop; hides one that records use. */
  removeCrop: (token: string, farmId: string, id: string) =>
    request<{ removed: 'deleted' | 'hidden' }>(`/crops/${id}`, { method: 'DELETE', token, farmId }),

  // ── People with Google access (needs people.manage) ──

  people: (token: string, farmId: string) => request<PeopleList>('/people', { token, farmId }),

  invitePerson: (token: string, farmId: string, email: string, access: AccessInput) =>
    request<unknown>('/people/invites', { method: 'POST', body: { email, ...access }, token, farmId }),

  updateInvite: (token: string, farmId: string, id: string, access: AccessInput) =>
    request<unknown>(`/people/invites/${id}`, { method: 'PATCH', body: access, token, farmId }),

  removeInvite: (token: string, farmId: string, id: string) =>
    request<void>(`/people/invites/${id}`, { method: 'DELETE', token, farmId }),

  /** Give a worker who signs in with Google a member role (they stop being a worker); 'worker' changes nothing. */
  setWorkerRole: (token: string, farmId: string, workerId: string, access: AccessInput) =>
    request<unknown>(`/people/workers/${workerId}`, { method: 'PATCH', body: access, token, farmId }),

  updatePerson: (token: string, farmId: string, id: string, access: AccessInput) =>
    request<unknown>(`/people/${id}`, { method: 'PATCH', body: access, token, farmId }),

  removePerson: (token: string, farmId: string, id: string) =>
    request<void>(`/people/${id}`, { method: 'DELETE', token, farmId }),

  // ── Owner records (sales, customers, plantings, trees) ──

  /** One trip: everything the Sales, Plantings and Trees screens show; with `since` (the time a previous copy gave), only what changed. */
  records: (token: string, farmId: string, since?: string) =>
    request<RecordsSnapshot>(since ? `/records?since=${encodeURIComponent(since)}` : '/records', { token, farmId }),

  createSale: (token: string, farmId: string, body: Body) =>
    request<SaleView>('/sales', { method: 'POST', body, token, farmId }),
  updateSale: (token: string, farmId: string, id: string, body: Body, version?: number) =>
    request<SaleView>(`/sales/${id}`, { method: 'PATCH', body, token, farmId, version }),
  deleteSale: (token: string, farmId: string, id: string) =>
    request<void>(`/sales/${id}`, { method: 'DELETE', token, farmId }),

  createExpense: (token: string, farmId: string, body: Body) =>
    request<ExpenseView>('/expenses', { method: 'POST', body, token, farmId }),
  updateExpense: (token: string, farmId: string, id: string, body: Body, version?: number) =>
    request<ExpenseView>(`/expenses/${id}`, { method: 'PATCH', body, token, farmId, version }),
  deleteExpense: (token: string, farmId: string, id: string) =>
    request<void>(`/expenses/${id}`, { method: 'DELETE', token, farmId }),
  /** Every expense as a spreadsheet (CSV text), oldest first. */
  expensesCsv: (token: string, farmId: string) => request<string>('/expenses/export.csv', { token, farmId, raw: true }),

  createCustomer: (token: string, farmId: string, body: Body) =>
    request<CustomerView>('/customers', { method: 'POST', body, token, farmId }),
  updateCustomer: (token: string, farmId: string, id: string, body: Body, version?: number) =>
    request<CustomerView>(`/customers/${id}`, { method: 'PATCH', body, token, farmId, version }),

  createPlanting: (token: string, farmId: string, body: Body) =>
    request<PlantingView>('/plantings', { method: 'POST', body, token, farmId }),
  updatePlanting: (token: string, farmId: string, id: string, body: Body, version?: number) =>
    request<PlantingView>(`/plantings/${id}`, { method: 'PATCH', body, token, farmId, version }),
  deletePlanting: (token: string, farmId: string, id: string) =>
    request<void>(`/plantings/${id}`, { method: 'DELETE', token, farmId }),

  createTree: (token: string, farmId: string, body: Body) =>
    request<TreeView>('/trees', { method: 'POST', body, token, farmId }),
  updateTree: (token: string, farmId: string, id: string, body: Body, version?: number) =>
    request<TreeView>(`/trees/${id}`, { method: 'PATCH', body, token, farmId, version }),
  /** Latest photos from every kind of entry (default: the last 30 days). */
  photoFeed: (token: string, farmId: string, q: { to?: string; from?: string; kind?: PhotoFeedKind } = {}) => {
    const qs = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => !!e[1])).toString();
    return request<PhotoFeed>(`/photo-feed${qs ? `?${qs}` : ''}`, { token, farmId });
  },
  /** Photos of any age by label; `cursor` for the next page. */
  photoSearch: (token: string, farmId: string, q: PhotoQuery & { cursor?: string }) => {
    const qs = new URLSearchParams(Object.entries(q).flatMap(([k, v]) => (v ? [[k, String(v)]] : []))).toString();
    return request<PhotoSearchPage>(`/photo-feed/search?${qs}`, { token, farmId });
  },
  /** Crops, places and months with photos, and the starred ones. */
  photoAlbums: (token: string, farmId: string) => request<PhotoAlbums>('/photo-feed/albums', { token, farmId }),
  /** Fix a photo's crop or place, or star it. */
  labelPhoto: (token: string, farmId: string, photoId: string, body: PhotoLabelChange) =>
    request<PhotoLabels & { id: string }>(`/photo-feed/${photoId}/labels`, { method: 'PATCH', body, token, farmId }),

  createTreeCheck: (token: string, farmId: string, treeId: string, body: Body) =>
    request<TreeCheckView>(`/trees/${treeId}/checks`, { method: 'POST', body, token, farmId }),
};

/**
 * The photo is no longer on the phone (e.g. the web app was closed before it
 * was sent, so the browser dropped it). Retrying can't help.
 */
export class PhotoMissingError extends Error {
  constructor() {
    super('Photo was no longer on the phone');
    this.name = 'PhotoMissingError';
  }
}

/**
 * PUT a file with XMLHttpRequest, the one browser and React Native API that
 * reports how much has been sent (`upload.onprogress`; fetch can't). Gives
 * up after `ms` like `fetchWithin`. Answers the HTTP status; throws on no
 * answer.
 */
function putWithProgress(signed: SignedUpload, body: Blob, ms: number, onProgress: (sent: number) => void): Promise<{ ok: boolean; status: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(signed.method, signed.uploadUrl);
    for (const [k, v] of Object.entries(signed.headers)) xhr.setRequestHeader(k, v);
    xhr.timeout = ms;
    xhr.upload.onprogress = (e: ProgressEvent) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total));
    };
    xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status });
    xhr.onerror = () => reject(new Error('no answer'));
    xhr.ontimeout = () => reject(new TimedOut(ms));
    xhr.onabort = () => reject(new Error('aborted'));
    xhr.send(body);
  });
}

/**
 * Send a local photo (file:// or blob: URI) to a signed storage URL.
 * `onProgress` (0–1) makes it go with XMLHttpRequest, so the phone can show
 * how far it got (lib/uploadStatus.ts); without it, plain fetch.
 */
export async function uploadPhoto(signed: SignedUpload, localUri: string, onProgress?: (sent: number) => void): Promise<string> {
  let file: Blob;
  try {
    // Reading a local photo needs no signal: if it fails, the photo is gone.
    file = await readPhoto(localUri);
  } catch {
    throw new PhotoMissingError();
  }
  try {
    const res =
      onProgress && typeof XMLHttpRequest === 'function'
        ? await putWithProgress(signed, file, UPLOAD_TIMEOUT_MS, onProgress)
        : await fetchWithin(signed.uploadUrl, { method: signed.method, headers: signed.headers, body: file }, UPLOAD_TIMEOUT_MS);
    if (!res.ok) throw new ApiError('Photo upload failed', res.status);
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError('No internet connection', 0);
  }
  return signed.publicUrl;
}

/** A full-size original gets this long to reach Google Drive. */
export const DRIVE_TIMEOUT_MS = 180_000;

/** The bytes as base64 (the Drive script takes JSON). */
export function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Send one original to the farm's Google Drive with its ticket. Plain text
 * body, so a browser sends it without a CORS preflight (Apps Script answers
 * none). Throws ApiError: status 0 when there's no signal, else the refusal.
 */
export async function sendToDrive(ticket: DriveTicket, blob: Blob, type: string): Promise<void> {
  const { uploadUrl, ...fields } = ticket;
  const data = await toBase64(blob);
  let res: Response;
  try {
    res = await fetchWithin(uploadUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...fields, type, data }) }, DRIVE_TIMEOUT_MS);
  } catch {
    throw new ApiError('No internet connection', 0);
  }
  const out = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !out?.ok) throw new ApiError(`Google Drive refused the photo (${out?.error ?? res.status})`, res.ok ? 400 : res.status);
}
