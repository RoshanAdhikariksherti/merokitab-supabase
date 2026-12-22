import React from 'react';
import { render } from '@testing-library/react-native';
import { Text as MockText } from 'react-native';
import IndexScreen from '../index';
import { useLocalSearchParams } from 'expo-router';

jest.mock('expo-router', () => ({
  useLocalSearchParams: jest.fn(),
  Redirect: ({ href }: { href: any }) => {
    const value = typeof href === 'string' ? href : JSON.stringify(href);
    return <MockText testID="redirect-target">{value}</MockText>;
  },
}));

describe('Index screen routing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('redirects to tabs when oauth params are missing', () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({});
    const { getByTestId } = render(<IndexScreen />);

    expect(getByTestId('redirect-target')).toHaveTextContent('/(tabs)');
  });

  it('redirects to oauth redirect when oauth params exist', () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ code: 'abc123' });
    const { getByText } = render(<IndexScreen />);

    expect(getByText(/oauthredirect/)).toBeTruthy();
  });
});
