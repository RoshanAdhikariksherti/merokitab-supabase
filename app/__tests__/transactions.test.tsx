import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import TransactionHistoryScreen from '../transactions';
import { useCartState, useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import * as Print from 'expo-print';

jest.mock('@/context/AppContext', () => ({
  useCartState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-print', () => ({
  printAsync: jest.fn(),
  printToFileAsync: jest.fn(),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(false),
  shareAsync: jest.fn(),
}));

const mockColors = {
  primary: '#10B981',
  success: '#22C55E',
  warning: '#F59E0B',
  background: '#041D17',
  surface: '#052A21',
  card: '#06352A',
  border: 'rgba(255,255,255,0.2)',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  gradient1: '#10B981',
  gradient2: '#059669',
};

const mockOrder = {
  id: 'order-123456',
  items: [
    {
      quantity: 1,
      book: { title: 'Deep Work', author: 'Cal Newport', price: 700, isSoftcopy: false },
    },
  ],
  totalAmount: 700,
  paymentMethod: 'khalti',
  status: 'delivered',
  createdAt: '2026-03-10T10:00:00.000Z',
};

describe('TransactionHistoryScreen', () => {
  const mockShowToast = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({
      colors: mockColors,
      profile: { name: 'Test User' },
    });
    (useMUI as jest.Mock).mockReturnValue({ showToast: mockShowToast });
  });

  it('renders empty state when there are no transactions', () => {
    (useCartState as jest.Mock).mockReturnValue({ orders: [] });

    const { getByText } = render(<TransactionHistoryScreen />);

    expect(getByText('No transactions yet')).toBeTruthy();
    expect(getByText('Print / Download Statement')).toBeTruthy();
  });

  it('opens print modal and triggers print action', async () => {
    (useCartState as jest.Mock).mockReturnValue({ orders: [mockOrder] });
    (Print.printAsync as jest.Mock).mockResolvedValue(undefined);

    const { getByText } = render(<TransactionHistoryScreen />);

    fireEvent.press(getByText('Print / Download Statement'));
    expect(getByText('Print Statement')).toBeTruthy();

    fireEvent.press(getByText('Print'));

    await waitFor(() => {
      expect(Print.printAsync).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith('Print dialog opened.', 'success', 2200, 'Ready to Print');
    });
  });
});