// In-memory AsyncStorage for every test.
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Safe-area insets without a native <SafeAreaProvider>.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
