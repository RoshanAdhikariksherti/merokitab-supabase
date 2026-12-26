import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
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
  const mockUpdateCartQuantity = jest.fn();
  const mockClearCart = jest.fn();
  const mockSetHasSeenCart = jest.fn();
  const mockShowWarning = jest.fn();
  const mockShowAlert = jest.fn();
  const mockShowToast = jest.fn();

  const cartState = (overrides = {}) => ({
    cart: [],
    cartTotal: 0,
    cartCount: 0,
    removeFromCart: mockRemoveFromCart,
    updateCartQuantity: mockUpdateCartQuantity,
    clearCart: mockClearCart,
    setHasSeenCart: mockSetHasSeenCart,
    ...overrides,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    (useMUI as jest.Mock).mockReturnValue({
      showWarning: mockShowWarning,
      showAlert: mockShowAlert,
      showToast: mockShowToast,
    });
    (useBooksState as jest.Mock).mockReturnValue({ books: [], refreshBooks: jest.fn().mockResolvedValue([]) });
    (useCartState as jest.Mock).mockReturnValue(cartState());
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

  it('allows a guest to open checkout; Supabase authorization remains server-enforced', () => {
    (useBooksState as jest.Mock).mockReturnValue({ books: [sampleBook] });
    (useCartState as jest.Mock).mockReturnValue(cartState({
      cart: [{ bookId: 'book-1', quantity: 1 }],
      cartTotal: 500,
      cartCount: 1,
    }));

    const { getByText } = render(<CartScreen />);

    fireEvent.press(getByText('Proceed to checkout'));
    expect(router.push).toHaveBeenCalledWith('/checkout');
  });

  it('increments and decrements quantity via updateCartQuantity', async () => {
    (useBooksState as jest.Mock).mockReturnValue({ books: [sampleBook], refreshBooks: jest.fn().mockResolvedValue([]) });
    (useCartState as jest.Mock).mockReturnValue(cartState({
      cart: [{ bookId: 'book-1', quantity: 2 }],
      cartTotal: 1000,
      cartCount: 2,
    }));

    const { getByTestId } = render(<CartScreen />);

    await act(async () => {
      fireEvent.press(getByTestId('qty-increase-book-1'));
    });
    expect(mockUpdateCartQuantity).toHaveBeenCalledWith('book-1', 3);

    await act(async () => {
      fireEvent.press(getByTestId('qty-decrease-book-1'));
    });
    expect(mockUpdateCartQuantity).toHaveBeenCalledWith('book-1', 1);
  });

  it('clears the cart after confirming the clear dialog', async () => {
    (useBooksState as jest.Mock).mockReturnValue({ books: [sampleBook] });
    (useCartState as jest.Mock).mockReturnValue(cartState({
      cart: [{ bookId: 'book-1', quantity: 1 }],
      cartTotal: 500,
      cartCount: 1,
    }));

    const { getByTestId } = render(<CartScreen />);

    fireEvent.press(getByTestId('clear-cart'));
    expect(mockShowAlert).toHaveBeenCalled();
    const alertOpts = mockShowAlert.mock.calls[0][0];
    await act(async () => {
      await alertOpts.onConfirm();
    });
    expect(mockClearCart).toHaveBeenCalled();
  });

  it('treats a sold book as unavailable and hides its quantity stepper', () => {
    (useBooksState as jest.Mock).mockReturnValue({ books: [{ ...sampleBook, isSold: true }] });
    (useCartState as jest.Mock).mockReturnValue(cartState({
      cart: [{ bookId: 'book-1', quantity: 1 }],
      cartTotal: 500,
      cartCount: 1,
    }));

    const { getByText, queryByTestId } = render(<CartScreen />);

    expect(getByText('Sold out')).toBeTruthy();
    expect(queryByTestId('qty-increase-book-1')).toBeNull();
    expect(getByText('No available items')).toBeTruthy();
  });

  it('groups items from different sellers using sellerPhone and allows per-seller checkout', () => {
    const sellerA = '11111111-1111-1111-1111-111111111111';
    const sellerB = '22222222-2222-2222-2222-222222222222';
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        { ...sampleBook, id: 'b1', title: 'Book A', sellerPhone: sellerA, sellerName: 'Seller A', price: 300 },
        { ...sampleBook, id: 'b2', title: 'Book B', sellerPhone: sellerB, sellerName: 'Seller B', price: 450 },
      ],
      refreshBooks: jest.fn().mockResolvedValue([]),
    });
    (useCartState as jest.Mock).mockReturnValue(cartState({
      cart: [{ bookId: 'b1', quantity: 1 }, { bookId: 'b2', quantity: 1 }],
      cartTotal: 750,
      cartCount: 2,
    }));

    const { getByText } = render(<CartScreen />);

    expect(getByText('Checkout one seller at a time')).toBeTruthy();
    fireEvent.press(getByText('Checkout this seller · Rs. 300'));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/checkout',
      params: { seller: sellerA, sellerName: 'Seller A' },
    });
  });

  it('removes all unavailable items in one tap', async () => {
    (useBooksState as jest.Mock).mockReturnValue({
      books: [
        { ...sampleBook, id: 'b1', isSold: true },
      ],
      refreshBooks: jest.fn().mockResolvedValue([]),
    });
    (useCartState as jest.Mock).mockReturnValue(cartState({
      cart: [{ bookId: 'b1', quantity: 1 }, { bookId: 'missing-id', quantity: 1 }],
      cartTotal: 0,
      cartCount: 2,
    }));

    const { getByTestId } = render(<CartScreen />);
    await act(async () => {
      fireEvent.press(getByTestId('remove-unavailable'));
    });

    expect(mockRemoveFromCart).toHaveBeenCalledWith('b1');
    expect(mockRemoveFromCart).toHaveBeenCalledWith('missing-id');
  });
});
