import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import OnboardingScreen from '../onboarding';
import { useSessionState } from '@/context/AppContext';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockColors = {
  primary: '#10B981',
  primaryDark: '#059669',
  success: '#22C55E',
  accent: '#F59E0B',
  background: '#041D17',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.2)',
};

describe('OnboardingScreen', () => {
  const mockSetHasSeenOnboarding = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({
      setHasSeenOnboarding: mockSetHasSeenOnboarding,
      colors: mockColors,
    });
  });

  it('renders onboarding UI with first slide content', () => {
    const { getByText } = render(<OnboardingScreen />);

    expect(getByText('Discover Rare Gems')).toBeTruthy();
    expect(getByText('Next')).toBeTruthy();
    expect(getByText('Skip')).toBeTruthy();
  });

  it('completes onboarding when skip is pressed', () => {
    const { getByText } = render(<OnboardingScreen />);

    fireEvent.press(getByText('Skip'));

    expect(mockSetHasSeenOnboarding).toHaveBeenCalledWith(true);
  });

  it('starts in pre-completion state', () => {
    render(<OnboardingScreen />);

    expect(mockSetHasSeenOnboarding).not.toHaveBeenCalled();
  });
});
