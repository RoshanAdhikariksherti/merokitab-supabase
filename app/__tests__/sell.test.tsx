import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { useBooksState, useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { requestPreciseLocation } from '@/lib/location-permission';
import SellScreen from '../(tabs)/sell';

jest.mock('@/context/AppContext', () => ({
  useBooksState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('@/lib/location-permission', () => ({
  requestPreciseLocation: jest.fn().mockResolvedValue({ granted: false }),
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));

jest.mock('expo-location', () => ({
  reverseGeocodeAsync: jest.fn(),
}));

jest.mock('@/lib/media-optimizer', () => ({
  optimizeImageForUpload: jest.fn(),
  optimizePdfForUpload: jest.fn(),
}));

jest.mock('@/lib/mobile-api', () => ({
  detectBookImageApi: jest.fn(),
  updateLocationApi: jest.fn(),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
  removeItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: '#10B981',
  background: '#041D17',
  surface: '#052A21',
  card: '#06352A',
  border: 'rgba(255,255,255,0.2)',
  inputBg: '#052A21',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  error: '#EF4444',
  gradient1: '#10B981',
  gradient2: '#059669',
};

describe('SellScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useBooksState as jest.Mock).mockReturnValue({ addBook: jest.fn() });
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { name: 'User', phone: '9800', location: 'Kathmandu' },
      colors,
      isLoggedIn: true,
    });
    (useMUI as jest.Mock).mockReturnValue({
      showSuccess: jest.fn(),
      showToast: jest.fn(),
      showWarning: jest.fn(),
      showAlert: jest.fn(),
    });
  });

  it('renders sell form shell', async () => {
    const { getByText } = render(<SellScreen />);
    await waitFor(() => {
      expect(requestPreciseLocation).toHaveBeenCalled();
    });
    expect(getByText('Sell')).toBeTruthy();
    expect(getByText('Book Details')).toBeTruthy();
    expect(getByText('Add to Listing')).toBeTruthy();
  });
});
