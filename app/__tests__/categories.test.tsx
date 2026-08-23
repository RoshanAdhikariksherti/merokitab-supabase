import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import CategoriesScreen from '../categories';
import { useBooksState, useSessionState } from '@/context/AppContext';
import { router } from 'expo-router';

jest.mock('@/context/AppContext', () => ({
  useBooksState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockColors = {
  primary: '#10B981',
  background: '#041D17',
  card: '#06352A',
  border: 'rgba(255,255,255,0.2)',
  inputBg: '#052A21',
  tag: '#0A2F25',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
};

describe('CategoriesScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({ colors: mockColors });
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        { id: '1', isSold: false, category: 'Fiction', categories: [], isSoftcopy: false },
        { id: '2', isSold: false, category: 'Technology', categories: [], isSoftcopy: false },
      ],
    });
  });

  it('renders categories heading', () => {
    const { getByText } = render(<CategoriesScreen />);
    expect(getByText('Browse by Category')).toBeTruthy();
  });

  it('navigates to browse with selected category', () => {
    const { getByText } = render(<CategoriesScreen />);
    fireEvent.press(getByText('Fiction'));

    expect(router.push).toHaveBeenCalledWith({ pathname: '/browse', params: { category: 'Fiction' } });
  });
});
