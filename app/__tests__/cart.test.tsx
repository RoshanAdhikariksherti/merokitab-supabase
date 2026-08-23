import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import CartScreen from '../(tabs)/cart';
import { useBooksState, useCartState, useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { router } from 'expo-router';

jest.mock('@/context/AppContext', () => ({
  useBooksState: jest.fn(),
  useCartState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' },
}));

jest.mock('@/components/AdBanner', () => ({
  AdBanner: () => null,
}));

const mockColors = {
  primary: '#10B981',
  background: '#041D17',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.2)',
  surface: '#052A21',
  card: '#06352A',
  cardShadow: '#000000',
  gradientLight: 'rgba(16,185,129,0.15)',
};

const sampleBook = {
  id: 'book-1',
  title: 'Atomic Habits',
  author: 'James Clear',
  price: 500,
  originalPrice: 700,
  condition: 'Good',
  category: 'Self-Help',
  description: 'desc',
  sellerName: 'Seller',
  sellerPhone: '9800000000',
  sellerLocation: 'Kathmandu',
  createdAt: '2026-03-01T00:00:00.000Z',
  isSold: false,
} as const;

describe('CartScreen', () => {
  const mockRemoveFromCart = jest.fn();
  const mockSetHasSeenCart = jest.fn();
  const mockShowWarning = jest.fn();
  const mockShowAlert = jest.fn();
  const mockShowToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useMUI as jest.Mock).mockReturnValue({
      showWarning: mockShowWarning,
      showAlert: mockShowAlert,
      showToast: mockShowToast,
    });
    (useBooksState as jest.Mock).mockReturnValue({ books: [] });
    (useCartState as jest.Mock).mockReturnValue({
      cart: [],
      cartTotal: 0,
      cartCount: 0,
      removeFromCart: mockRemoveFromCart,
      setHasSeenCart: mockSetHasSeenCart,
    });
    (useSessionState as jest.Mock).mockReturnValue({
      colors: mockColors,
      isLoggedIn: false,
    });
  });

  it('renders empty-cart state and browse action', () => {
    const { getByText } = render(<CartScreen />);

    expect(getByText('Your cart is empty')).toBeTruthy();
    fireEvent.press(getByText('Browse'));
    expect(router.push).toHaveBeenCalledWith('/browse');
  });

  it('asks user to login before checkout when not authenticated', () => {
    (useBooksState as jest.Mock).mockReturnValue({ books: [sampleBook] });
    (useCartState as jest.Mock).mockReturnValue({
      cart: [{ bookId: 'book-1', quantity: 1 }],
      cartTotal: 500,
      cartCount: 1,
      removeFromCart: mockRemoveFromCart,
      setHasSeenCart: mockSetHasSeenCart,
    });

    const { getByText } = render(<CartScreen />);

    fireEvent.press(getByText('Proceed to checkout'));
    expect(mockShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Login Required',
        confirmText: 'Login',
      }),
    );

    const payload = mockShowAlert.mock.calls[0][0];
    payload.onConfirm();
    expect(router.push).toHaveBeenCalledWith('/login');
  });
});