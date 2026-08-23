import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { ErrorFallback } from '../ErrorFallback';

jest.mock('expo', () => ({
  reloadAppAsync: jest.fn(() => Promise.resolve()),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

describe('ErrorFallback', () => {
  let consoleErrorSpy: jest.SpyInstance;

  const makeError = () => new Error('Something exploded');

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('renders title, message, and action button', () => {
    const { getByText } = render(
      <ErrorFallback error={makeError()} resetError={jest.fn()} />,
    );

    expect(getByText('Something went wrong')).toBeTruthy();
    expect(getByText('Please reload the app to continue.')).toBeTruthy();
    expect(getByText('Try Again')).toBeTruthy();
  });

  it('shows error details modal in development', () => {
    const { getByLabelText, getByText } = render(
      <ErrorFallback error={makeError()} resetError={jest.fn()} />,
    );

    fireEvent.press(getByLabelText('View error details'));

    expect(getByText('Error Details')).toBeTruthy();
    expect(getByText(/Error: Something exploded/)).toBeTruthy();
  });

  it('falls back to resetError if restart fails', async () => {
    const { reloadAppAsync } = jest.requireMock('expo') as { reloadAppAsync: jest.Mock };
    reloadAppAsync.mockRejectedValueOnce(new Error('restart failed'));
    const resetError = jest.fn();

    const { getByText } = render(
      <ErrorFallback error={makeError()} resetError={resetError} />,
    );

    fireEvent.press(getByText('Try Again'));

    await waitFor(() => {
      expect(resetError).toHaveBeenCalled();
    });
  });
});
