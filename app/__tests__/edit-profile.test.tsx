import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { requestPreciseLocation } from '@/lib/location-permission';
import EditProfileScreen from '../edit-profile';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('@/lib/location-permission', () => ({
  requestPreciseLocation: jest.fn().mockResolvedValue({ granted: false }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
  setItem: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-location', () => ({
  reverseGeocodeAsync: jest.fn().mockResolvedValue([]),
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success' },
}));

jest.mock('@/lib/supabase-data', () => ({
  updateLocation: jest.fn(),
}));

jest.mock('@/lib/media-optimizer', () => ({
  optimizeImageForUpload: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: '#10B981',
  background: '#041D17',
  card: '#06352A',
  border: 'rgba(255,255,255,0.2)',
  inputBg: '#052A21',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  gradient1: '#10B981',
  gradient2: '#059669',
};

describe('EditProfileScreen', () => {
  const mockShowToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({
      profile: {
        name: 'Test User',
        email: 'user@example.com',
        phone: '9800',
        location: 'Kathmandu',
      },
      updateProfile: jest.fn().mockResolvedValue({ avatarUploaded: false }),
      colors,
    });
    (useMUI as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
      showSuccess: jest.fn(),
    });
  });

  it('renders edit profile heading', async () => {
    const { getByText } = render(<EditProfileScreen />);
    await waitFor(() => {
      expect(requestPreciseLocation).toHaveBeenCalled();
    });
    expect(getByText('Edit Profile')).toBeTruthy();
    expect(getByText('Basic Information')).toBeTruthy();
  });

  it('detects the location only once across re-renders', async () => {
    const { getByPlaceholderText, getByText } = render(<EditProfileScreen />);

    await waitFor(() => {
      expect(requestPreciseLocation).toHaveBeenCalledTimes(1);
    });
    // The silent mount-time attempt must not leave the location button in its loading state.
    expect(getByText('Use Current Exact Location')).toBeTruthy();

    fireEvent.changeText(getByPlaceholderText('Your full name'), 'Changed Name');
    await waitFor(() => {
      expect(requestPreciseLocation).toHaveBeenCalledTimes(1);
    });
  });

  it('validates empty name on save', async () => {
    const { getByText, getByPlaceholderText } = render(<EditProfileScreen />);

    await waitFor(() => {
      expect(requestPreciseLocation).toHaveBeenCalled();
    });

    fireEvent.changeText(getByPlaceholderText('Your full name'), '');
    fireEvent.press(getByText('Save'));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Name is required.', 'warning');
    });
  });

  it('persists extended profile fields (gender, school, interests, hobbies) through updateProfile', async () => {
    const updateProfile = jest.fn().mockResolvedValue({ ok: true, avatarUploaded: false });
    const showSuccess = jest.fn();
    (useSessionState as jest.Mock).mockReturnValue({
      profile: {
        name: 'Test User',
        email: 'user@example.com',
        phone: '9800',
        location: 'Kathmandu',
      },
      updateProfile,
      refreshProfile: jest.fn().mockResolvedValue({}),
      colors,
    });
    (useMUI as jest.Mock).mockReturnValue({
      showToast: mockShowToast,
      showSuccess,
    });

    const { getByText, getByPlaceholderText } = render(<EditProfileScreen />);
    await waitFor(() => {
      expect(requestPreciseLocation).toHaveBeenCalled();
    });

    fireEvent.press(getByText('Male'));
    fireEvent.press(getByText('Fiction'));
    fireEvent.changeText(getByPlaceholderText('e.g. XYZ Secondary School'), 'St. Xavier');
    fireEvent.changeText(getByPlaceholderText('e.g. Reading, Photography...'), 'Chess');
    fireEvent.press(getByText('Save'));

    await waitFor(() => {
      expect(updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Test User',
          gender: 'Male',
          interests: ['Fiction'],
          school: 'St. Xavier',
          hobbies: 'Chess',
        }),
      );
    });
    expect(showSuccess).toHaveBeenCalled();
  });

  it('blocks photo change when server avatarUpdatedAt is within 60 days', async () => {
    const recentIso = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    (useSessionState as jest.Mock).mockReturnValue({
      profile: {
        name: 'Test User',
        email: 'user@example.com',
        phone: '9800',
        location: 'Kathmandu',
        avatarUpdatedAt: recentIso,
      },
      updateProfile: jest.fn().mockResolvedValue({ ok: true, avatarUploaded: false }),
      colors,
    });

    const { getByTestId } = render(<EditProfileScreen />);
    fireEvent.press(getByTestId('edit-profile-avatar-button'));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringMatching(/You can change your profile image again in \d+ days?\./),
        'warning',
      );
    });
  });
});
