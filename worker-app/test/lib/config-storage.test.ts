import AsyncStorage from '@react-native-async-storage/async-storage';
import { KEYS, load, remove, save } from '../../src/lib/storage';

describe('config', () => {
  const original = process.env.EXPO_PUBLIC_API_URL;
  afterEach(() => {
    process.env.EXPO_PUBLIC_API_URL = original;
  });

  test('uses EXPO_PUBLIC_API_URL without trailing slashes', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.example.com//';
    jest.isolateModules(() => {
      expect(require('../../src/lib/config').API_URL).toBe('https://api.example.com');
    });
  });

  test('falls back to localhost for development', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    jest.isolateModules(() => {
      expect(require('../../src/lib/config').API_URL).toBe('http://localhost:3000');
    });
  });
});

describe('default farm (worker sign-in without a farm code)', () => {
  const original = process.env.EXPO_PUBLIC_DEFAULT_FARM;
  afterEach(() => {
    if (original === undefined) delete process.env.EXPO_PUBLIC_DEFAULT_FARM;
    else process.env.EXPO_PUBLIC_DEFAULT_FARM = original;
  });
  const read = () => {
    let value = '';
    jest.isolateModules(() => {
      value = require('../../src/lib/config').DEFAULT_FARM;
    });
    return value;
  };

  test('kovana unless set; "-" turns it off', () => {
    delete process.env.EXPO_PUBLIC_DEFAULT_FARM;
    expect(read()).toBe('kovana');
    process.env.EXPO_PUBLIC_DEFAULT_FARM = ' Other ';
    expect(read()).toBe('other');
    process.env.EXPO_PUBLIC_DEFAULT_FARM = '-';
    expect(read()).toBe('');
  });
});

describe('Firebase (codes by SMS) config', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  test('on only with the API key, project and app id', () => {
    for (const k of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID']) delete process.env[`EXPO_PUBLIC_FIREBASE_${k}`];
    jest.isolateModules(() => {
      expect(require('../../src/lib/config').phoneCodesEnabled()).toBe(false);
    });
    Object.assign(process.env, {
      EXPO_PUBLIC_FIREBASE_API_KEY: 'k',
      EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: 'p.firebaseapp.com',
      EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'p',
      EXPO_PUBLIC_FIREBASE_APP_ID: 'a',
    });
    jest.isolateModules(() => {
      const config = require('../../src/lib/config');
      expect(config.phoneCodesEnabled()).toBe(true);
      expect(config.FIREBASE_CONFIG).toEqual({ apiKey: 'k', authDomain: 'p.firebaseapp.com', projectId: 'p', appId: 'a' });
    });
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID = '';
    jest.isolateModules(() => {
      expect(require('../../src/lib/config').phoneCodesEnabled()).toBe(false);
    });
    process.env.EXPO_PUBLIC_FIREBASE_APP_ID = 'a';
    process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID = '';
    jest.isolateModules(() => {
      expect(require('../../src/lib/config').phoneCodesEnabled()).toBe(false);
    });
  });
});

describe('supabase config', () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  test('reads the Supabase URL and publishable key', () => {
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://abc.supabase.co/';
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'pk';
    jest.isolateModules(() => {
      const config = require('../../src/lib/config');
      expect(config.SUPABASE_URL).toBe('https://abc.supabase.co');
      expect(config.SUPABASE_KEY).toBe('pk');
    });
  });

  test('is empty when not configured', () => {
    delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    delete process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    jest.isolateModules(() => {
      const config = require('../../src/lib/config');
      expect(config.SUPABASE_URL).toBe('');
      expect(config.SUPABASE_KEY).toBe('');
      // …so the app hides owner sign-in.
      expect(require('../../src/lib/supabase').ownerSignInEnabled).toBe(false);
    });
  });
});

describe('storage', () => {
  beforeEach(() => AsyncStorage.clear());

  test('saves, loads and removes JSON values', async () => {
    expect(await load(KEYS.device)).toBeNull();
    await save(KEYS.device, { a: 1 });
    expect(await load(KEYS.device)).toEqual({ a: 1 });
    await remove(KEYS.device);
    expect(await load(KEYS.device)).toBeNull();
  });

  test('a corrupted value reads as nothing saved', async () => {
    await AsyncStorage.setItem(KEYS.session, '{not json');
    expect(await load(KEYS.session)).toBeNull();
  });
});
