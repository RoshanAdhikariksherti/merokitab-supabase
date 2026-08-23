// Preload Expo runtime mocks before test modules are evaluated.
// setupFiles runs earlier than setupFilesAfterEnv.

jest.mock('expo/src/winter/runtime.native', () => ({}), { virtual: true });
jest.mock('expo/src/winter/installGlobal', () => ({}), { virtual: true });
jest.mock('expo/src/winter', () => ({}), { virtual: true });
