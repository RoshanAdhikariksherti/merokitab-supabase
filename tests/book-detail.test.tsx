import React from 'react';
import { render, waitFor } from '@testing-library/react-native';
import { useBooksState, useCartState, useChatsState, useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { useLocalSearchParams } from 'expo-router';
import { getSimilarBooksApi } from '@/lib/mobile-api';

jest.mock('@/context/AppContext', () => ({
  useBooksState: jest.fn(),
  useCartState: jest.fn(),
  useChatsState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));

jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(),
}));

jest.mock('@/lib/mobile-api', () => ({
  getSimilarBooksApi: jest.fn().mockResolvedValue({ books: [] }),
}));

jest.mock('@/lib/query-client', () => ({
  getApiUrl: jest.fn(() => 'https://example.test'),
}));

jest.mock('@/lib/media-optimizer', () => ({
  optimizeImageForUpload: jest.fn(),
  optimizePdfForUpload: jest.fn(),
}));

jest.mock('@/components/BookCard', () => ({
  BookCard: () => null,
}));

jest.mock('@/lib/premium-features', () => ({
  isPremiumFeatureActive: jest.fn().mockResolvedValue(false),
  PREMIUM_FEATURE_DURATIONS_MS: { edit_media_unlock: 24 * 60 * 60 * 1000 },
  unlockPremiumFeature: jest.fn(),
}));

jest.mock('@/lib/ads-util', () => ({
  runRewardedAd: jest.fn(),
}));

const BookDetailScreen = require('../book/[id]').default;

const colors = {
  primary: '#10B981',
  background: '#041D17',
  border: 'rgba(255,255,255,0.2)',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
};

describe('BookDetailScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'missing-book' });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [],
      updateBook: jest.fn(),
      toggleFavorite: jest.fn(),
      isFavorite: jest.fn(() => false),
    });
    (useCartState as jest.Mock).mockReturnValue({ cart: [], addToCart: jest.fn() });
    (useChatsState as jest.Mock).mockReturnValue({ chats: [], startChat: jest.fn(), sendMessage: jest.fn() });
    (useSessionState as jest.Mock).mockReturnValue({ colors, profile: { id: 'u1', userId: 'u1', phone: '9800' } });
    (useMUI as jest.Mock).mockReturnValue({ showWarning: jest.fn(), showSuccess: jest.fn(), showToast: jest.fn() });
  });

  it('renders not found state when book is missing', async () => {
    const { getByText } = render(<BookDetailScreen />);
    await waitFor(() => {
      expect(getSimilarBooksApi).toHaveBeenCalled();
    });
    expect(getByText('Book not found')).toBeTruthy();
    expect(getByText('Go Back')).toBeTruthy();
  });
});
