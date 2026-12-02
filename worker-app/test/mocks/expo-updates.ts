/**
 * Stand-in for expo-updates (set for every test in `test/setup.ts`). Off by
 * default, like a development build; tests switch it on with `updates.isEnabled = true`.
 */
export const updates = {
  isEnabled: false,
  running: { isEmbeddedLaunch: true } as Record<string, unknown>,
  isUpdatePending: false,
  checkForUpdateAsync: jest.fn(async () => ({ isAvailable: false })),
  fetchUpdateAsync: jest.fn(async () => ({ isNew: true })),
  reloadAsync: jest.fn(async () => undefined),
};

// A live getter for `isEnabled`, which plain ES exports can't give.
declare const module: { exports: unknown };
module.exports = {
  updates,
  get isEnabled() {
    return updates.isEnabled;
  },
  useUpdates: () => ({
    currentlyRunning: updates.running,
    isUpdatePending: updates.isUpdatePending,
  }),
  checkForUpdateAsync: () => updates.checkForUpdateAsync(),
  fetchUpdateAsync: () => updates.fetchUpdateAsync(),
  reloadAsync: () => updates.reloadAsync(),
};
