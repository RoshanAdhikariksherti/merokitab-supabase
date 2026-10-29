import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import ResetPasswordScreen from '../reset-password';
import { useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { sendPasswordReset, updatePassword, verifyRecoveryTokenHash } from '@/lib/supabase-auth';
import { router, useLocalSearchParams } from 'expo-router';

jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

jest.mock('@/lib/supabase-auth', () => ({
  sendPasswordReset: jest.fn(),
  updatePassword: jest.fn(),
  verifyEmailOtp: jest.fn(),
  verifyRecoveryTokenHash: jest.fn(),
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
  background: '#041D17',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.2)',
  inputBg: '#052A21',
  gradient1: '#10B981',
  gradient2: '#059669',
};

describe('ResetPasswordScreen', () => {
  const mockShowAlert = jest.fn();
  const mockShowSuccess = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    (useSessionState as jest.Mock).mockReturnValue({ colors: mockColors });
    (useMUI as jest.Mock).mockReturnValue({
      showAlert: mockShowAlert,
      showSuccess: mockShowSuccess,
    });
  });

  it('renders forgot-password mode by default', () => {
    const { getByText, getByPlaceholderText } = render(<ResetPasswordScreen />);

    expect(getByText('Forgot Password?')).toBeTruthy();
    expect(getByPlaceholderText('name@email.com')).toBeTruthy();
    expect(getByText('Send Reset Code')).toBeTruthy();
  });

  it('shows warning for invalid email before requesting reset code', () => {
    const { getByText } = render(<ResetPasswordScreen />);

    fireEvent.press(getByText('Send Reset Code'));

    expect(mockShowAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Invalid Email',
      }),
    );
    expect(sendPasswordReset).not.toHaveBeenCalled();
  });

  it('requests reset code and moves to update-password mode', async () => {
    (sendPasswordReset as jest.Mock).mockResolvedValue({ ok: true });
    const { getByText, getByPlaceholderText, queryByText } = render(<ResetPasswordScreen />);

    fireEvent.changeText(getByPlaceholderText('name@email.com'), 'user@example.com');
    fireEvent.press(getByText('Send Reset Code'));

    await waitFor(() => {
      expect(sendPasswordReset).toHaveBeenCalledWith('user@example.com');
      expect(mockShowSuccess).toHaveBeenCalledWith(
        'Reset Code Sent!',
        'Check your inbox and enter the code from your email.',
      );
      expect(queryByText('Update Password')).toBeTruthy();
    });
  });

  it('submits new password in token mode and redirects to login', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ token: '123456' });
    (verifyRecoveryTokenHash as jest.Mock).mockResolvedValue({ ok: true });
    (updatePassword as jest.Mock).mockResolvedValue({ ok: true });

    const { getByText, getByPlaceholderText } = render(<ResetPasswordScreen />);

    fireEvent.changeText(getByPlaceholderText('At least 8 characters'), 'password123');
    fireEvent.changeText(getByPlaceholderText('Re-enter new password'), 'password123');
    fireEvent.press(getByText('Update Password'));

    await waitFor(() => {
      expect(verifyRecoveryTokenHash).toHaveBeenCalledWith('123456');
      expect(updatePassword).toHaveBeenCalledWith('password123');
      expect(mockShowSuccess).toHaveBeenCalledWith(
        'Password Updated!',
        'Your password has been reset successfully.',
      );
      expect(router.replace).toHaveBeenCalledWith('/login');
    });
  });
});