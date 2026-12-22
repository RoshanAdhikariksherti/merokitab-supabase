import React from 'react';
import { render } from '@testing-library/react-native';
import { AdBanner } from '../AdBanner';

jest.mock('@/context/AppContext', () => ({
  useSessionState: () => ({
    colors: {
      card: '#052A21',
      border: 'rgba(255,255,255,0.1)',
      textSecondary: 'rgba(255,255,255,0.7)',
    },
  }),
}));

describe('AdBanner components', () => {
  it('resolves the native banner fallback in the Jest environment', () => {
    const { getByText } = render(<AdBanner />);

    expect(getByText('AdMob SDK unavailable in this build')).toBeTruthy();
  });

  it('renders native fallback when AdMob SDK is unavailable', () => {
    const { getByText } = render(<AdBanner />);

    expect(getByText('AdMob SDK unavailable in this build')).toBeTruthy();
  });
});
