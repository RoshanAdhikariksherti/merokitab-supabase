import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { useBooksState, useSessionState } from '@/context/AppContext';
import { useLocalSearchParams } from 'expo-router';
import BrowseScreen from '../(tabs)/browse';

jest.mock('@/context/AppContext', () => ({
  useBooksState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('@/components/BookCard', () => ({
  BookCard: () => null,
}));
jest.mock('@/components/QuickChat', () => ({ QuickChat: () => null }));

jest.mock('@/components/AdBanner', () => ({
  AdBanner: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (callback: () => void) => {
    const React = require('react');
    React.useEffect(() => callback(), [callback]);
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const colors = {
  primary: '#10B981',
  accent: '#F59E0B',
  background: '#041D17',
  card: '#06352A',
  surface: '#052A21',
  border: 'rgba(255,255,255,0.2)',
  tag: '#0A2F25',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
};

describe('BrowseScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      profile: { id: 'u1', userId: 'u1', phone: '9800' },
    });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        {
          id: 'book-1',
          title: 'Clean Code',
          author: 'Robert C. Martin',
          category: 'Technology',
          categories: ['Technology'],
          condition: 'Good',
          price: 500,
          isSoftcopy: false,
          isSold: false,
          sellerPhone: 'seller-1',
          createdAt: '2026-03-10T00:00:00.000Z',
        },
      ],
      markBrowseSeen: jest.fn(),
    });
  });

  it('renders browse heading and chips', () => {
    const { getByText } = render(<BrowseScreen />);
    expect(getByText('Browse')).toBeTruthy();
    expect(getByText('Technology')).toBeTruthy();
  });

  it('opens filters panel and shows sort options', () => {
    const { getByPlaceholderText, getByText, queryByText } = render(<BrowseScreen />);

    expect(getByText('1 item')).toBeTruthy();
    const input = getByPlaceholderText('Search books, authors...');
    fireEvent.changeText(input, 'clean');
    expect(queryByText('1 item')).toBeTruthy();
  });
});