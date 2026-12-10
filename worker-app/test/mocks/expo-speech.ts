/** expo-speech for tests: the phone's voices are `voices` (Hindi by default); `speak` remembers what it was asked. */
type Options = { language?: string; rate?: number; onDone?: () => void; onStopped?: () => void; onError?: () => void };
export const voices: { language: string }[] = [{ language: 'hi-IN' }];
export const getAvailableVoicesAsync = jest.fn(async () => voices.map((v) => ({ ...v, identifier: v.language, name: v.language, quality: 'Default' })));
export const speak = jest.fn((_text: string, _options?: Options) => undefined);
export const stop = jest.fn(async () => undefined);
