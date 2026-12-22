import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import OauthRedirectScreen from '../oauthredirect';
import { useSessionState } from '@/context/AppContext';
import { router, useLocalSearchParams } from 'expo-router';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(),
}));

describe('OauthRedirectScreen', () => {
  const mockCompleteGoogleOAuthCallback = jest.fn();
  const colors = {
    primary: '#10B981',
    background: '#041D17',
    textPrimary: '#FFFFFF',
    textSecondary: 'rgba(255,255,255,0.7)',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      completeGoogleOAuthCallback: mockCompleteGoogleOAuthCallback,
    });
  });

  it('calls oauth callback when params exist', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ code: 'oauth-code' });
    mockCompleteGoogleOAuthCallback.mockResolvedValue(true);

    render(<OauthRedirectScreen />);

    await waitFor(() => {
      expect(mockCompleteGoogleOAuthCallback).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'oauth-code' }),
      );
    });
  });

  it('shows error and allows returning to login when params are missing', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    const { getByText } = render(<OauthRedirectScreen />);

    expect(getByText(/callback data is missing/i)).toBeTruthy();
    fireEvent.press(getByText('Back to login'));
    expect(router.replace).toHaveBeenCalledWith('/login');
  });

  it('redirects to tabs immediately when already logged in', async () => {
    (useSessionState as jest.Mock).mockReturnValue({
      colors,
      isLoggedIn: true,
      completeGoogleOAuthCallback: mockCompleteGoogleOAuthCallback,
    });
    (useLocalSearchParams as jest.Mock).mockReturnValue({ code: 'oauth-code' });

    render(<OauthRedirectScreen />);

    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith('/(tabs)');
    });
    expect(mockCompleteGoogleOAuthCallback).not.toHaveBeenCalled();
  });
});
