import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import WalletScreen from '../wallet';
import { useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { donatePoints, getWalletData } from '@/lib/wallet-points';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('@/lib/wallet-points', () => ({
  donatePoints: jest.fn(),
  getWalletData: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => {
    const React = require('react');
    React.useEffect(() => {
      const cleanup = cb();
      return cleanup;
    }, [cb]);
  },
}));

const mockColors = {
  primary: '#10B981',
  background: '#041D17',
  surface: '#052A21',
  card: '#06352A',
  border: 'rgba(255,255,255,0.2)',
  inputBg: '#052A21',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  gradient1: '#10B981',
  gradient2: '#059669',
};

const walletData = {
  availablePoints: 6000,
  totalEarningPoints: 10000,
  totalDonatedPoints: 4000,
  donationHistory: [],
  earningHistory: [],
};

describe('WalletScreen', () => {
  const mockShowWarning = jest.fn();
  const mockShowSuccess = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({ colors: mockColors });
    (useMUI as jest.Mock).mockReturnValue({
      showWarning: mockShowWarning,
      showSuccess: mockShowSuccess,
    });
    (getWalletData as jest.Mock).mockResolvedValue(walletData);
  });

  it('renders wallet summary after load', async () => {
    const { getByText } = render(<WalletScreen />);

    await waitFor(() => {
      expect(getByText('Wallet')).toBeTruthy();
      expect(getByText('Available Points')).toBeTruthy();
      expect(getByText('6000')).toBeTruthy();
    });
  });

  it('shows validation warning for invalid/minimum points', async () => {
    const { getByText, getByPlaceholderText } = render(<WalletScreen />);

    await waitFor(() => expect(getByText('Donate Now')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('500'), '200');
    fireEvent.press(getByText('Donate Now'));

    expect(mockShowWarning).toHaveBeenCalledWith('Minimum Points', 'Minimum donation is 500 points.');
  });

  it('donates points successfully', async () => {
    (donatePoints as jest.Mock).mockResolvedValue({});
    const { getByText, getByPlaceholderText } = render(<WalletScreen />);

    await waitFor(() => expect(getByText('Donate Now')).toBeTruthy());
    fireEvent.changeText(getByPlaceholderText('500'), '500');
    fireEvent.press(getByText('Donate Now'));

    await waitFor(() => {
      expect(donatePoints).toHaveBeenCalledWith(
        expect.objectContaining({ points: 500 }),
      );
      expect(mockShowSuccess).toHaveBeenCalledWith('Donation Completed', 'You donated 500 points.');
    });
  });
});