import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { useBooksState, useCartState, useChatsState, useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { router } from 'expo-router';
import ProfileScreen from '../(tabs)/profile';

jest.mock('@/context/AppContext', () => ({
  useBooksState: jest.fn(),
  useCartState: jest.fn(),
  useChatsState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('@/lib/media-optimizer', () => ({
  optimizeImageForUpload: jest.fn(),
}));

jest.mock('@/lib/ads-util', () => ({
  runRewardedAd: jest.fn(),
}));

jest.mock('@/lib/premium-features', () => ({
  isPremiumFeatureActive: jest.fn(),
  unlockPremiumFeature: jest.fn(),
}));

jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success' },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

const mockColors = {
  primary: '#10B981',
  background: '#041D17',
  surface: '#052A21',
  card: '#06352A',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.2)',
  gradient1: '#10B981',
  gradient2: '#059669',
  gradientLight: 'rgba(16,185,129,0.15)',
  cardShadow: '#000000',
  error: '#EF4444',
};

describe('ProfileScreen', () => {
  const mockShowLogoutConfirm = jest.fn((cb: () => void) => cb());

  beforeEach(() => {
    jest.clearAllMocks();
    (useBooksState as jest.Mock).mockReturnValue({ books: [], removeBook: jest.fn(), favorites: [] });
    (useCartState as jest.Mock).mockReturnValue({ orders: [] });
    (useChatsState as jest.Mock).mockReturnValue({ chats: [] });
    (useMUI as jest.Mock).mockReturnValue({
      showLogoutConfirm: mockShowLogoutConfirm,
      showSuccess: jest.fn(),
      showAlert: jest.fn(),
      showToast: jest.fn(),
      showOrderReceipt: jest.fn(),
    });
  });

  it('shows login gate and navigates to login for guest user', () => {
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { name: 'Guest', email: '', phone: '', location: '' },
      updateProfile: jest.fn(),
      colors: mockColors,
      isLoggedIn: false,
      logout: jest.fn(),
    });

    const { getByText } = render(<ProfileScreen />);

    expect(getByText('Please login to continue.')).toBeTruthy();
    fireEvent.press(getByText('Login / Sign Up'));
    expect(router.push).toHaveBeenCalledWith('/login');
  });

  it('renders authenticated profile header actions', () => {
    const mockLogout = jest.fn();
    (useSessionState as jest.Mock).mockReturnValue({
      profile: {
        name: 'User One',
        email: 'user@example.com',
        phone: '9800000000',
        location: 'Kathmandu',
      },
      updateProfile: jest.fn(),
      colors: mockColors,
      isLoggedIn: true,
      logout: mockLogout,
    });

    const { getByText } = render(<ProfileScreen />);

    expect(getByText('User One')).toBeTruthy();
    fireEvent.press(getByText('Edit Profile'));
    expect(router.push).toHaveBeenCalledWith('/edit-profile');
  });
});