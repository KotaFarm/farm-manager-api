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
