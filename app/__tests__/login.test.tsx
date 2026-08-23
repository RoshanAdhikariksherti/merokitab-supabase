import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import LoginScreen from '../login';
import { useSessionState } from '@/context/AppContext';
import { useMUI } from '@/components/MaterialUI';
import { router } from 'expo-router';

// Mock the contexts
jest.mock('@/context/AppContext', () => ({
  useSessionState: jest.fn(),
}));

jest.mock('@/components/MaterialUI', () => ({
  useMUI: jest.fn(),
}));

const mockColors = {
  primary: '#10B981',
  background: '#041D17',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.1)',
  inputBg: '#052A21',
  surface: '#052A21',
  gradient1: '#10B981',
  gradient2: '#059669',
};

describe('LoginScreen', () => {
  const mockShowToast = jest.fn();
  const mockLogin = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useMUI as jest.Mock).mockReturnValue({ showToast: mockShowToast });
    (useSessionState as jest.Mock).mockReturnValue({
      login: mockLogin,
      googleLogin: jest.fn(),
      colors: mockColors,
    });
  });

  it('renders correctly', () => {
    const { getByText, getByPlaceholderText } = render(<LoginScreen />);
    
    expect(getByText('Welcome Back')).toBeTruthy();
    expect(getByPlaceholderText('name@email.com')).toBeTruthy();
    expect(getByPlaceholderText('Min. 6 characters')).toBeTruthy();
  });

  it('shows warning toast if fields are empty', async () => {
    const { getByText } = render(<LoginScreen />);
    
    fireEvent.press(getByText('Login'));
    
    expect(mockShowToast).toHaveBeenCalledWith('Please enter email and password.', 'warning');
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('calls login function and redirects on success', async () => {
    mockLogin.mockResolvedValue(true);
    const { getByText, getByPlaceholderText } = render(<LoginScreen />);
    
    fireEvent.changeText(getByPlaceholderText('name@email.com'), 'test@example.com');
    fireEvent.changeText(getByPlaceholderText('Min. 6 characters'), 'password123');
    fireEvent.press(getByText('Login'));
    
    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('test@example.com', 'password123');
      expect(router.replace).toHaveBeenCalledWith('/(tabs)');
    });
  });

  it('shows error toast on login failure', async () => {
    mockLogin.mockResolvedValue(false);
    const { getByText, getByPlaceholderText } = render(<LoginScreen />);
    
    fireEvent.changeText(getByPlaceholderText('name@email.com'), 'test@example.com');
    fireEvent.changeText(getByPlaceholderText('Min. 6 characters'), 'wrong-password');
    fireEvent.press(getByText('Login'));
    
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith('Invalid email or password.', 'error');
    });
  });
});
