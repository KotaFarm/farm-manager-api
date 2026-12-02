// The service worker (web/sw.js) run against fake browser caches and network.
const { readFileSync } = jest.requireActual<{ readFileSync(path: string, encoding: 'utf8'): string }>('fs');
const root = jest.requireActual<{ cwd(): string }>('process').cwd();

type Res = { ok: boolean; status: number; body: string; clone(): Res };
const res = (body: string, status = 200): Res => ({ ok: status < 400, status, body, clone: () => res(body, status) });
const key = (r: string | { url: string }) => (typeof r === 'string' ? r : new URL(r.url).pathname);

const ORIGIN = 'https://farm.example';
const PRECACHE = ['/', '/_expo/static/js/web/entry-aaa.js', '/manifest.json'];

function load(version: string, stores = new Map<string, Map<string, Res>>()) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const network = jest.fn(async (r: string | { url: string }) => res(`net:${key(r)}`));
  const open = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name)!;
    return {
      match: async (r: string | { url: string }) => store.get(key(r)),
      put: async (r: string | { url: string }, value: Res) => void store.set(key(r), value),
    };
  };
  const caches = {
    open: async (name: string) => open(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (r: string | { url: string }) => {
      for (const store of stores.values()) if (store.has(key(r))) return store.get(key(r));
      return undefined;
    },
  };
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => (listeners[type] = fn),
    skipWaiting: jest.fn(async () => {}),
    clients: { claim: jest.fn(async () => {}) },
  };
  const source = readFileSync(`${root}/web/sw.js`, 'utf8')
    .replace("'__VERSION__'", JSON.stringify(version))
    .replace('__PRECACHE__', JSON.stringify(PRECACHE));
  new Function('self', 'caches', 'fetch', 'URL', source)(self, caches, network, URL);

  const lifecycle = async (type: 'install' | 'activate') => {
    let done: Promise<unknown> = Promise.resolve();
    listeners[type]({ waitUntil: (p: Promise<unknown>) => (done = p) });
    return done;
  };
  const request = async (path: string, init: { method?: string; mode?: string; origin?: string } = {}) => {
    let answer: Promise<Res> | undefined;
    listeners.fetch({
      request: { url: `${init.origin ?? ORIGIN}${path}`, method: init.method ?? 'GET', mode: init.mode ?? 'cors' },
      respondWith: (p: Promise<Res>) => (answer = p),
    });
    return answer;
  };
  return { self, stores, network, lifecycle, request };
}

test('install saves this build, reusing unchanged hashed files from the last version', async () => {
  const stores = new Map([['app-v1', new Map([['/_expo/static/js/web/entry-aaa.js', res('old copy')]])]]);
  const sw = load('v2', stores);
  await sw.lifecycle('install');
  const saved = stores.get('app-v2')!;
  expect([...saved.keys()].sort()).toEqual([...PRECACHE].sort());
  expect(saved.get('/_expo/static/js/web/entry-aaa.js')!.body).toBe('old copy');
  expect(sw.network.mock.calls.map((c) => c[0])).toEqual(['/', '/manifest.json']);
  expect(sw.self.skipWaiting).toHaveBeenCalled();
});

test('install fails (keeping the old version) if a file is missing', async () => {
  const sw = load('v2');
  sw.network.mockImplementation(async (r) => res('', key(r) === '/manifest.json' ? 404 : 200));
  await expect(sw.lifecycle('install')).rejects.toThrow('/manifest.json: 404');
  expect(sw.self.skipWaiting).not.toHaveBeenCalled();
});

test('activate keeps this version and the one before, and takes over open pages', async () => {
  const stores = new Map(['app-v1', 'other', 'app-v2', 'app-v3'].map((n) => [n, new Map<string, Res>()]));
  const sw = load('v3', stores);
  await sw.lifecycle('activate');
  expect([...stores.keys()]).toEqual(['other', 'app-v2', 'app-v3']);
  expect(sw.self.clients.claim).toHaveBeenCalled();
});

test('opening the app is answered from the saved page, with no network', async () => {
  const sw = load('v1');
  await sw.lifecycle('install');
  sw.network.mockClear();
  expect((await sw.request('/sales', { mode: 'navigate' }))!.body).toBe('net:/');
  expect(sw.network).not.toHaveBeenCalled();
});

test('plain pages beside the app (privacy policy) are left to the browser', async () => {
  const sw = load('v1');
  await sw.lifecycle('install');
  expect(await sw.request('/privacy.html', { mode: 'navigate' })).toBeUndefined();
});

test('opening the app before anything is saved goes to the network', async () => {
  const sw = load('v1');
  expect((await sw.request('/sales', { mode: 'navigate' }))!.body).toBe('net:/sales');
});

test('hashed files: saved copy first, else downloaded once and saved', async () => {
  const sw = load('v1', new Map([['app-v0', new Map([['/assets/a.png', res('saved')]])]]));
  expect((await sw.request('/assets/a.png'))!.body).toBe('saved');
  expect((await sw.request('/_expo/static/js/web/sales-b.js'))!.body).toBe('net:/_expo/static/js/web/sales-b.js');
  expect(sw.stores.get('app-v1')!.has('/_expo/static/js/web/sales-b.js')).toBe(true);
  expect(sw.network).toHaveBeenCalledTimes(1);
});

test('failed downloads are passed on but not saved', async () => {
  const sw = load('v1');
  sw.network.mockResolvedValueOnce(res('gone', 404));
  expect((await sw.request('/_expo/static/js/web/x.js'))!.status).toBe(404);
  expect(sw.stores.get('app-v1')?.has('/_expo/static/js/web/x.js')).toBeFalsy();
});

test('leaves API calls, other sites, writes and unknown files to the browser', async () => {
  const sw = load('v1');
  expect(await sw.request('/v1/zones', { origin: 'https://api.example' })).toBeUndefined();
  expect(await sw.request('/_expo/static/js/web/x.js', { method: 'POST' })).toBeUndefined();
  expect(await sw.request('/robots.txt')).toBeUndefined();
  expect((await sw.request('/manifest.json'))!.body).toBe('net:/manifest.json');
});
