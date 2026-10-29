import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import SignupScreen from '../signup';
import { useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { router, useLocalSearchParams } from 'expo-router';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  useLocalSearchParams: jest.fn(),
}));

const mockColors = {
  primary: '#10B981',
  primaryDark: '#059669',
  accent: '#F59E0B',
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

describe('SignupScreen', () => {
  const mockShowToast = jest.fn();
  const mockShowSuccess = jest.fn();
  const mockSignup = jest.fn();
  const mockGoogleLogin = jest.fn();
  const mockVerifySignupOtp = jest.fn();
  const mockResendSignupCode = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    (useMUI as jest.Mock).mockReturnValue({ showToast: mockShowToast, showSuccess: mockShowSuccess });
    (useSessionState as jest.Mock).mockReturnValue({
      signup: mockSignup,
      googleLogin: mockGoogleLogin,
      verifySignupOtp: mockVerifySignupOtp,
      resendSignupCode: mockResendSignupCode,
      colors: mockColors,
    });
  });

  it('renders sign up form', () => {
    const { getByText, getByPlaceholderText } = render(<SignupScreen />);

    expect(getByText('Create Account')).toBeTruthy();
    expect(getByPlaceholderText('Your full name')).toBeTruthy();
    expect(getByPlaceholderText('name@email.com')).toBeTruthy();
    expect(getByText('Sign Up')).toBeTruthy();
  });

  it('shows warning when required fields are empty', () => {
    const { getByText } = render(<SignupScreen />);

    fireEvent.press(getByText('Sign Up'));

    expect(mockShowToast).toHaveBeenCalledWith('Please fill in all fields.', 'warning');
    expect(mockSignup).not.toHaveBeenCalled();
  });

  it('shows warning when passwords do not match', () => {
    const { getByText, getByPlaceholderText } = render(<SignupScreen />);

    fireEvent.changeText(getByPlaceholderText('Your full name'), 'Test User');
    fireEvent.changeText(getByPlaceholderText('name@email.com'), 'user@example.com');
    fireEvent.changeText(getByPlaceholderText('Min. 8 characters'), 'password123');
    fireEvent.changeText(getByPlaceholderText('Re-enter password'), 'different123');
    fireEvent.press(getByText('Sign Up'));

    expect(mockShowToast).toHaveBeenCalledWith('Passwords do not match.', 'warning');
    expect(mockSignup).not.toHaveBeenCalled();
  });

  it('moves to verify step after successful signup', async () => {
    mockSignup.mockResolvedValue(true);
    const { getByText, getByPlaceholderText, getByTestId } = render(<SignupScreen />);

    fireEvent.changeText(getByPlaceholderText('Your full name'), 'Test User');
    fireEvent.changeText(getByPlaceholderText('name@email.com'), 'user@example.com');
    fireEvent.changeText(getByPlaceholderText('Min. 8 characters'), 'password123');
    fireEvent.changeText(getByPlaceholderText('Re-enter password'), 'password123');
    fireEvent.press(getByText('Sign Up'));

    await waitFor(() => {
      expect(mockSignup).toHaveBeenCalledWith('Test User', 'user@example.com', 'password123');
      expect(mockShowToast).toHaveBeenCalledWith('Verification code sent. Verify email to create account.', 'success');
      expect(getByTestId('signup-verify-screen')).toBeTruthy();
    });
  });

  it('navigates to login from sign up screen', () => {
    const { getByText } = render(<SignupScreen />);

    fireEvent.press(getByText('Log In'));

    expect(router.push).toHaveBeenCalledWith('/login');
  });

  it('renders verify mode directly from params and verifies code', async () => {
    jest.useFakeTimers();
    (useLocalSearchParams as jest.Mock).mockReturnValue({ token: '123456', email: 'user@example.com' });
    (mockVerifySignupOtp as jest.Mock).mockResolvedValue({ ok: true });

    const { getByTestId, getAllByText } = render(<SignupScreen />);

    expect(getByTestId('signup-verify-screen')).toBeTruthy();
    fireEvent.press(getAllByText('Verify Email')[1]);

    await waitFor(() => {
      expect(mockVerifySignupOtp).toHaveBeenCalledWith('user@example.com', '123456');
      expect(mockShowSuccess).toHaveBeenCalled();
    });

    jest.runAllTimers();
    expect(router.replace).toHaveBeenCalledWith('/(tabs)');
    jest.useRealTimers();
  });
});
