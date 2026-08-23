import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import FeaturesScreen from '../features';
import { useSessionState } from '@/context/AppContext';
import { getPremiumUnlocks, unlockPremiumFeature } from '@/lib/premium-features';
import { runRewardedAd } from '@/lib/ads-util';
import { awardEarningPoints } from '@/lib/wallet-points';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('@/components/AdBanner', () => ({
  AdBanner: () => null,
}));

jest.mock('@/lib/premium-features', () => ({
  getPremiumUnlocks: jest.fn(),
  unlockPremiumFeature: jest.fn(),
}));

jest.mock('@/lib/ads-util', () => ({
  runRewardedAd: jest.fn(),
}));

jest.mock('@/lib/wallet-points', () => ({
  awardEarningPoints: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: jest.fn(() => true),
  },
}));

const colors = {
  primary: '#10B981',
  background: '#041D17',
  card: '#06352A',
  cardShadow: '#000000',
  border: 'rgba(255,255,255,0.2)',
  surface: '#052A21',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  success: '#22C55E',
  warning: '#F59E0B',
  gradient1: '#10B981',
  gradient2: '#059669',
};

describe('FeaturesScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({ colors });
    (getPremiumUnlocks as jest.Mock).mockResolvedValue({});
  });

  it('renders feature page header', async () => {
    const { getByText } = render(<FeaturesScreen />);
    await waitFor(() => {
      expect(getPremiumUnlocks).toHaveBeenCalled();
    });
    expect(getByText('Earn Point')).toBeTruthy();
    expect(getByText('Total Modules')).toBeTruthy();
  });

  it('runs watch ad activation flow for a module', async () => {
    (runRewardedAd as jest.Mock).mockResolvedValue(true);
    const { getAllByText } = render(<FeaturesScreen />);

    await waitFor(() => {
      expect(getPremiumUnlocks).toHaveBeenCalled();
    });

    fireEvent.press(getAllByText('Watch Ad')[0]);

    await waitFor(() => {
      expect(runRewardedAd).toHaveBeenCalled();
      expect(unlockPremiumFeature).toHaveBeenCalled();
      expect(awardEarningPoints).toHaveBeenCalled();
    });
  });
});
