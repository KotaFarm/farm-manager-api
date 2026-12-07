import { KEYS, load, save } from './storage';

/** How many digits this worker's PIN has, if they've logged in on this phone before. */
export async function pinLengthFor(workerId: string): Promise<number | undefined> {
  return ((await load<Record<string, number>>(KEYS.pinLengths)) ?? {})[workerId];
}

/** Remember the PIN length (never the PIN) after a good login, so next time the last digit logs in. */
export async function rememberPinLength(workerId: string, length: number): Promise<void> {
  const all = (await load<Record<string, number>>(KEYS.pinLengths)) ?? {};
  await save(KEYS.pinLengths, { ...all, [workerId]: length });
}

/** Forget it after a refused PIN: the owner may have set a new (6-digit) PIN since. */
export async function forgetPinLength(workerId: string): Promise<void> {
  const { [workerId]: _gone, ...rest } = (await load<Record<string, number>>(KEYS.pinLengths)) ?? {};
  await save(KEYS.pinLengths, rest);
}
