import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import NotificationsScreen from '../notifications';
import { useNotificationsState, useSessionState } from '@/context/AppContext';
import { router } from 'expo-router';

jest.mock('@/context/AppContext', () => ({
  useNotificationsState: jest.fn(),
  useSessionState: jest.fn(),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const mockColors = {
  primary: '#10B981',
  background: '#041D17',
  textPrimary: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.7)',
  textTertiary: 'rgba(255,255,255,0.5)',
  border: 'rgba(255,255,255,0.2)',
  card: '#06352A',
  gradient1: '#10B981',
  gradient2: '#059669',
  gradientLight: 'rgba(16,185,129,0.15)',
};

const baseNotifications = [
  {
    id: 'n-chat',
    title: 'New message',
    body: 'Seller replied',
    type: 'chat' as const,
    read: false,
    createdAt: '2026-03-01T10:00:00.000Z',
    referenceId: 'chat-42',
  },
  {
    id: 'n-order',
    title: 'Order confirmed',
    body: 'Your order is confirmed',
    type: 'order' as const,
    read: false,
    createdAt: '2026-03-01T11:00:00.000Z',
  },
];

describe('NotificationsScreen', () => {
  const mockSetNotifications = jest.fn();
  const mockMarkNotificationRead = jest.fn();
  const mockMarkNotificationsReadAll = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    (useSessionState as jest.Mock).mockReturnValue({ colors: mockColors });
    (useNotificationsState as jest.Mock).mockReturnValue({
      notifications: baseNotifications,
      setNotifications: mockSetNotifications,
      markNotificationRead: mockMarkNotificationRead,
      markNotificationsReadAll: mockMarkNotificationsReadAll,
    });
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('renders unread badge and marks all as read on server when tapped', () => {
    const { getByText } = render(<NotificationsScreen />);

    expect(getByText('2 unread')).toBeTruthy();
    fireEvent.press(getByText('Mark all read'));

    expect(mockMarkNotificationsReadAll).toHaveBeenCalledTimes(1);
  });

  it('marks a single notification as read on server when pressed', () => {
    const { getByText } = render(<NotificationsScreen />);

    fireEvent.press(getByText('New message'));

    expect(mockMarkNotificationRead).toHaveBeenCalledWith('n-chat');
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/chat/[id]',
      params: { id: 'chat-42' },
    });
  });

  it('auto-marks notifications as read on server after delay', () => {
    render(<NotificationsScreen />);

    expect(mockMarkNotificationsReadAll).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1500);

    expect(mockMarkNotificationsReadAll).toHaveBeenCalledTimes(1);
  });

  it('does not call mark-all-read again once nothing is unread', () => {
    (useNotificationsState as jest.Mock).mockReturnValue({
      notifications: baseNotifications.map((n) => ({ ...n, read: true })),
      setNotifications: mockSetNotifications,
      markNotificationRead: mockMarkNotificationRead,
      markNotificationsReadAll: mockMarkNotificationsReadAll,
    });

    render(<NotificationsScreen />);
    jest.advanceTimersByTime(1500);

    expect(mockMarkNotificationsReadAll).not.toHaveBeenCalled();
  });
});