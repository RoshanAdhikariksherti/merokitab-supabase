import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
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
    (useBooksState as jest.Mock).mockReturnValue({
      books: [],
      removeBook: jest.fn(),
      favorites: [],
      refreshBooks: jest.fn().mockResolvedValue([]),
      refreshFavorites: jest.fn().mockResolvedValue([]),
    });
    (useCartState as jest.Mock).mockReturnValue({ orders: [], refreshOrders: jest.fn().mockResolvedValue([]) });
    (useChatsState as jest.Mock).mockReturnValue({ chats: [], refreshChats: jest.fn().mockResolvedValue([]) });
    (useMUI as jest.Mock).mockReturnValue({
      showLogoutConfirm: mockShowLogoutConfirm,
      showSuccess: jest.fn(),
      showAlert: jest.fn(),
      showToast: jest.fn(),
      showOrderReceipt: jest.fn(),
    });
  });

  it('shows a login/signup prompt to guests instead of an empty profile', () => {
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { name: 'Guest', email: '', phone: '', location: '' },
      updateProfile: jest.fn(),
      colors: mockColors,
      isLoggedIn: false,
      logout: jest.fn(),
    });

    const { getByTestId, queryByText } = render(<ProfileScreen />);

    // Guest gate renders the sign-in CTA, not the profile shell.
    expect(getByTestId('profile-login-cta')).toBeTruthy();
    expect(getByTestId('profile-signup-cta')).toBeTruthy();
    expect(queryByText('Edit Profile')).toBeNull();

    fireEvent.press(getByTestId('profile-login-cta'));
    expect(router.push).toHaveBeenCalledWith('/login');
    fireEvent.press(getByTestId('profile-signup-cta'));
    expect(router.push).toHaveBeenCalledWith('/signup');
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
      refreshProfile: jest.fn().mockResolvedValue({ name: 'User One' }),
    });

    const { getByText, queryByText } = render(<ProfileScreen />);

    expect(getByText('User One')).toBeTruthy();
    fireEvent.press(getByText('Edit Profile'));
    // Inline edit activates: the pencil becomes a Cancel action and the name field is editable,
    // instead of navigating to the separate /edit-profile screen.
    expect(getByText('Cancel')).toBeTruthy();
    expect(queryByText('Edit Profile')).toBeNull();
    expect(router.push).not.toHaveBeenCalledWith('/edit-profile');
  });
});

describe('ProfileScreen data refresh (focus + pull-to-refresh)', () => {
  beforeEach(() => {
    (useMUI as jest.Mock).mockReturnValue({
      showLogoutConfirm: jest.fn(),
      showSuccess: jest.fn(),
      showAlert: jest.fn(),
      showToast: jest.fn(),
      showOrderReceipt: jest.fn(),
    });
  });

  function setupLoggedIn() {
    const refreshProfile = jest.fn().mockResolvedValue({ name: 'User One' });
    const refreshBooks = jest.fn().mockResolvedValue([]);
    const refreshFavorites = jest.fn().mockResolvedValue([]);
    const refreshOrders = jest.fn().mockResolvedValue([]);
    const refreshChats = jest.fn().mockResolvedValue([]);
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { name: 'User One', email: 'user@example.com', phone: '9800', location: 'Kathmandu' },
      updateProfile: jest.fn(),
      colors: mockColors,
      isLoggedIn: true,
      logout: jest.fn(),
      refreshProfile,
    });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [],
      removeBook: jest.fn(),
      favorites: [],
      toggleFavorite: jest.fn(),
      isFavorite: jest.fn().mockReturnValue(false),
      refreshBooks,
      refreshFavorites,
    });
    (useCartState as jest.Mock).mockReturnValue({ orders: [], refreshOrders });
    (useChatsState as jest.Mock).mockReturnValue({ chats: [], refreshChats });
    return { refreshProfile, refreshBooks, refreshFavorites, refreshOrders, refreshChats };
  }

  it('focus-refresh reloads profile + listings on mount (default tab)', async () => {
    const r = setupLoggedIn();
    render(<ProfileScreen />);
    await waitFor(() => expect(r.refreshProfile).toHaveBeenCalled());
    expect(r.refreshBooks).toHaveBeenCalled();
    expect(r.refreshOrders).not.toHaveBeenCalled();
    expect(r.refreshChats).not.toHaveBeenCalled();
    expect(r.refreshFavorites).not.toHaveBeenCalled();
  });

  it('does not auto-refresh for guests', async () => {
    const r = setupLoggedIn();
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { name: 'Guest', email: '', phone: '', location: '' },
      updateProfile: jest.fn(),
      colors: mockColors,
      isLoggedIn: false,
      logout: jest.fn(),
      refreshProfile: r.refreshProfile,
    });
    render(<ProfileScreen />);
    // Guest shows the sign-in gate and never hits the loaders.
    await new Promise((res) => setTimeout(res, 0));
    expect(r.refreshProfile).not.toHaveBeenCalled();
    expect(r.refreshBooks).not.toHaveBeenCalled();
  });

  it('refreshes orders when switching to the Orders tab and navigates to /edit-profile from Verify & Details', async () => {
    const r = setupLoggedIn();
    const { getByTestId } = render(<ProfileScreen />);

    await waitFor(() => expect(r.refreshProfile).toHaveBeenCalled());
    fireEvent.press(getByTestId('profile-tab-orders'));
    await waitFor(() => expect(r.refreshOrders).toHaveBeenCalled());

    fireEvent.press(getByTestId('profile-full-edit-button'));
    expect(router.push).toHaveBeenCalledWith('/edit-profile');
  });

  it('validates non-empty name before saving inline profile edits', async () => {
    const showToast = jest.fn();
    const updateProfile = jest.fn().mockResolvedValue({ ok: true, avatarUploaded: false });
    (useMUI as jest.Mock).mockReturnValue({
      showLogoutConfirm: jest.fn(),
      showSuccess: jest.fn(),
      showAlert: jest.fn(),
      showToast,
      showOrderReceipt: jest.fn(),
    });
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { name: 'User One', email: 'user@example.com', phone: '9800', location: 'Kathmandu', bio: 'Reader' },
      updateProfile,
      colors: mockColors,
      isLoggedIn: true,
      logout: jest.fn(),
      refreshProfile: jest.fn().mockResolvedValue({ name: 'User One' }),
    });

    const { getByText, getByTestId } = render(<ProfileScreen />);
    fireEvent.press(getByText('Edit Profile'));
    fireEvent.changeText(getByTestId('profile-name-input'), '   ');
    fireEvent.press(getByTestId('profile-save-button'));

    expect(updateProfile).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith('Name is required.', 'warning');
  });
});
