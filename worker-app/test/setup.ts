// In-memory AsyncStorage for every test.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Safe-area insets without a native <SafeAreaProvider>.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// Over-the-air updates: off unless a test switches them on (`test/mocks/expo-updates.ts`).
jest.mock('expo-updates', () => require('./mocks/expo-updates'));

// Notifications: not asked yet unless a test says otherwise (`test/mocks/expo-notifications.ts`).
jest.mock('expo-notifications', () => require('./mocks/expo-notifications'));

// <Modal> calls onDismiss once it closes, like iOS (`test/mocks/modal.tsx`).
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const m = require('./mocks/modal');
  return { __esModule: true, default: m.default, modalDismiss: m.modalDismiss };
});

// Voice notes and read aloud: no native audio in tests (`test/mocks/expo-audio.ts`, `expo-speech.ts`).
jest.mock('expo-audio', () => require('./mocks/expo-audio'));
jest.mock('expo-speech', () => require('./mocks/expo-speech'));
