/**
 * Pins only `Date` (timers, promises and animation frames stay real) so a
 * test that shows dates without a year ("20 Nov", the app's style for this
 * year) keeps passing in later years. Undo with `jest.useRealTimers()`.
 */
export function pinToday(iso = '2026-12-06T06:00:00Z') {
  jest.useFakeTimers({
    now: new Date(iso),
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}
