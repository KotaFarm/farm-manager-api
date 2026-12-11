import type { Collections, Op } from '../../src/lib/records/ops';
import { EMPTY } from '../../src/lib/records/ops';
import type { RecordsAccess } from '../../src/lib/records/access';

/** Mutable stand-in for useRecords in screen tests. */
export const recordsState: {
  ready: boolean;
  data: Collections;
  pending: Set<string>;
  errors: Map<string, string>;
  ops: Op[];
  syncedAt: string | null;
  syncing: boolean;
  lastError: string | null;
  online: boolean;
  runs: number;
  can: RecordsAccess;
  waiting: number;
  change: jest.Mock;
  discard: jest.Mock;
  refresh: jest.Mock;
  newClientId: jest.Mock;
  latest: () => { data: Collections };
} = {
  ready: true,
  data: EMPTY,
  pending: new Set(),
  errors: new Map(),
  ops: [],
  syncedAt: null,
  syncing: false,
  lastError: null,
  online: true,
  runs: 0,
  can: { sales: true, plantings: true, fixEntries: true, trees: true, expenses: true },
  waiting: 0,
  change: jest.fn(async () => undefined),
  discard: jest.fn(async () => undefined),
  refresh: jest.fn(async () => undefined),
  newClientId: jest.fn(() => 'cid-1'),
  latest: () => ({ data: recordsState.data }),
};
export const useRecords = () => recordsState;
