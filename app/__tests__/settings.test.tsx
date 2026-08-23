import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import SettingsScreen from '../settings';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/lib/ads-util', () => ({
  runRewardedAd: jest.fn(),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Medium: 'medium' },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

const mockColors = {
  primary: '#10B981',
  background: '#041D17',
  card: '#06352A',
  surface: '#052A21',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.2)',
  inputBg: '#052A21',
  gradient1: '#10B981',
  gradient2: '#059669',
  error: '#EF4444',
};

describe('SettingsScreen', () => {
  const mockSetTheme = jest.fn();
  const mockLogout = jest.fn();
  const mockShowAlert = jest.fn();
  const mockShowToast = jest.fn();
  const mockShowLogoutConfirm = jest.fn((cb: () => void) => cb());

  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({
      colors: mockColors,
      theme: 'light-green',
      setTheme: mockSetTheme,
      profile: {
        name: 'Test User',
        email: 'user@example.com',
        phone: '9800000000',
        location: 'Kathmandu',
      },
      logout: mockLogout,
    });
    (useMUI as jest.Mock).mockReturnValue({
      showAlert: mockShowAlert,
      showLogoutConfirm: mockShowLogoutConfirm,
      showToast: mockShowToast,
    });
  });

  it('renders settings sections', async () => {
    const { getByText } = render(<SettingsScreen />);

    expect(getByText('Settings')).toBeTruthy();
    expect(getByText('APPEARANCE')).toBeTruthy();
    expect(getByText('NOTIFICATIONS')).toBeTruthy();
    expect(getByText('SUPPORT & LEGAL')).toBeTruthy();
  });

  it('shows privacy policy alert from account section', () => {
    const { getByText } = render(<SettingsScreen />);

    fireEvent.press(getByText('Privacy Policy'));

    expect(mockShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Privacy Policy',
        type: 'info',
      }),
    );
  });

  it('confirms logout and calls logout', async () => {
    const { getByText } = render(<SettingsScreen />);

    fireEvent.press(getByText('Logout'));

    expect(mockShowLogoutConfirm).toHaveBeenCalled();
    await waitFor(() => {
      expect(mockLogout).toHaveBeenCalled();
    });
  });
});