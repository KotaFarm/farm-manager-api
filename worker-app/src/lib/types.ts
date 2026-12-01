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

export interface Catalog {
  zones: Zone[];
  activityTypes: ActivityType[];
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

export interface SignedUpload {
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  publicUrl: string;
}

// ── Owner screens (Google sign-in) ─────────────────────────

export type MemberRole = 'admin' | 'supervisor';

/** A farm the signed-in owner belongs to (GET /farms). */
export interface MemberFarm extends Farm {
  role: MemberRole | string;
}

/** A worker as owners see them (GET /workers). */
export interface ManagedWorker {
  id: string;
  name: string;
  active: boolean;
  lastLoginAt: string | null;
  locked: boolean;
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
}
