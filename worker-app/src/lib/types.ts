/** Shapes the Farm Manager API sends and receives (ids are digit strings). */

export interface Farm {
  id: string;
  name: string;
  slug: string;
  /** The farm's IANA time zone ("Asia/Kolkata"): entry days are counted in it. Missing from older APIs and saved logins: India. */
  timezone?: string;
}

export interface WorkerSummary {
  id: string;
  name: string;
  /** Last digits of their mobile number ("••••3210") when they can get a sign-in code by SMS (only behind a farm code). */
  phoneEnd?: string | null;
  /** They can get a sign-in code by SMS (a number is saved). Without `phoneEnd` they type their number first. */
  sms?: boolean;
}

/** A sign-in code was asked for: the saved number for Firebase to text, and its last digits to show. */
export interface CodeRequest {
  phone: string;
  sentTo: string;
  expiresAt: string;
  resendAfterSeconds: number;
}

/**
 * Which farm a worker phone signs in to: the farm code typed once, or (no
 * code) the default farm's slug, for a farm whose workers sign in without one.
 */
export type FarmKey = { joinCode: string } | { farm: string };

/** A phone set up for a farm: via its join code, or the default farm with no code (`joinCode` missing). */
export interface Device {
  joinCode?: string;
  farm: Farm;
  workers: WorkerSummary[];
}

/** The worker logged in on this phone. */
export interface Session {
  token: string;
  expiresAt: string;
  worker: WorkerSummary;
  farm: Farm;
  /** What this worker may use. Missing on logins saved by older app versions. */
  permissions?: Permission[];
  /** True when this worker signed in with Google or linked it, so "Link Google" is hidden. */
  google?: boolean;
}

/** POST /people/:id/preview: an Owner's read-only one-hour login as one member (e.g. one Manager). */
export interface MemberPreview {
  token: string;
  expiresAt: string;
  member: { id: string; name: string };
  /** Their role on the farm now. */
  role: MemberRole | string;
  permissions: Permission[];
  preview: true;
}

export interface Zone {
  id: string;
  name: string;
  /** Hindi name workers see, e.g. "भिंडी खेत" (older API answers have none). */
  localName?: string | null;
  crop: { id: string; name: string } | null;
}

export interface ActivityType {
  id: string;
  name: string;
  localName: string | null;
  icon: string | null;
}

export interface Crop {
  id: string;
  name: string;
  /** Hindi name, e.g. "भिंडी". */
  localName: string | null;
  category?: string;
  /** Harvests the whole farm logged in the last 30 days (`GET /crops`; missing from older answers). */
  recentHarvests?: number;
}

/** A crop on the owner's Crops screen (`GET /crops?all=true`). */
export interface ManagedCrop extends Crop {
  /** false: hidden from pickers; its records keep it. */
  active: boolean;
  /** How many harvests, sales, plantings, trees and fields use it. 0 = Remove deletes it. */
  uses: number;
  /** The owner's own remarks (variety, seed source…). Only the Crops screen gets them; missing from older saved lists. */
  notes?: string | null;
  /** One public line for the farm's website. Missing from older saved lists. */
  description?: string | null;
  /** The description in Hindi (filled in by the server; the owner may change it). */
  localDescription?: string | null;
  /** Days a picking stays sellable (website stock); null = a common-sense default. */
  shelfLifeDays?: number | null;
  /** Stock on the website set by hand; null/missing = worked out from harvests and sales. */
  stockOverride?: StockOverride | null;
}

/** The owner's manual stock for a crop on the website. */
export type StockOverride = 'AVAILABLE' | 'OUT_OF_STOCK';

export interface CropInput {
  name?: string;
  /** Empty or left as it was while `name` changes: the server fills it in from the English. */
  localName?: string;
  /** One public line for the website; empty clears it. */
  description?: string;
  /** Empty or left as it was while `description` changes: the server fills it in. */
  localDescription?: string;
  /** Empty string clears them. */
  notes?: string;
  /** null goes back to automatic. */
  stockOverride?: StockOverride | null;
  active?: boolean;
}

export interface Catalog {
  zones: Zone[];
  activityTypes: ActivityType[];
  crops: Crop[];
}

export interface LineInput {
  activityTypeId: string;
  zoneId?: string;
  workerCount: number;
  hoursEach: number;
}

export interface CreateActivityPayload {
  activityDate: string;
  clientId: string;
  description?: string;
  latitude?: number;
  longitude?: number;
  lines: LineInput[];
  photos?: { url: string; source: 'SUPABASE'; caption?: string }[];
  /** Owners only: the worker who did it. */
  workerId?: string;
  /** Owners only: a temporary hire who isn't a registered worker ("Other"), by name. */
  otherWorker?: string;
}

export interface ActivityLineView {
  id: string;
  activityType: { id: string; name: string; localName: string | null };
  zone: { id: string; name: string; localName?: string | null } | null;
  workerCount: number;
  hoursEach: number;
  labourHours: number;
  notes?: string | null;
}

/** One page of the farm's work log, newest first. */
export interface WorkLogPage {
  data: ActivityView[];
  nextCursor: string | null;
}

export interface ActivityView {
  id: string;
  activityDate: string;
  description: string | null;
  clientId: string | null;
  enteredByLabel: string;
  /** The worker it was saved for or by (null: a member's own entry or a temporary hire). */
  worker?: { id: string; name: string } | null;
  /** A temporary hire's name ("Other" on Add work). */
  otherWorker?: string | null;
  photos: { url: string; caption?: string | null }[];
  lines: ActivityLineView[];
  labourHours: number;
  /** When it was saved (ISO); a worker may fix it for 24 hours after. Old saved copies have none. */
  createdAt?: string;
}

export type Grade = 'HIGH' | 'MEDIUM' | 'LOW';

export interface CreateHarvestPayload {
  harvestDate: string;
  clientId: string;
  cropId: string;
  weightKg: number;
  quality?: Grade;
  notes?: string;
  photos?: { url: string; source: 'SUPABASE' }[];
}

export interface HarvestView {
  id: string;
  harvestDate: string;
  crop: { id: string; name: string; localName: string | null };
  weightKg: number;
  quality: Grade | null;
  notes: string | null;
  clientId: string | null;
  enteredByLabel: string;
  photos: { url: string }[];
  /** When it was saved (ISO); a worker may fix it for 24 hours after. Old saved copies have none. */
  createdAt?: string;
}

/** A harvest in the farm's list (`GET /harvests/farm`): everyone's, read only for others'; no note. */
export interface FarmHarvestView {
  id: string;
  harvestDate: string;
  crop: { id: string; name: string; localName: string | null };
  weightKg: number;
  quality: Grade | null;
  enteredByLabel: string;
  photos: { url: string }[];
  createdAt: string;
  /** The caller entered it. */
  mine: boolean;
}

/** A change to a harvest: a worker changes kg, grade or note on their own; Owners and Managers may also change the day and crop. */
export interface HarvestFix {
  weightKg?: number;
  quality?: Grade | null;
  notes?: string | null;
  harvestDate?: string;
  cropId?: string;
}

export type HarvestGroup = 'crop' | 'month' | 'grade' | 'worker';

export interface HarvestReport {
  groupBy: HarvestGroup;
  totals: { weightKg: number; count: number };
  groups: { key: string; label: string; weightKg: number; count: number }[];
}

/** `GET /v1/reports/harvest-months`: each crop's kilograms per calendar month, all time, with its best months. */
export interface HarvestMonths {
  /** First month with any harvest (`YYYY-MM`); months before it weren't recorded. */
  since: string | null;
  years: number[];
  /** Most kilograms first. */
  crops: {
    cropId: string;
    name: string;
    localName: string | null;
    weightKg: number;
    count: number;
    /** Twelve, January first. */
    months: { month: number; weightKg: number; count: number; years: { year: number; weightKg: number }[] }[];
    /** Best months (1-12), biggest first; picked by the API. */
    best: number[];
  }[];
}

/** `GET /v1/reports/sale-prices`: each crop's price per kg per calendar month, all time, with the months that paid best. */
export interface SalePrices {
  /** First month with a sale that has kilograms (`YYYY-MM`); months before it weren't recorded. */
  since: string | null;
  years: number[];
  /** Most kilograms sold first. */
  crops: {
    cropId: string;
    name: string;
    localName: string | null;
    /** All time: rupees ÷ kilograms. */
    perKg: number;
    kg: number;
    count: number;
    /** Twelve, January first. `thin`: under 1 kg sold, drawn faint, never best. */
    months: {
      month: number;
      perKg: number | null;
      kg: number;
      count: number;
      low: number | null;
      high: number | null;
      thin: boolean;
      years: { year: number; perKg: number }[];
    }[];
    /** Months (1-12) that paid best, highest first; picked by the API. */
    best: number[];
  }[];
}

/** `GET /v1/reports/harvest-share`: shareable harvest reports this week. */
export interface HarvestShareStatus {
  perWeek: number;
  used: number;
  left: number;
  /** When the count starts again (Monday, India time). */
  resetsAt: string;
  /** Claude writes the words (else plain words from the numbers). */
  ai: boolean;
}

/** `POST /v1/reports/harvest-share`: the report picture and its words. */
export interface HarvestShare {
  /** The card (PNG), a signed link good for about a week. */
  url: string;
  from: string;
  to: string;
  title: string;
  headline: string;
  highlights: string[];
  weightKg: number;
  ai: boolean;
  /** Harvest photos drawn on the card (0 when none was asked for or none was good enough; older APIs leave it out). */
  photos?: number;
  /** A saved report for the same days and records: shown again, not counted. */
  cached?: boolean;
  left: number;
  perWeek: number;
}

/** `GET /v1/reports/harvest-share/saved`: a report kept on the farm, its link fresh each time. */
export interface HarvestShareSaved {
  id: string;
  from: string;
  to: string;
  title: string;
  headline: string;
  weightKg: number;
  photos: number;
  ai: boolean;
  url: string;
  /** The farm day it was made. */
  madeOn: string;
}

export type LabourGroup = 'worker' | 'activityType' | 'zone' | 'crop' | 'month';

export interface LabourReport {
  groupBy: LabourGroup;
  totals: { labourHours: number; lineCount: number; entryCount: number };
  groups: { key: string; label: string; labourHours: number; lineCount: number; entryCount: number }[];
}

/** One part of the farm in the weekly farm health report (a field, a place, a crop or the whole farm). */
export interface FarmHealthGroup {
  key: string;
  label: string;
  /** Compared with the week before; 'new' when there was no report for it then. */
  verdict: 'improving' | 'steady' | 'attention' | 'new';
  summary: string;
  /** Things to look at in the field this week. */
  checks: string[];
  /** A few of the photos it was judged on (signed links), with what was seen in each. */
  photos: { url: string; date: string; seen: string }[];
}

/** GET /v1/farm-health: the week's report (null before the first one) and the weeks that have one, newest first. */
export interface FarmHealthView {
  /** Whether reports are written for this farm (missing from older APIs: treat as on). */
  on?: boolean;
  report: {
    weekStart: string;
    photos: number;
    createdAt: string;
    overall: string;
    groups: FarmHealthGroup[];
    /** Harvest photos whose scale reading differs from the weight typed in. */
    mismatches: string[];
  } | null;
  weeks: string[];
}

/** A status light of the monthly farm review, in the API's order. */
export interface FarmReviewLight {
  area: 'water' | 'soil' | 'crops' | 'harvests' | 'sales' | 'trees' | 'records';
  level: 'good' | 'watch' | 'risk';
  line: string;
}

/** GET /v1/farm-review: the latest monthly farm review (null before the first one). The app shows the lights and the crop lines. */
export interface FarmReviewView {
  on: boolean;
  review: {
    id: string;
    createdAt: string;
    headline: string;
    /** Empty on reviews written before the lights. */
    status: FarmReviewLight[];
    crops: { cropId: string; name: string; verdict: string; line: string; detail: string }[];
    /** The full report in Documents (a signed link), when filed. */
    documentUrl: string | null;
  } | null;
}

export interface SignedUpload {
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  publicUrl: string;
}

/** A one-file ticket to send a photo's full-size original to the farm's Google Drive (POST /v1/uploads/drive-original). */
export interface DriveTicket {
  uploadUrl: string;
  folder: string;
  name: string;
  expires: number;
  signature: string;
}

// ── Owner screens (Google sign-in) ─────────────────────────

/** 'office' is shown as Admin (see lib/permissions.ts). */
export type MemberRole = 'owner' | 'manager' | 'office' | 'viewer';

/** Read or Write on one area (see lib/permissions.ts). */
export type Permission = `${'field' | 'sales' | 'team' | 'hours' | 'setup'}:${'read' | 'write'}`;

/** A farm the signed-in owner belongs to (GET /farms). */
export interface MemberFarm extends Farm {
  role: MemberRole | string;
  /** What this person may do here. Missing on farms saved by older app versions. */
  permissions?: Permission[];
}

/** A person with Google access to the farm (GET /people). */
export interface FarmPerson {
  id: string;
  email: string | null;
  name: string | null;
  lastLoginAt: string | null;
  role: MemberRole;
  permissions: Permission[];
  isYou: boolean;
}

export interface FarmInvite {
  id: string;
  email: string;
  role: MemberRole;
  permissions: Permission[];
}

export interface PeopleList {
  members: FarmPerson[];
  invites: FarmInvite[];
}

/** A role on People & roles: a member role, or Worker (Google sign-in to a worker account). */
export type PeopleRole = MemberRole | 'worker';

/** The role to give someone. 'worker' moves a member or invite to a worker record. */
export interface AccessInput {
  role: PeopleRole;
}

/** A worker as owners see them (GET /workers). */
export interface ManagedWorker {
  id: string;
  name: string;
  active: boolean;
  lastLoginAt: string | null;
  locked: boolean;
  /** Their PIN is an old 4- or 5-digit one: give them a new 6-digit PIN. */
  shortPin?: boolean;
  /** Field access for this worker (usually Write). */
  permissions?: Permission[];
  /** Gmail they can sign in with, if the owner added one. */
  email?: string | null;
  /** True once they have signed in with Google. */
  googleLinked?: boolean;
  /** Mobile number for sign-in codes by SMS (+91…), if the owner added one. */
  phone?: string | null;
  /** False when an owner added them by Gmail and they have no PIN yet (Google only). */
  hasPin?: boolean;
}

/** People & roles → Worker: the worker who gets the Gmail (an existing one, or a new name). */
export interface WorkerInvite {
  workerId?: string;
  name?: string;
}

export interface JoinCode {
  /** Null when the farm has no readable code yet. */
  code: string | null;
  createdAt: string | null;
}

export interface WorkerPatch {
  name?: string;
  pin?: string;
  /** Gmail for Google sign-in; '' removes it. */
  email?: string;
  /** Mobile number for sign-in codes by SMS; '' removes it. */
  phone?: string;
  active?: boolean;
  permissions?: Permission[];
}

// ── Owner records: sales, customers, plantings, trees ─────

/** Who added a record and who last edited it (the audit trail). */
export interface Audit {
  createdAt: string;
  updatedAt?: string;
  /** Name (or email) of whoever added it; null when nobody was recorded. */
  enteredByLabel: string | null;
  /** Name of whoever last edited it; null when never edited. */
  editedByLabel: string | null;
  /** Goes up on every change; sent back as If-Match when editing (absent on the phone's own unsent rows). */
  version?: number;
}

export interface CropRef {
  id: string;
  name: string;
  localName: string | null;
}

export interface SaleView extends Audit {
  id: string;
  saleDate: string;
  crop: CropRef | null;
  quantityKg: number | null;
  amountInr: number;
  customer: { id: string; name: string } | null;
  /** Sold at a market (someone took produce out to sell); never with a customer. Missing in copies saved before it existed. */
  market?: boolean;
  notes: string | null;
  clientId: string | null;
}

export interface SalePayload {
  saleDate: string;
  cropId?: string | null;
  quantityKg?: number | null;
  amountInr: number;
  customerId?: string | null;
  market?: boolean;
  notes?: string | null;
}

export interface CustomerView extends Audit {
  id: string;
  name: string;
  phone: string | null;
  location: string | null;
  active: boolean;
  clientId?: string | null;
}

export interface CustomerPayload {
  name: string;
  phone?: string | null;
  location?: string | null;
  active?: boolean;
}

export type PlantingMethod = 'TRANSPLANT' | 'NURSERY' | 'OWN_SEED' | 'PURCHASED_SEED';
export type PlantingStatus = 'GROWING' | 'FINISHED';
export type TreeHealth = 'HEALTHY' | 'UNHEALTHY' | 'DEAD';

export interface PhotoView {
  url: string;
  caption?: string | null;
  /** When the photo was taken (from its EXIF), ISO 8601; null or missing when unknown. */
  takenAt?: string | null;
}

export interface PlantingView extends Audit {
  id: string;
  sowDate: string;
  crop: CropRef;
  zone: { id: string; name: string } | null;
  method: PlantingMethod | null;
  status: PlantingStatus | null;
  seedKg: number | null;
  saplings: number | null;
  notes: string | null;
  clientId: string | null;
  photos: PhotoView[];
}

export interface PlantingPayload {
  sowDate: string;
  cropId: string;
  zoneId?: string | null;
  method?: PlantingMethod | null;
  status?: PlantingStatus | null;
  seedKg?: number | null;
  saplings?: number | null;
  notes?: string | null;
}

export interface TreeView extends Audit {
  id: string;
  tag: string;
  crop: CropRef;
  zone: { id: string; name: string } | null;
  taggedDate: string | null;
  health: TreeHealth | null;
  notes: string | null;
  lastCheckDate: string | null;
  clientId: string | null;
}

export interface TreePayload {
  tag: string;
  cropId: string;
  zoneId?: string | null;
  taggedDate?: string | null;
  health?: TreeHealth | null;
  notes?: string | null;
}

export interface TreeCheckView {
  id: string;
  treeId: string;
  checkDate: string;
  notes: string | null;
  clientId: string | null;
  enteredByLabel: string;
  photos: PhotoView[];
  createdAt: string;
}

export interface TreeCheckPayload {
  checkDate: string;
  health?: TreeHealth;
  notes?: string;
}

/** GET /records: everything the owner record screens show, in one trip. */
// ── Farm expenses (Owners and Managers only) ──

/** Keys stored by the API (EXPENSE_CATEGORIES there). The first eight are the Add expense tiles. */
export type ExpenseCategory =
  | 'labour' | 'seeds' | 'fuel' | 'repair' | 'tools' | 'salary' | 'building' | 'other'
  | 'setup' | 'advice' | 'land' | 'farming';

export interface ExpenseView extends Audit {
  id: string;
  spentOn: string;
  amountInr: number;
  category: ExpenseCategory;
  notes: string | null;
  /** false = still to pay. */
  paid: boolean;
  /** The bill: photos and PDF invoices (`pdf`, missing from older APIs: tell by the address). `source` GOOGLE_DRIVE: a Drive page (older sheet rows), opened in Drive, never shown as an image. */
  photos: { url: string; source?: string; caption: string | null; pdf?: boolean }[];
  /** Copied from the farm's expense Google Sheet. */
  fromSheet?: boolean;
  clientId: string | null;
}

export interface RecordsSnapshot {
  at: string;
  /** False when the answer holds only what changed since the `since` asked for; then `deleted` lists removed ids. */
  full?: boolean;
  deleted?: { sales: string[]; plantings: string[]; expenses?: string[] };
  /** Owners and Managers only; missing from older APIs. */
  expenses?: ExpenseView[];
  sales: SaleView[];
  customers: CustomerView[];
  plantings: PlantingView[];
  trees: TreeView[];
  checks: TreeCheckView[];
  crops: Crop[];
  zones: Zone[];
}

// ── Latest photos (GET /photo-feed) ─────────────────────────

export type PhotoFeedKind = 'work' | 'harvest' | 'planting' | 'tree';

export interface PhotoFeedItem {
  id: string;
  kind: PhotoFeedKind;
  url: string;
  caption: string | null;
  /** The entry's day (ISO date). */
  date: string;
  /** When the photo was taken (from the photo itself), null when unknown. */
  takenAt: string | null;
  /** When it reached the server. */
  savedAt?: string;
  /** Where it was taken, when known. */
  latitude?: number | null;
  longitude?: number | null;
  by: string;
  title: string;
  where: string | null;
  note: string | null;
  entryId: string;
  /** Labels (Gagan, Dec 2026: find a photo quickly). Missing on copies an older app saved. */
  crop?: LabelName | null;
  /** Who named the crop: the entry itself, Claude ("ai") or a person. */
  cropBy?: 'entry' | 'ai' | 'person' | null;
  places?: LabelName[];
  starred?: boolean;
}

/** A crop or place as a photo's label. */
export interface LabelName {
  id: string;
  name: string;
  localName: string | null;
}

/** What to look for (GET /photo-feed/search); everything given must match. */
export interface PhotoQuery {
  q?: string;
  cropId?: string;
  zoneId?: string;
  /** YYYY-MM */
  month?: string;
  starred?: boolean;
}

export interface PhotoSearchPage {
  items: PhotoFeedItem[];
  /** All matches; only on the first page. */
  total: number | null;
  nextCursor: string | null;
}

export type PhotoAlbum = LabelName & { count: number; cover: string | null };

/** What there is to browse (GET /photo-feed/albums), most photos first. */
export interface PhotoAlbums {
  crops: PhotoAlbum[];
  places: PhotoAlbum[];
  months: { month: string; count: number }[];
  starred: { count: number; covers: string[] };
}

/** Changes to a photo's labels (PATCH /photo-feed/:id/labels); only what is sent changes. */
export interface PhotoLabelChange {
  cropId?: string | null;
  zoneId?: string | null;
  starred?: boolean;
}

export type PhotoLabels = Required<Pick<PhotoFeedItem, 'crop' | 'cropBy' | 'places' | 'starred'>>;

export interface PhotoFeed {
  from: string;
  to: string;
  items: PhotoFeedItem[];
  /** More photos in this range than one answer holds. */
  more: boolean;
}

/** Which notifications this phone gets (More → Notifications). */
export interface PushPrefs {
  /** The phone's Expo push address. */
  token: string;
  harvests: boolean;
  sales: boolean;
  /** Missing on a phone that registered before expense news (Dec 2026): on, like the server's default. */
  expenses?: boolean;
}

/** What the app sends to register a phone or change its switches. */
export interface PushDeviceInput {
  token: string;
  platform: 'ios' | 'android';
  harvests?: boolean;
  sales?: boolean;
  expenses?: boolean;
}

// ── Farm setup (Owners) ──

export type AreaUnit = 'acre' | 'hectare';

/** GET /farms/profile: the farm's name, size and place. */
export interface FarmProfile {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  area: number | null;
  areaUnit: AreaUnit | null;
  /** Village or town and district. */
  place: string | null;
  state: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** What the profile form sends; null clears a value. */
export interface FarmProfileInput {
  name?: string;
  area?: number | null;
  areaUnit?: AreaUnit | null;
  place?: string | null;
  state?: string | null;
  country?: string | null;
}

/** POST /farms: a new farm with the signed-in person as Owner. */
export interface NewFarmInput extends FarmProfileInput {
  name: string;
  fields?: string[];
  crops?: string[];
}

/** A field as the Fields screen sees it (hidden ones too). */
export interface ManagedZone extends Zone {
  active: boolean;
  /** In the farm's area unit. */
  area: number | null;
  /** What this zone is, e.g. "Native trees left to grow wild". */
  description?: string | null;
}

export interface ZoneInput {
  name?: string;
  /** Hindi name; empty asks the API to write it again. */
  localName?: string;
  area?: number | null;
  description?: string;
  active?: boolean;
}

/** Infrastructure: a tubewell, tank, drip line, shade net… (GET /farm-assets). */
export interface FarmAsset {
  id: string;
  kind: string;
  name: string;
  zoneId: string | null;
  sourceId: string | null;
  zone: { id: string; name: string } | null;
  /** The water source feeding an irrigation system. */
  source: { id: string; name: string; kind: string } | null;
  details: string | null;
  working: boolean;
  installedOn: string | null;
  active: boolean;
}

export interface AssetInput {
  kind?: string;
  name?: string;
  zoneId?: string | null;
  sourceId?: string | null;
  details?: string | null;
  working?: boolean;
  active?: boolean;
}

/** A farm paper (Owners only, GET /farm-documents). `url` is a signed link that opens the file. */
/** One species planted in a zone (GET /zone-plants), with plain facts. */
export interface ZonePlant {
  id: string;
  zoneId: string;
  zone: { id: string; name: string; description: string | null };
  /** As the nursery wrote it, e.g. "Kumatth". */
  name: string;
  /** Hindi, e.g. "कुमट". */
  localName: string | null;
  englishName: string | null;
  /** Null when not identified yet. */
  scientificName: string | null;
  /** Saplings planted. */
  count: number | null;
  /** canopy | tree | sub_tree | shrub (PLANT_LAYERS). */
  layer: string | null;
  /** Usual grown height in metres. */
  heightM: number | null;
  /** fast | medium | slow. */
  growth: string | null;
  uses: string | null;
  about: string | null;
  plantedOn: string | null;
  source: string | null;
}

export interface FarmDocument {
  id: string;
  title: string;
  kind: string;
  url: string;
  contentType: string;
  expiresOn: string | null;
  /** The date written on the document itself; null when unknown. */
  datedOn?: string | null;
  /** What the list is sorted by: `datedOn`, else when it was added (older APIs leave it out). */
  date?: string;
  zoneId: string | null;
  assetId: string | null;
  zone: { id: string; name: string } | null;
  asset: { id: string; name: string; kind: string } | null;
  notes: string | null;
  createdAt: string;
}

export interface DocumentInput {
  title?: string;
  kind?: string;
  url?: string;
  contentType?: string;
  expiresOn?: string | null;
  datedOn?: string | null;
  zoneId?: string | null;
  assetId?: string | null;
  notes?: string | null;
}

/** A work type as the Work types screen sees it (hidden ones too). */
export interface ManagedActivityType extends ActivityType {
  active: boolean;
}

export interface ActivityTypeInput {
  name?: string;
  localName?: string;
  active?: boolean;
}

/** One person's use of the app in the period (GET /usage). */
export interface UsagePerson {
  /** `member:<profile id>` or `worker:<worker id>`. */
  key: string;
  label: string;
  kind: 'member' | 'worker';
  lastAt: string;
  activeDays: number;
  screens: number;
  actions: number;
  minutes: number;
}

/** How often a screen was opened or an action done, by how many people. */
export interface UsageCount {
  kind: 'screen' | 'action';
  name: string;
  /** For actions: the screen they were done on. */
  screen: string | null;
  count: number;
  people: number;
  minutes: number;
}

export interface UsageSummary {
  days: number;
  since: string;
  people: UsagePerson[];
  events: UsageCount[];
}

/** "Tell the app" on Add work: the form's fields from what was said (null = not said). */
export interface WorkRead {
  date: string | null;
  workerId: string | null;
  otherWorker: string | null;
  lines: { activityTypeId: string; zoneId: string | null; workerCount: number; hoursEach: number }[];
  note: string | null;
}

// ── Tasks (an Owner gives work to Managers; any one of them marks it done) ──

export interface TaskPerson {
  id: string;
  name: string;
}

export interface TaskView {
  id: string;
  title: string;
  notes: string | null;
  /** Day it should be done by ("2026-12-10T00:00:00.000Z"), or null. */
  dueOn: string | null;
  /** Still open and its day has passed (the API decides, in the farm's time). */
  overdue: boolean;
  assignees: TaskPerson[];
  /** The signed-in person is one of `assignees`. */
  mine: boolean;
  /** The signed-in person may change, open again or delete it (the API decides: Owners, or whoever wrote it). */
  canChange: boolean;
  /** The signed-in person may mark it done (the API decides: its people, whoever wrote it, or an Owner). */
  canFinish: boolean;
  done: boolean;
  doneOn: string | null;
  doneNote: string | null;
  doneAt: string | null;
  doneByLabel: string | null;
  photos: { url: string; caption: string | null; takenAt: string | null }[];
  clientId: string | null;
  enteredByLabel: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** GET /tasks, in the order to show (open first, soonest day first; then done, latest first). Owners get every task and who they can give one to; others only theirs and no one. */
export interface TasksAnswer {
  data: TaskView[];
  assignees: TaskPerson[];
}

/** Writing or changing a task. Null clears. No `assigneeIds` on a new one: it is for the writer (all a Manager may do). */
export interface TaskInput {
  title?: string;
  notes?: string | null;
  assigneeIds?: string[];
  dueOn?: string | null;
  reopen?: boolean;
  clientId?: string;
}

/** Marking a task done (sent from the outbox with the photos). */
export interface TaskDonePayload {
  clientId: string;
  doneOn: string;
  note?: string;
}

// ── Today (GET /today) ──────────────────────────────────────

/** Who worked on the farm today, for the owner's Today tab. */
export interface TodayWork {
  /** YYYY-MM-DD the numbers are for (India; a saved copy from another day is not shown). */
  date: string;
  hours: number;
  kg: number;
  /** Everyone with an entry today, most hours first (the API orders it). */
  people: { key: string; name: string; hours: number; kg: number }[];
}

/** GET /today: everything Today shows that isn't in the records copy, in one answer. */
export interface TodayAnswer {
  /** The farm's day (India). */
  date: string;
  /** `hours` is null for a role without hours. */
  month: { harvestKg: number; hours: number | null };
  day: { hours: number; kg: number; people: TodayWork['people'] };
  /** As GET /tasks; null for people who don't add field work. */
  tasks: TasksAnswer | null;
  /** The latest few photos of the photo feed. */
  photos: PhotoFeedItem[];
  /** Planting checks; null for people who can't fix plantings. Older APIs leave it out. */
  plantings?: PlantingChecks | null;
  /** "Latest updates", newest first (the API picks and orders them). Older APIs leave it out. */
  updates?: TodayUpdate[];
}

/**
 * One line of Today's "Latest updates" (`GET /today` → `updates`): a sale,
 * a harvest, today's work, a photo update, or a task given or done.
 */
export interface TodayUpdate {
  id: string;
  kind: 'sale' | 'harvest' | 'work' | 'photo' | 'task-done' | 'task-new';
  /** The entry's farm day (YYYY-MM-DD). */
  date: string;
  /** When it happened (ISO moment). */
  at: string;
  title: string;
  by: string | null;
  amountInr: number | null;
  /** A photo to show beside it, or null. */
  photo: string | null;
  entryId: string | null;
  photoKind: 'work' | 'planting' | 'tree' | null;
}

/** A crop or planting the API asks about on Today (`GET /today` → `plantings`). */
export interface PlantingCropRef {
  id: string;
  name: string;
  localName: string | null;
}

/**
 * Today's planting checks, decided by the API: crops harvested lately with
 * no planting logged, and growing plantings whose harvests stopped (or that
 * were never harvested after months) — "still growing?".
 */
export interface PlantingChecks {
  unlogged: { crop: PlantingCropRef; lastHarvest: string }[];
  check: {
    id: string;
    crop: PlantingCropRef;
    zone: { id: string; name: string } | null;
    sowDate: string;
    lastHarvest: string | null;
    reason: 'HARVESTS_STOPPED' | 'NO_HARVEST';
  }[];
}

/** What Claude read from a harvest photo (`POST /assist/harvest-photo`): null = couldn't tell. */
export interface HarvestPhotoRead {
  kg: number | null;
  cropId: string | null;
}
