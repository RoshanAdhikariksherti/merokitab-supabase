import React from 'react';
import { render } from '@testing-library/react-native';
import NotFoundScreen from '../+not-found';
import { router, usePathname } from 'expo-router';

jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
  },
  usePathname: jest.fn(),
  Stack: {
    Screen: () => null,
  },
  Link: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('NotFoundScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    (usePathname as jest.Mock).mockReturnValue('/missing');
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('renders not found message and redirects home', () => {
    const { getByText } = render(<NotFoundScreen />);
    expect(getByText("This screen doesn't exist.")).toBeTruthy();

    jest.advanceTimersByTime(1200);
    expect(router.replace).toHaveBeenCalledWith('/');
  });
});
