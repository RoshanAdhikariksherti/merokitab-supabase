import * as matchers from '@testing-library/react-native/matchers';
import { Keyboard } from 'react-native';

expect.extend(matchers);

// Manual mock for expo-modules-core/src/Refs which often fails to resolve in jest-expo
jest.mock('expo-modules-core/src/Refs', () => ({
  createSnapshotFriendlyRef: () => {
    const ref = { current: null };
    Object.defineProperty(ref, 'toJSON', {
      value: () => '[React.ref]',
    });
    return ref;
  },
}), { virtual: true });

// Mock Expo winter runtime which causes ReferenceError in some Jest versions
jest.mock('expo/src/winter/runtime.native', () => ({}), { virtual: true });
jest.mock('expo/src/winter/installGlobal', () => ({}), { virtual: true });
jest.mock('expo/src/winter', () => ({}), { virtual: true });

// Mock Expo constants and other native modules
jest.mock('expo-font', () => ({
  useFonts: () => [true, null],
  isLoaded: () => true,
  loadAsync: () => Promise.resolve(),
}));

jest.mock('expo-asset', () => ({
  Asset: {
    loadAsync: () => Promise.resolve(),
    fromModule: () => ({
      uri: 'mocked-uri',
      localUri: 'mocked-local-uri',
    }),
  },
}), { virtual: true });

jest.mock('expo-constants', () => ({
  manifest: {},
  expoConfig: {
    extra: {
      CLERK_PUBLISHABLE_KEY: 'test-key',
    },
  },
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useSegments: () => [],
  useFocusEffect: (callback: () => void) => {
    const React = require('react');
    React.useEffect(() => callback(), [callback]);
  },
  useGlobalSearchParams: () => ({}),
  useLocalSearchParams: () => ({}),
  Stack: {
    Screen: jest.fn(() => null),
  },
}));

// Mock react-native-reanimated
jest.mock('react-native-reanimated', () => {
  const Reanimated = require('react-native-reanimated/mock');
  Reanimated.default.call = () => {};
  return Reanimated;
});

// Mock Native modules that often cause issues
jest.mock('react-native/Libraries/EventEmitter/NativeEventEmitter');
jest.mock('react-native-keyboard-controller', () => ({
  KeyboardProvider: ({ children }: { children: React.ReactNode }) => children,
}), { virtual: true });

// Mock Ionicons (to avoid font issues in tests)
jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
  Feather: 'Feather',
}));

// Mock Expo Linear Gradient
jest.mock('expo-linear-gradient', () => ({
  LinearGradient: ({ children }: { children: React.ReactNode }) => children,
}));

// Mock expo-image
jest.mock('expo-image', () => ({
  Image: 'Image',
}));

// Mock @react-native-async-storage/async-storage
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// Mock expo-location
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(() => Promise.resolve({
    coords: { latitude: 27.7172, longitude: 85.3240 },
  })),
  reverseGeocodeAsync: jest.fn(() => Promise.resolve([{
    city: 'Kathmandu',
    region: 'Bagmati',
    country: 'Nepal',
  }])),
}));

// Mock expo-secure-store
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(() => Promise.resolve()),
  getItemAsync: jest.fn(() => Promise.resolve(null)),
  deleteItemAsync: jest.fn(() => Promise.resolve()),
}));

// React Native KeyboardAvoidingView expects Keyboard.addListener subscriptions
// with a remove() method during unmount.
if (Keyboard && typeof Keyboard.addListener === 'function') {
  jest.spyOn(Keyboard, 'addListener').mockImplementation(
    (() => ({
      remove: jest.fn(),
    })) as any,
  );
}

// Silence some annoying warnings
const originalWarn = console.warn;
console.warn = (...args) => {
  if (args[0] && typeof args[0] === 'string' && args[0].includes('ReactNative.NativeModules')) return;
  originalWarn(...args);
};
