/** Shapes the Farm Manager API sends and receives (ids are digit strings). */

export interface Farm {
  id: string;
  name: string;
  slug: string;
}

export interface WorkerSummary {
  id: string;
  name: string;
}

/** A phone set up for a farm (via its join code). */
export interface Device {
  joinCode: string;
  farm: Farm;
  workers: WorkerSummary[];
}

/** The worker logged in on this phone. */
export interface Session {
  token: string;
  expiresAt: string;
  worker: WorkerSummary;
  farm: Farm;
  /** Features this Employee may use. Missing on logins saved by older app versions. */
  permissions?: Permission[];
}

export interface Zone {
  id: string;
  name: string;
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
  photos?: { url: string; source: 'SUPABASE' }[];
}

export interface ActivityLineView {
  id: string;
  activityType: { id: string; name: string; localName: string | null };
  zone: { id: string; name: string } | null;
  workerCount: number;
  hoursEach: number;
  labourHours: number;
}

export interface ActivityView {
  id: string;
  activityDate: string;
  description: string | null;
  clientId: string | null;
  enteredByLabel: string;
  photos: { url: string }[];
  lines: ActivityLineView[];
  labourHours: number;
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
}

export type HarvestGroup = 'crop' | 'month' | 'grade' | 'worker';

export interface HarvestReport {
  groupBy: HarvestGroup;
  totals: { weightKg: number; count: number };
  groups: { key: string; label: string; weightKg: number; count: number }[];
}

export type LabourGroup = 'worker' | 'activityType' | 'zone' | 'crop' | 'month';

export interface LabourReport {
  groupBy: LabourGroup;
  totals: { labourHours: number; lineCount: number; entryCount: number };
  groups: { key: string; label: string; labourHours: number; lineCount: number; entryCount: number }[];
}

export interface SignedUpload {
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  publicUrl: string;
}

// ── Owner screens (Google sign-in) ─────────────────────────

export type MemberRole = 'admin' | 'manager';

/** One tick box an Admin can give a person (see lib/permissions.ts). */
export type Permission =
  | 'work'
  | 'harvests'
  | 'plantings'
  | 'sales'
  | 'reports'
  | 'entries.edit'
  | 'staff.manage'
  | 'farmCode.reset'
  | 'people.manage'
  | 'setup.manage';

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
  usesPreset: boolean;
  isYou: boolean;
}

export interface FarmInvite {
  id: string;
  email: string;
  role: MemberRole;
  permissions: Permission[];
  usesPreset: boolean;
}

export interface PeopleList {
  members: FarmPerson[];
  invites: FarmInvite[];
}

/** Role plus tick boxes. Leave permissions out to follow the role's preset. */
export interface AccessInput {
  role: MemberRole;
  permissions?: Permission[];
}

/** A worker as owners see them (GET /workers). */
export interface ManagedWorker {
  id: string;
  name: string;
  active: boolean;
  lastLoginAt: string | null;
  locked: boolean;
  /** Features this Employee may use (work, harvests, plantings). */
  permissions?: Permission[];
}

export interface JoinCode {
  /** Null when the farm has no readable code yet. */
  code: string | null;
  createdAt: string | null;
}

export interface WorkerPatch {
  name?: string;
  pin?: string;
  active?: boolean;
  permissions?: Permission[];
}
