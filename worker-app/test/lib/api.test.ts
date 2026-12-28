import { Platform } from 'react-native';
import { ApiError, NO_INTERNET, deviceKey, SERVER_UNREACHABLE, appHeaders, DRIVE_TIMEOUT_MS, PhotoMissingError, READ_RETRY_MS, REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS, api, errorMessage, sendToDrive, toBase64, uploadPhoto } from '../../src/lib/api';

const mockConstants: { expoConfig: { version?: string } | null } = { expoConfig: { version: '1.4.0' } };
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockConstants.expoConfig;
    },
  },
}));

function reply(status: number, body?: unknown, raw?: string) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => raw ?? (body === undefined ? '' : JSON.stringify(body)),
  };
}

const mockReport = jest.fn();
jest.mock('../../src/lib/errors', () => ({ reportError: (e: unknown) => mockReport(e) }));

/** Run a call while the read retry's wait passes at once (fake timers); resolves to its answer or error. */
async function settled<T>(call: Promise<T>): Promise<T | ApiError> {
  const out = call.catch((e: ApiError) => e);
  await jest.advanceTimersByTimeAsync(READ_RETRY_MS);
  return out;
}

let fetchMock: jest.Mock;

/** Every API call gets no answer; the health check (`reportIfRefused`) answers only when `serverUp`. */
function noAnswer(serverUp: boolean, failure: Error = new TypeError('Failed to fetch')) {
  fetchMock.mockImplementation((url: string) => (url.endsWith('/v1/health') && serverUp ? Promise.resolve(reply(200)) : Promise.reject(failure)));
}
beforeEach(() => {
  fetchMock = jest.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

describe('api client', () => {
  test('the expense spreadsheet comes back as text', async () => {
    fetchMock.mockResolvedValue(reply(200, undefined, 'Date,Category\r\n'));
    expect(await api.expensesCsv('gtok', 'f1')).toBe('Date,Category\r\n');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/v1/expenses/export.csv');
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ Authorization: 'Bearer gtok', 'X-Farm-Id': 'f1' });
  });

  test('an expense bill (PDF) is signed by the expense upload', async () => {
    fetchMock.mockResolvedValue(reply(200, { uploadUrl: 'u' }));
    await api.signExpenseFile('gtok', 'application/pdf', 'f1');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/v1/expenses/upload');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ contentType: 'application/pdf' });
  });

  test('owner calls send the Google token and the farm id', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.recordLogin('gtok');
    await api.myFarms('gtok');
    await api.workers('gtok', 'f1');
    await api.addWorker('gtok', 'f1', 'Ramesh', '1234');
    await api.updateWorker('gtok', 'f1', 'w1', { active: false });
    await api.inviteWorker('gtok', 'f1', 'r@gmail.com', { name: 'Ramesh' });
    await api.joinCode('gtok', 'f1');
    await api.newJoinCode('gtok', 'f1');
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1].method, c[1].body])).toEqual([
      ['http://localhost:3000/v1/auth/login-event', 'POST', '{}'],
      ['http://localhost:3000/v1/farms', 'GET', undefined],
      ['http://localhost:3000/v1/workers', 'GET', undefined],
      ['http://localhost:3000/v1/workers', 'POST', JSON.stringify({ name: 'Ramesh', pin: '1234' })],
      ['http://localhost:3000/v1/workers/w1', 'PATCH', JSON.stringify({ active: false })],
      ['http://localhost:3000/v1/workers/invite', 'POST', JSON.stringify({ email: 'r@gmail.com', name: 'Ramesh' })],
      ['http://localhost:3000/v1/workers/join-code', 'GET', undefined],
      ['http://localhost:3000/v1/workers/join-code', 'POST', undefined],
    ]);
    expect(fetchMock.mock.calls[1][1].headers).toEqual({ ...appHeaders(), Authorization: 'Bearer gtok' });
    expect(fetchMock.mock.calls[2][1].headers).toEqual({ ...appHeaders(), Authorization: 'Bearer gtok', 'X-Farm-Id': 'f1' });
  });

  test('people calls go to /people with the farm id', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.people('gtok', 'f1');
    await api.invitePerson('gtok', 'f1', 'a@b.co', { role: 'manager' });
    await api.updateInvite('gtok', 'f1', '8', { role: 'office' });
    await api.removeInvite('gtok', 'f1', '8');
    await api.updatePerson('gtok', 'f1', '2', { role: 'manager' });
    await api.removePerson('gtok', 'f1', '2');
    await api.setWorkerRole('gtok', 'f1', 'w1', { role: 'viewer' });
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1].method, c[1].body])).toEqual([
      ['http://localhost:3000/v1/people', 'GET', undefined],
      ['http://localhost:3000/v1/people/invites', 'POST', JSON.stringify({ email: 'a@b.co', role: 'manager' })],
      ['http://localhost:3000/v1/people/invites/8', 'PATCH', JSON.stringify({ role: 'office' })],
      ['http://localhost:3000/v1/people/invites/8', 'DELETE', undefined],
      ['http://localhost:3000/v1/people/2', 'PATCH', JSON.stringify({ role: 'manager' })],
      ['http://localhost:3000/v1/people/2', 'DELETE', undefined],
      ['http://localhost:3000/v1/people/workers/w1', 'PATCH', JSON.stringify({ role: 'viewer' })],
    ]);
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ ...appHeaders(), Authorization: 'Bearer gtok', 'X-Farm-Id': 'f1' });
  });

  test('delete my account: DELETE /auth/me with the Google token, no farm', async () => {
    fetchMock.mockResolvedValue(reply(204, ''));
    await api.deleteAccount('gtok');
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/v1/auth/me');
    expect(fetchMock.mock.calls[0][1].method).toBe('DELETE');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ ...appHeaders(), Authorization: 'Bearer gtok' });
  });

  test('push devices: PUT to register or switch, DELETE by phone address, Google token only', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.savePushDevice('gtok', { token: 'ExponentPushToken[a]', platform: 'ios', sales: false });
    await api.removePushDevice('gtok', 'ExponentPushToken[a]');
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1].method, c[1].body])).toEqual([
      ['http://localhost:3000/v1/push-devices', 'PUT', JSON.stringify({ token: 'ExponentPushToken[a]', platform: 'ios', sales: false })],
      ['http://localhost:3000/v1/push-devices/ExponentPushToken%5Ba%5D', 'DELETE', undefined],
    ]);
    expect(fetchMock.mock.calls[1][1].headers).toEqual({ ...appHeaders(), Authorization: 'Bearer gtok' });
  });

  test('worker push: PUT to register for the Monday message, DELETE by phone address', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.saveWorkerPush('wtok', { token: 'ExponentPushToken[w]', platform: 'android' });
    await api.removeWorkerPush('wtok', 'ExponentPushToken[w]');
    expect(fetchMock.mock.calls.map((c) => [c[0], c[1].method, c[1].body])).toEqual([
      ['http://localhost:3000/v1/worker-push', 'PUT', JSON.stringify({ token: 'ExponentPushToken[w]', platform: 'android' })],
      ['http://localhost:3000/v1/worker-push/ExponentPushToken%5Bw%5D', 'DELETE', undefined],
    ]);
  });

  test('owner record calls: one-trip copy, then create / edit / delete each kind', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    const b = { x: 1 };
    await api.records('gtok', 'f1');
    await api.createSale('gtok', 'f1', b);
    await api.updateSale('gtok', 'f1', '3', b);
    await api.deleteSale('gtok', 'f1', '3');
    await api.createCustomer('gtok', 'f1', b);
    await api.updateCustomer('gtok', 'f1', '4', b);
    await api.createPlanting('gtok', 'f1', b);
    await api.updatePlanting('gtok', 'f1', '5', b);
    await api.deletePlanting('gtok', 'f1', '5');
    await api.createTree('gtok', 'f1', b);
    await api.updateTree('gtok', 'f1', '6', b);
    await api.createTreeCheck('gtok', 'f1', '6', b);
    await api.createExpense('gtok', 'f1', b);
    await api.updateExpense('gtok', 'f1', '8', b, 3);
    await api.deleteExpense('gtok', 'f1', '8');
    await api.records('gtok', 'f1', '2026-12-04T10:00:00.000Z');
    await api.updateSale('gtok', 'f1', '3', b, 2);
    const body = JSON.stringify(b);
    expect(fetchMock.mock.calls.map((c) => [c[0].replace('http://localhost:3000/v1', ''), c[1].method, c[1].body])).toEqual([
      ['/records', 'GET', undefined],
      ['/sales', 'POST', body],
      ['/sales/3', 'PATCH', body],
      ['/sales/3', 'DELETE', undefined],
      ['/customers', 'POST', body],
      ['/customers/4', 'PATCH', body],
      ['/plantings', 'POST', body],
      ['/plantings/5', 'PATCH', body],
      ['/plantings/5', 'DELETE', undefined],
      ['/trees', 'POST', body],
      ['/trees/6', 'PATCH', body],
      ['/trees/6/checks', 'POST', body],
      ['/expenses', 'POST', body],
      ['/expenses/8', 'PATCH', body],
      ['/expenses/8', 'DELETE', undefined],
      ['/records?since=2026-12-04T10%3A00%3A00.000Z', 'GET', undefined],
      ['/sales/3', 'PATCH', body],
    ]);
    // An edit made over a known version says so; others don't.
    expect(fetchMock.mock.calls[16][1].headers['If-Match']).toBe('2');
    expect(fetchMock.mock.calls[13][1].headers['If-Match']).toBe('3');
    expect(fetchMock.mock.calls[2][1].headers['If-Match']).toBeUndefined();
    expect(fetchMock.mock.calls.every((c) => c[1].headers['X-Farm-Id'] === 'f1')).toBe(true);
  });

  test('sends JSON with the token and returns the body', async () => {
    fetchMock.mockResolvedValue(reply(201, { id: '1' }));
    const payload = { activityDate: '2026-11-29', clientId: 'c', lines: [] };
    expect(await api.createActivity('tok', payload)).toEqual({ id: '1' });
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/v1/activities', {
      method: 'POST',
      headers: { ...appHeaders(), 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
      body: JSON.stringify(payload),
      signal: expect.any(AbortSignal),
    });
  });

  test('GETs have no body and no content type', async () => {
    fetchMock.mockResolvedValue(reply(200, []));
    await api.zones('tok');
    await api.activityTypes('tok');
    await api.recentActivities('tok');
    await api.recentActivities('tok', 5);
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      'http://localhost:3000/v1/zones',
      'http://localhost:3000/v1/activity-types',
      'http://localhost:3000/v1/activities?limit=20',
      'http://localhost:3000/v1/activities?limit=5',
    ]);
    expect(fetchMock.mock.calls[0][1]).toEqual({ method: 'GET', headers: { ...appHeaders(), Authorization: 'Bearer tok' }, body: undefined, signal: expect.any(AbortSignal) });
  });

  test('photo search, albums and labels', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.photoSearch('gtok', 'f1', { q: 'okra oct', cropId: '5', month: '', starred: true, cursor: undefined });
    await api.photoAlbums('gtok', 'f1');
    await api.labelPhoto('gtok', 'f1', 'work:12', { cropId: null });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      'http://localhost:3000/v1/photo-feed/search?q=okra+oct&cropId=5&starred=true',
      'http://localhost:3000/v1/photo-feed/albums',
      'http://localhost:3000/v1/photo-feed/work:12/labels',
    ]);
    expect(fetchMock.mock.calls[2][1]).toMatchObject({ method: 'PATCH', body: '{"cropId":null}' });
  });

  test('photo feed: farm, and only the filters given', async () => {
    fetchMock.mockResolvedValue(reply(200, { items: [] }));
    await api.photoFeed('gtok', 'f1');
    await api.photoFeed('gtok', 'f1', { to: '2026-11-01', from: '2026-10-03', kind: 'tree' });
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      'http://localhost:3000/v1/photo-feed',
      'http://localhost:3000/v1/photo-feed?to=2026-11-01&from=2026-10-03&kind=tree',
    ]);
    expect(fetchMock.mock.calls[0][1].headers['X-Farm-Id']).toBe('f1');
  });

  test('work log: a page at a time, the farm named', async () => {
    fetchMock.mockResolvedValue(reply(200, { data: [], nextCursor: null }));
    await api.workLog('gtok', 'f1');
    await api.workLog('gtok', 'f1', '2026-12-08|5');
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      'http://localhost:3000/v1/activities?paged=true&limit=60',
      'http://localhost:3000/v1/activities?paged=true&limit=60&cursor=2026-12-08%7C5',
    ]);
    expect(fetchMock.mock.calls[0][1].headers['X-Farm-Id']).toBe('f1');
  });

  test('crop endpoints (owner Crops screen)', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.allCrops('gtok', 'f1');
    await api.addCrop('gtok', 'f1', { name: 'Kiwi', localName: 'कीवी' });
    await api.updateCrop('gtok', 'f1', '5', { active: false });
    await api.removeCrop('gtok', 'f1', '5');
    expect(fetchMock.mock.calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      'GET http://localhost:3000/v1/crops?all=true',
      'POST http://localhost:3000/v1/crops',
      'PATCH http://localhost:3000/v1/crops/5',
      'DELETE http://localhost:3000/v1/crops/5',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ name: 'Kiwi', localName: 'कीवी' });
    expect(fetchMock.mock.calls[2][1].headers['X-Farm-Id']).toBe('f1');
  });

  test('asks whether new farms can be set up', async () => {
    fetchMock.mockResolvedValue(reply(200, { open: false }));
    expect(await api.farmSignup('gtok')).toEqual({ open: false });
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:3000/v1/farms/signup');
  });

  test('farm setup endpoints (new farm, profile, fields, work types)', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.createFarm('gtok', { name: 'Green Acres', fields: ['Orchard'] });
    await api.farmProfile('gtok', 'f1');
    await api.updateFarmProfile('gtok', 'f1', { area: 4, areaUnit: 'acre' });
    await api.allZones('gtok', 'f1');
    await api.addZone('gtok', 'f1', { name: 'Orchard', area: 1.5 });
    await api.updateZone('gtok', 'f1', '3', { active: false });
    await api.fillZoneHindi('gtok', 'f1');
    await api.allActivityTypes('gtok', 'f1');
    await api.addActivityType('gtok', 'f1', { name: 'Mulching' });
    await api.updateActivityType('gtok', 'f1', '4', { localName: 'मल्चिंग' });
    expect(fetchMock.mock.calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      'POST http://localhost:3000/v1/farms',
      'GET http://localhost:3000/v1/farms/profile',
      'PATCH http://localhost:3000/v1/farms/profile',
      'GET http://localhost:3000/v1/zones?includeInactive=true',
      'POST http://localhost:3000/v1/zones',
      'PATCH http://localhost:3000/v1/zones/3',
      'POST http://localhost:3000/v1/zones/hindi',
      'GET http://localhost:3000/v1/activity-types?includeInactive=true',
      'POST http://localhost:3000/v1/activity-types',
      'PATCH http://localhost:3000/v1/activity-types/4',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ name: 'Green Acres', fields: ['Orchard'] });
    expect(fetchMock.mock.calls[0][1].headers['X-Farm-Id']).toBeUndefined();
    expect(fetchMock.mock.calls[2][1].headers['X-Farm-Id']).toBe('f1');
  });

  test('farm definition endpoints (infrastructure, documents)', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.allAssets('gtok', 'f1');
    await api.addAsset('gtok', 'f1', { kind: 'tubewell', name: 'Tubewell 1' });
    await api.updateAsset('gtok', 'f1', '7', { working: false });
    await api.documents('gtok', 'f1');
    await api.documentUpload('gtok', 'f1', 'application/pdf');
    await api.addDocument('gtok', 'f1', { title: 'Khasra', kind: 'land_record' });
    await api.updateDocument('gtok', 'f1', '1', { title: 'Khasra 2026' });
    await api.deleteDocument('gtok', 'f1', '1');
    expect(fetchMock.mock.calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      'GET http://localhost:3000/v1/farm-assets?all=true',
      'POST http://localhost:3000/v1/farm-assets',
      'PATCH http://localhost:3000/v1/farm-assets/7',
      'GET http://localhost:3000/v1/farm-documents',
      'POST http://localhost:3000/v1/farm-documents/upload',
      'POST http://localhost:3000/v1/farm-documents',
      'PATCH http://localhost:3000/v1/farm-documents/1',
      'DELETE http://localhost:3000/v1/farm-documents/1',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[4][1].body)).toEqual({ contentType: 'application/pdf' });
    expect(fetchMock.mock.calls[7][1].headers['X-Farm-Id']).toBe('f1');
  });

  test('shareable harvest report', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.harvestShareStatus('gtok', 'f1');
    await api.harvestShare('gtok', 'f1', '2026-10-01', '2026-12-15');
    await api.harvestShare('gtok', 'f1', '2026-10-01', '2026-12-15', true);
    await api.harvestShareSaved('gtok', 'f1');
    fetchMock.mockResolvedValueOnce(reply(204, null));
    await api.deleteHarvestShare('gtok', 'f1', '5');
    expect(fetchMock.mock.calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      'GET http://localhost:3000/v1/reports/harvest-share',
      'POST http://localhost:3000/v1/reports/harvest-share',
      'POST http://localhost:3000/v1/reports/harvest-share',
      'GET http://localhost:3000/v1/reports/harvest-share/saved',
      'DELETE http://localhost:3000/v1/reports/harvest-share/saved/5',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ from: '2026-10-01', to: '2026-12-15', photos: false });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ from: '2026-10-01', to: '2026-12-15', photos: true });
  });

  test('harvest endpoints', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.crops('tok');
    await api.recentHarvests('tok');
    await api.recentHarvests('gtok', 5, 'f1');
    await api.farmHarvests('tok');
    await api.farmHarvests('gtok', 7, 'f1');
    await api.createHarvest('tok', { harvestDate: '2026-11-29', clientId: 'c', cropId: '17', weightKg: 2 });
    await api.deleteHarvest('gtok', 'f1', '9');
    await api.updateHarvest('tok', '9', { weightKg: 3 });
    await api.deleteActivity('tok', '4');
    await api.harvestReport('gtok', 'f1', 'crop');
    await api.harvestReport('gtok', 'f1', 'month', '2026-11-01');
    await api.signPhotoUpload('gtok', 'image/jpeg', 'f1');
    await api.driveTicket('gtok', 'https://s/p.jpg', 'image/heic', 'f1');
    await api.labourReport('gtok', 'f1', 'worker');
    await api.labourReport('gtok', 'f1', 'zone', '2026-11-01');
    await api.farmHealth('gtok', 'f1');
    await api.farmHealth('gtok', 'f1', '2026-11-30');
    await api.farmReview('gtok', 'f1');
    await api.assistStatus('gtok', 'f1');
    await api.readHarvestPhoto('gtok', 'f1', 'QUJD', 'image/jpeg');
    await api.tellWork('gtok', 'f1', 'nirai 2 ghante');
    await api.tasks('gtok', 'f1');
    await api.addTask('gtok', 'f1', { title: 'Fix', assigneeIds: ['u2'] });
    await api.updateTask('gtok', 'f1', '5', { reopen: true });
    await api.deleteTask('gtok', 'f1', '5');
    await api.completeTask('gtok', 'f1', '5', { doneOn: '2026-12-05' });
    await api.sendUsage('tok', { events: [], platform: 'ios', appVersion: undefined });
    await api.usageSummary('gtok', 'f1');
    await api.usageSummary('gtok', 'f1', 7);
    expect(fetchMock.mock.calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      'GET http://localhost:3000/v1/crops',
      'GET http://localhost:3000/v1/harvests?limit=20',
      'GET http://localhost:3000/v1/harvests?limit=5',
      'GET http://localhost:3000/v1/harvests/farm?days=2',
      'GET http://localhost:3000/v1/harvests/farm?days=7',
      'POST http://localhost:3000/v1/harvests',
      'DELETE http://localhost:3000/v1/harvests/9',
      'PATCH http://localhost:3000/v1/harvests/9',
      'DELETE http://localhost:3000/v1/activities/4',
      'GET http://localhost:3000/v1/reports/harvest?groupBy=crop',
      'GET http://localhost:3000/v1/reports/harvest?groupBy=month&from=2026-11-01',
      'POST http://localhost:3000/v1/uploads/photo',
      'POST http://localhost:3000/v1/uploads/drive-original',
      'GET http://localhost:3000/v1/reports/labour?groupBy=worker',
      'GET http://localhost:3000/v1/reports/labour?groupBy=zone&from=2026-11-01',
      'GET http://localhost:3000/v1/farm-health',
      'GET http://localhost:3000/v1/farm-health?week=2026-11-30',
      'GET http://localhost:3000/v1/farm-review',
      'GET http://localhost:3000/v1/assist',
      'POST http://localhost:3000/v1/assist/harvest-photo',
      'POST http://localhost:3000/v1/assist/tell-work',
      'GET http://localhost:3000/v1/tasks',
      'POST http://localhost:3000/v1/tasks',
      'PATCH http://localhost:3000/v1/tasks/5',
      'DELETE http://localhost:3000/v1/tasks/5',
      'POST http://localhost:3000/v1/tasks/5/done',
      'POST http://localhost:3000/v1/usage',
      'GET http://localhost:3000/v1/usage?days=30',
      'GET http://localhost:3000/v1/usage?days=7',
    ]);
    expect(fetchMock.mock.calls[10][1].headers['X-Farm-Id']).toBe('f1');
    expect(fetchMock.mock.calls[2][1].headers).toEqual({ ...appHeaders(), Authorization: 'Bearer gtok', 'X-Farm-Id': 'f1' });
    expect(fetchMock.mock.calls[4][1].headers['X-Farm-Id']).toBe('f1');
    expect(fetchMock.mock.calls[9][1].headers['X-Farm-Id']).toBe('f1');
  });

  test('worker login endpoints need no token', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.deviceSetup({ joinCode: 'ABCD' });
    await api.login({ joinCode: 'ABCD' }, 'w1', '1234');
    await api.signPhotoUpload('tok', 'image/jpeg');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ ...appHeaders(), 'Content-Type': 'application/json' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ joinCode: 'ABCD', workerId: 'w1', pin: '1234' });
    expect(fetchMock.mock.calls[2][0]).toBe('http://localhost:3000/v1/uploads/photo');
  });

  test('the default farm signs in by its slug (old phones with its code too); other farms by their code', () => {
    const farm = { id: 'f1', name: 'Kovana', slug: 'kovana' };
    expect(deviceKey({ farm, workers: [] })).toEqual({ farm: 'kovana' });
    expect(deviceKey({ joinCode: 'OLD-CODE', farm, workers: [] })).toEqual({ farm: 'kovana' });
    expect(deviceKey({ joinCode: 'DEMO-CODE', farm: { ...farm, slug: 'demo' }, workers: [] })).toEqual({ joinCode: 'DEMO-CODE' });
  });

  test('Google sign-in for workers and Link Google', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.workerGoogleLogin('gtok');
    await api.linkGoogle('gtok', 'wtok');
    await api.renewLogin('wtok');
    await api.renameMe('wtok', 'Yogi');
    expect(fetchMock.mock.calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      'POST http://localhost:3000/v1/worker-auth/google',
      'POST http://localhost:3000/v1/worker-auth/link-google',
      'POST http://localhost:3000/v1/worker-auth/renew',
      'PATCH http://localhost:3000/v1/worker-auth/me',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[3][1].body)).toEqual({ name: 'Yogi' });
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer wtok');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer gtok');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ workerToken: 'wtok' });
  });

  test('sign-in codes by SMS: ask for one, then trade Firebase\'s token for a login', async () => {
    fetchMock.mockResolvedValue(reply(200, {}));
    await api.sendCode({ joinCode: 'ABCD' }, 'w1');
    await api.codeLogin({ joinCode: 'ABCD' }, 'w1', 'idtok');
    await api.sendCode({ farm: 'kovana' }, 'w1', '98765 43210');
    expect(fetchMock.mock.calls.map((c) => `${c[1].method} ${c[0]}`)).toEqual([
      'POST http://localhost:3000/v1/worker-auth/code',
      'POST http://localhost:3000/v1/worker-auth/code-login',
      'POST http://localhost:3000/v1/worker-auth/code',
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ joinCode: 'ABCD', workerId: 'w1' });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ joinCode: 'ABCD', workerId: 'w1', idToken: 'idtok' });
    expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ farm: 'kovana', workerId: 'w1', phone: '98765 43210' });
  });

  test('turns API errors into readable ApiErrors', async () => {
    fetchMock.mockResolvedValueOnce(reply(401, { statusCode: 401, error: { message: 'Wrong PIN — 4 tries left' } }));
    await expect(api.login({ joinCode: 'A' }, 'w', '0000')).rejects.toMatchObject({ message: 'Wrong PIN — 4 tries left', status: 401 });
    fetchMock.mockResolvedValueOnce(reply(500, undefined, '<html>oops</html>'));
    await expect(api.zones('t')).rejects.toMatchObject({ message: 'Something went wrong (500)', status: 500 });
    fetchMock.mockResolvedValueOnce(reply(204));
    expect(await api.zones('t')).toBeNull();
  });

  test('every call says which app is calling (version from app.json, platform)', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, []));
    await api.zones('t');
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ 'X-App-Version': '1.4.0', 'X-App-Platform': Platform.OS });
    // Version unknown: say nothing rather than a made-up one (never refused).
    mockConstants.expoConfig = null;
    expect(appHeaders()).toEqual({ 'X-App-Platform': Platform.OS });
    mockConstants.expoConfig = { version: '1.4.0' };
  });

  test('a web browser that is online gets "couldn\'t reach the server", not "no internet", and Sentry hears of it', async () => {
    // Dec 2026: the API's CORS answer refused every PATCH; the browser was online but the app said "No internet".
    const os = Platform.OS;
    const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
    Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
    try {
      mockReport.mockClear();
      jest.useFakeTimers();
      // The server is up (its health check answers) but refused the call: a bug, reported.
      noAnswer(true);
      const err = await settled(api.setWorkerRole('t', 'f1', 'fbea5b3d-5562-4b44-a463-d9ea9a5aa65d', { role: 'manager' }));
      expect(err).toMatchObject({ message: SERVER_UNREACHABLE, status: 0, retryable: true });
      // The check is a plain no-cors GET, which needs no CORS permission.
      expect(fetchMock.mock.calls[1]).toEqual([expect.stringMatching(/\/v1\/health$/), expect.objectContaining({ method: 'GET', mode: 'no-cors', cache: 'no-store' })]);
      // Method and path only, ids blanked (one Sentry issue, no personal data).
      expect((mockReport.mock.calls[0][0] as Error).message).toBe('Unreachable: PATCH /people/workers/:id (TypeError: Failed to fetch)');
      // A read is tried once more before it counts as unreachable.
      expect(await settled(api.zones('t'))).toMatchObject({ message: SERVER_UNREACHABLE });
      expect((mockReport.mock.calls[1][0] as Error).message).toBe('Unreachable: GET /zones (TypeError: Failed to fetch)');
      // Offline browser: the honest "No internet", and nothing reported.
      Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true });
      fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
      expect(await settled(api.zones('t'))).toMatchObject({ message: NO_INTERNET, status: 0 });
      Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true });
      expect(await settled(api.zones('t'))).toMatchObject({ message: NO_INTERNET, status: 0 });
      expect(mockReport).toHaveBeenCalledTimes(2);
      jest.useRealTimers();
      // A refusal the server did send is shown as it is.
      fetchMock.mockResolvedValueOnce(reply(403, { statusCode: 403, error: { code: 'ROLE_CANT', message: 'Your role can\'t do this.' } }));
      await expect(api.zones('t')).rejects.toMatchObject({ message: "Your role can't do this.", status: 403 });
    } finally {
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
      if (nav) Object.defineProperty(globalThis, 'navigator', nav);
    }
  });

  describe('a read that fails at once is tried once more', () => {
    // Dec 2026 (Sentry KOVANA-APP-3): Safari on an iPhone, back after 24 minutes in the
    // background, failed GET /records 27 ms after waking with "TypeError: Load failed"
    // on a connection it had kept while asleep. The same call worked a minute before.
    const os = Platform.OS;
    const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    beforeEach(() => {
      jest.useFakeTimers();
      mockReport.mockClear();
      Object.defineProperty(Platform, 'OS', { value: 'web', configurable: true });
      Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
    });
    afterEach(() => {
      jest.useRealTimers();
      Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
      if (nav) Object.defineProperty(globalThis, 'navigator', nav);
    });

    test('Safari waking up: the first GET /records fails, the second answers, nothing is shown or reported', async () => {
      const snapshot = { at: '2026-12-06T12:38:18Z', full: false, sales: [] };
      fetchMock.mockRejectedValueOnce(new TypeError('Load failed')).mockResolvedValueOnce(reply(200, snapshot));
      const call = api.records('t', 'f1', '2026-12-06T12:13:52.330Z');
      // Not sent again straight away: the phone gets a moment to reconnect.
      await jest.advanceTimersByTimeAsync(READ_RETRY_MS - 1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(await call).toEqual(snapshot);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock.mock.calls[1]).toEqual([fetchMock.mock.calls[0][0], { ...fetchMock.mock.calls[0][1], signal: expect.any(AbortSignal) }]);
      expect(mockReport).not.toHaveBeenCalled();
    });

    test('still failing the second time while the server answers: unreachable, reported once', async () => {
      noAnswer(true, new TypeError('Load failed'));
      expect(await settled(api.records('t', 'f1'))).toMatchObject({ message: SERVER_UNREACHABLE, status: 0 });
      expect(fetchMock).toHaveBeenCalledTimes(3); // the read, its retry, the health check
      expect(mockReport).toHaveBeenCalledTimes(1);
      expect((mockReport.mock.calls[0][0] as Error).message).toBe('Unreachable: GET /records (TypeError: Load failed)');
    });

    test('the phone lost its connection (the health check gets no answer either): shown, never reported', async () => {
      // Dec 2026 (Sentry KOVANA-APP-5/6/7): an iPhone in Safari dropped GET /harvests and
      // GET /activities ("Load failed") and a NetworkError in the same second, the browser
      // still saying it was online. Every browser's wording, none of them a bug.
      for (const failure of [new TypeError('Load failed'), new TypeError('Failed to fetch'), new TypeError('NetworkError when attempting to fetch resource.'), new DOMException('A network error occurred.', 'NetworkError'), new DOMException('The operation was aborted.', 'AbortError')]) {
        noAnswer(false, failure);
        expect(await settled(api.recentHarvests('t', 20, 'f1'))).toMatchObject({ message: SERVER_UNREACHABLE, status: 0 });
        expect(await settled(api.createActivity('t', {} as never))).toMatchObject({ message: SERVER_UNREACHABLE, status: 0 });
      }
      expect(mockReport).not.toHaveBeenCalled();
    });

    test('a tab in the background is not checked or reported (the browser cuts its calls off)', async () => {
      const doc = Object.getOwnPropertyDescriptor(globalThis, 'document');
      Object.defineProperty(globalThis, 'document', { value: { visibilityState: 'hidden' }, configurable: true });
      try {
        noAnswer(true);
        expect(await settled(api.createActivity('t', {} as never))).toMatchObject({ status: 0 });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(mockReport).not.toHaveBeenCalled();
      } finally {
        if (doc) Object.defineProperty(globalThis, 'document', doc);
        else delete (globalThis as { document?: unknown }).document;
      }
    });

    test('app-use events that get no answer are not reported (they wait and go with the next batch)', async () => {
      // Dec 2026 (Sentry KOVANA-APP-4): Chrome on a Mac failed POST /usage with "Failed to fetch"
      // a second after opening More, while the API answered every other call, POST /usage included.
      noAnswer(true);
      const batch = { events: [], platform: 'web', appVersion: undefined };
      expect(await settled(api.sendUsage('t', batch, 'f1'))).toMatchObject({ message: SERVER_UNREACHABLE, status: 0, keepQueued: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(mockReport).not.toHaveBeenCalled();
      // A call someone is waiting on still reports.
      expect(await settled(api.createActivity('t', {} as never))).toMatchObject({ status: 0 });
      expect(mockReport).toHaveBeenCalledTimes(1);
    });

    test('writes are never sent twice (the outbox retries them)', async () => {
      noAnswer(false, new TypeError('Load failed'));
      expect(await settled(api.createActivity('t', {} as never))).toMatchObject({ status: 0 });
      expect(fetchMock.mock.calls.filter(([url]) => !String(url).endsWith('/v1/health'))).toHaveLength(1);
    });

    test('a read that already waited out the time limit is not tried again', async () => {
      // The server is up (health answers) but this call never answers: too slow, worth knowing.
      fetchMock.mockImplementation((url: string, init: { signal: AbortSignal }) =>
        url.endsWith('/v1/health')
          ? Promise.resolve(reply(200))
          : new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
      );
      const done = api.records('t', 'f1').catch((e: ApiError) => e);
      await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + READ_RETRY_MS);
      expect(await done).toMatchObject({ status: 0 });
      expect(fetchMock).toHaveBeenCalledTimes(2); // the read (not tried again) and the health check
      expect((mockReport.mock.calls[0][0] as Error).message).toBe('Unreachable: GET /records (TimedOut: no answer in 20 s)');
    });
  });

  test('a phone (not web) with no answer says no internet', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    await expect(api.createActivity('t', {} as never)).rejects.toMatchObject({ message: NO_INTERNET, status: 0 });
  });

  test('no connection → status 0, retryable', async () => {
    jest.useFakeTimers();
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));
    const err = (await settled(api.zones('t'))) as ApiError;
    jest.useRealTimers();
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.retryable).toBe(true);
    expect(new ApiError('x', 503).retryable).toBe(true);
    expect(new ApiError('x', 400).retryable).toBe(false);
    // Queued changes wait out a login renewal or an app update (426); refusals don't.
    expect(new ApiError('Please update', 426)).toMatchObject({ retryable: false, keepQueued: true });
    expect(new ApiError('x', 401).keepQueued).toBe(true);
    expect(new ApiError('x', 0).keepQueued).toBe(true);
    expect(new ApiError('x', 400).keepQueued).toBe(false);
  });

  test('errorMessage understands every error shape the API sends', () => {
    expect(errorMessage({ error: { message: ['a', 'b'] } })).toBe('a, b');
    expect(errorMessage({ error: 'Internal server error' })).toBe('Internal server error');
    expect(errorMessage({ message: 'm' })).toBe('m');
    expect(errorMessage({ error: { message: 42 } })).toBeUndefined();
    expect(errorMessage(null)).toBeUndefined();
  });
});

describe('uploadPhoto', () => {
  const signed = {
    uploadUrl: 'https://s/upload?token=t', method: 'PUT' as const,
    headers: { 'Content-Type': 'image/jpeg' }, publicUrl: 'https://s/public/p.jpg',
  };

  test('reads the local file and PUTs it to the signed URL', async () => {
    const blob = { size: 3 };
    fetchMock
      .mockResolvedValueOnce({ blob: async () => blob })
      .mockResolvedValueOnce({ ok: true });
    expect(await uploadPhoto(signed, 'file:///p.jpg')).toBe('https://s/public/p.jpg');
    expect(fetchMock).toHaveBeenLastCalledWith('https://s/upload?token=t', { method: 'PUT', headers: signed.headers, body: blob, signal: expect.any(AbortSignal) });
  });

  test('storage refusing the file is an ApiError with its status', async () => {
    fetchMock.mockResolvedValueOnce({ blob: async () => ({}) }).mockResolvedValueOnce({ ok: false, status: 413 });
    await expect(uploadPhoto(signed, 'file:///p.jpg')).rejects.toMatchObject({ status: 413 });
  });

  test('network trouble is status 0', async () => {
    fetchMock.mockResolvedValueOnce({ blob: async () => ({}) }).mockRejectedValueOnce(new Error('offline'));
    await expect(uploadPhoto(signed, 'file:///p.jpg')).rejects.toMatchObject({ status: 0 });
  });

  test('a photo the phone no longer has is PhotoMissingError, not "no signal"', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(uploadPhoto(signed, 'blob:https://app/gone')).rejects.toBeInstanceOf(PhotoMissingError);
  });

  test('an upload that never finishes gives up and counts as no signal', async () => {
    jest.useFakeTimers();
    fetchMock.mockResolvedValueOnce({ blob: async () => ({}) }).mockImplementationOnce(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
    );
    const done = uploadPhoto(signed, 'file:///p.jpg');
    const check = expect(done).rejects.toMatchObject({ status: 0 });
    await jest.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS);
    await check;
    jest.useRealTimers();
  });
});

describe('uploadPhoto with progress (XMLHttpRequest)', () => {
  const signed = { uploadUrl: 'https://s/upload', method: 'PUT' as const, headers: { 'Content-Type': 'image/jpeg' }, publicUrl: 'https://s/public/p.jpg' };
  type Fake = {
    method?: string; url?: string; headers: Record<string, string>; timeout: number; body?: unknown; status: number;
    upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void };
    onload?: () => void; onerror?: () => void; ontimeout?: () => void; onabort?: () => void;
  };
  let xhr: Fake;
  let finish: (x: Fake) => void;
  const real = (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest;
  beforeEach(() => {
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = function FakeXhr(this: Fake) {
      xhr = this;
      this.headers = {};
      this.upload = {};
      this.status = 0;
    } as unknown;
    const proto = (globalThis as unknown as { XMLHttpRequest: { prototype: Record<string, unknown> } }).XMLHttpRequest.prototype;
    proto.open = function (this: Fake, m: string, u: string) { this.method = m; this.url = u; };
    proto.setRequestHeader = function (this: Fake, k: string, v: string) { this.headers[k] = v; };
    proto.send = function (this: Fake, body: unknown) { this.body = body; finish(this); };
    fetchMock.mockResolvedValueOnce({ blob: async () => ({ size: 9 }) });
  });
  afterEach(() => {
    (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest = real;
  });

  test('PUTs the file and reports how much has gone', async () => {
    const seen: number[] = [];
    finish = (x) => {
      x.upload.onprogress?.({ lengthComputable: false, loaded: 1, total: 0 });
      x.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 9 });
      x.upload.onprogress?.({ lengthComputable: true, loaded: 12, total: 9 });
      x.status = 200;
      x.onload?.();
    };
    expect(await uploadPhoto(signed, 'file:///p.jpg', (n) => seen.push(n))).toBe('https://s/public/p.jpg');
    expect(xhr).toMatchObject({ method: 'PUT', url: 'https://s/upload', headers: { 'Content-Type': 'image/jpeg' }, timeout: UPLOAD_TIMEOUT_MS, body: { size: 9 } });
    expect(seen).toEqual([1 / 3, 1]);
  });

  test('storage refusing it keeps its status', async () => {
    finish = (x) => {
      x.status = 413;
      x.onload?.();
    };
    await expect(uploadPhoto(signed, 'file:///p.jpg', () => undefined)).rejects.toMatchObject({ status: 413 });
  });

  test.each([['onerror'], ['ontimeout'], ['onabort']] as const)('%s counts as no signal', async (event) => {
    finish = (x) => x[event]?.();
    await expect(uploadPhoto(signed, 'file:///p.jpg', () => undefined)).rejects.toMatchObject({ status: 0 });
  });
});

describe('time limit', () => {
  test('an API call that never answers gives up and counts as no signal', async () => {
    jest.useFakeTimers();
    fetchMock.mockImplementationOnce(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))),
    );
    const done = api.zones('tok');
    const check = expect(done).rejects.toMatchObject({ status: 0, retryable: true });
    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await check;
    jest.useRealTimers();
  });
});

describe('sendToDrive', () => {
  class FakeReader {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    error: Error | null = null;
    readAsDataURL(b: Blob) {
      void b.arrayBuffer().then((buf) => {
        this.result = `data:${b.type};base64,${btoa(String.fromCharCode(...new Uint8Array(buf)))}`;
        this.onload?.();
      });
    }
  }
  beforeAll(() => {
    (globalThis as { FileReader?: unknown }).FileReader = FakeReader;
  });
  const ticket = { uploadUrl: 'https://script/exec', folder: 'Harvest_Images', name: 'Kovana app 2026-12-05 abc.jpg', expires: 99, signature: 'sig' };
  const blob = new Blob(['hi'], { type: 'image/jpeg' });

  test('posts the ticket and the base64 bytes as plain text (no CORS preflight)', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) });
    await sendToDrive(ticket, blob, 'image/jpeg');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://script/exec');
    expect(init.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' });
    expect(JSON.parse(init.body)).toEqual({ folder: 'Harvest_Images', name: ticket.name, expires: 99, signature: 'sig', type: 'image/jpeg', data: 'aGk=' });
    expect(DRIVE_TIMEOUT_MS).toBeGreaterThan(UPLOAD_TIMEOUT_MS);
  });

  test('a refusal says why; an error page is its status; no signal is status 0', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ ok: false, error: 'forbidden' }) });
    await expect(sendToDrive(ticket, blob, 'image/jpeg')).rejects.toMatchObject({ status: 400, message: expect.stringContaining('forbidden') });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 500, json: async () => { throw new Error('html'); } });
    await expect(sendToDrive(ticket, blob, 'image/jpeg')).rejects.toMatchObject({ status: 500 });
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await expect(sendToDrive(ticket, blob, 'image/jpeg')).rejects.toMatchObject({ status: 0 });
  });

  test('a file that cannot be read fails', async () => {
    const real = globalThis.FileReader;
    class Broken {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      error = new Error('unreadable');
      readAsDataURL() {
        setTimeout(() => this.onerror?.(), 0);
      }
    }
    globalThis.FileReader = Broken as unknown as typeof FileReader;
    try {
      await expect(toBase64(blob)).rejects.toThrow('unreadable');
    } finally {
      globalThis.FileReader = real;
    }
  });
});
