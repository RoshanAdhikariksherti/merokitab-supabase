import React from 'react';
import { render } from '@testing-library/react-native';
import { AetherGrid } from '../AetherGrid';

const mockUseSessionState = jest.fn();

jest.mock('@/context/AppContext', () => ({
  useSessionState: () => mockUseSessionState(),
}));

describe('AetherGrid', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns null when premium mode is disabled', () => {
    mockUseSessionState.mockReturnValue({
      colors: { isPremium: false, primary: '#10B981' },
    });
    const { toJSON } = render(<AetherGrid />);

    expect(toJSON()).toBeNull();
  });

  it('renders grid when premium mode is enabled', () => {
    mockUseSessionState.mockReturnValue({
      colors: { isPremium: true, primary: '#10B981', gridColor: 'rgba(255,255,255,0.05)' },
    });
    const { toJSON } = render(<AetherGrid />);

    expect(toJSON()).toBeTruthy();
  });
});
