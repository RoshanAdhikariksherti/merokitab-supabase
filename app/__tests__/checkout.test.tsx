import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import CheckoutScreen from '../checkout';
import { useBooksState, useCartState, useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';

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

jest.mock('expo-web-browser', () => ({
  maybeCompleteAuthSession: jest.fn(),
  openAuthSessionAsync: jest.fn(),
}));

jest.mock('expo-linking', () => ({
  createURL: jest.fn(() => 'merokitab://payment-callback'),
}));

jest.mock('@/lib/mobile-api', () => ({
  initiateEsewaPaymentApi: jest.fn(),
  initiateKhaltiPaymentApi: jest.fn(),
  reconcilePaymentsApi: jest.fn(),
  verifyPaymentApi: jest.fn(),
}));

const mockColors = {
  primary: '#10B981',
  primaryDark: '#059669',
  success: '#22C55E',
  warning: '#F59E0B',
  background: '#041D17',
  surface: '#052A21',
  border: 'rgba(255,255,255,0.2)',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  gradientLight: 'rgba(16,185,129,0.15)',
  cardShadow: '#000000',
};

const sampleBook = {
  id: 'book-1',
  title: 'The Pragmatic Programmer',
  author: 'Andy Hunt',
  price: 600,
  originalPrice: 900,
  condition: 'Good',
  category: 'Technology',
  description: 'desc',
  sellerName: 'Seller',
  sellerPhone: '9800000000',
  sellerLocation: 'Kathmandu',
  createdAt: '2026-03-01T00:00:00.000Z',
  isSold: false,
};

describe('CheckoutScreen', () => {
  const mockShowAlert = jest.fn();
  const mockShowToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useBooksState as jest.Mock).mockReturnValue({ books: [sampleBook] });
    (useCartState as jest.Mock).mockReturnValue({
      cart: [{ bookId: 'book-1', quantity: 1 }],
      cartTotal: 600,
      placeOrder: jest.fn(),
    });
    (useSessionState as jest.Mock).mockReturnValue({
      profile: { phone: '9800000000' },
      colors: mockColors,
    });
    (useMUI as jest.Mock).mockReturnValue({
      showAlert: mockShowAlert,
      showToast: mockShowToast,
    });
  });

  it('renders order summary and total', () => {
    const { getByText, getAllByText } = render(<CheckoutScreen />);

    expect(getByText('Checkout')).toBeTruthy();
    expect(getByText('Order Summary')).toBeTruthy();
    expect(getByText('Total')).toBeTruthy();
    expect(getAllByText('Rs. 600').length).toBeGreaterThan(0);
  });

  it('shows coming soon alert when payment method is selected', () => {
    const { getByText, getAllByText } = render(<CheckoutScreen />);

    fireEvent.press(getAllByText('Khalti')[0]);
    fireEvent.press(getByText('Pay Now'));

    expect(mockShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Coming Soon',
        type: 'info',
      }),
    );
  });
});