import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import HomeScreen from '../(tabs)/index';
import { useBooksState, useCartState, useNotificationsState, useSessionState } from '@/context/AppContext';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@/context/AppContext', () => ({
  useBooksState: jest.fn(),
  useCartState: jest.fn(),
  useNotificationsState: jest.fn(),
  useSessionState: jest.fn(),
  mapServerBook: (raw: Record<string, unknown>) => raw,
}));

jest.mock('@/components/BookCard', () => ({
  BookCard: () => null,
}));

jest.mock('@/components/AdBanner', () => ({
  AdBanner: () => null,
}));

jest.mock('@/lib/supabase-data', () => ({
  getRecommendations: jest.fn().mockResolvedValue({ books: [] }),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn().mockResolvedValue(null),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: '#10B981',
  background: '#041D17',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  error: '#EF4444',
};

describe('Home tab index screen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { name: 'Reader', id: 'u1', userId: 'u1', phone: '9800' },
      colors,
    });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [],
      booksLoading: false,
      refreshBooks: jest.fn().mockResolvedValue([]),
      setCatalogActive: jest.fn(),
    });
    (useCartState as jest.Mock).mockReturnValue({ cartCount: 0 });
    (useNotificationsState as jest.Mock).mockReturnValue({ unreadNotifCount: 0 });
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  });

  it('renders home shell', async () => {
    const { getByText } = render(<HomeScreen />);

    await waitFor(() => {
      expect(getByText('Namaste,')).toBeTruthy();
      expect(getByText('Browse by Category')).toBeTruthy();
    });
  });

  it('opens category screen from see all', async () => {
    const { getAllByText } = render(<HomeScreen />);
    await waitFor(() => expect(getAllByText('See All').length).toBeGreaterThan(0));

    fireEvent.press(getAllByText('See All')[0]);
  });
});
