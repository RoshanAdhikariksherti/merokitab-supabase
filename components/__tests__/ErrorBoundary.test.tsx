import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Pressable as MockPressable, Text as MockText } from 'react-native';
import { ErrorBoundary } from '../ErrorBoundary';

jest.mock('@/components/ErrorFallback', () => ({
  ErrorFallback: ({ error, resetError }: { error: Error; resetError: () => void }) => {
    return (
      <>
        <MockText>Default Fallback Mock</MockText>
        <MockText>{error.message}</MockText>
        <MockPressable onPress={resetError}>
          <MockText>Retry</MockText>
        </MockPressable>
      </>
    );
  },
}));

function CrashComponent(): React.JSX.Element {
  throw new Error('render crash');
}

function RecoveryFallback({ error, resetError }: { error: Error; resetError: () => void }) {
  return (
    <>
      <MockText>Fallback Active</MockText>
      <MockText>{error.message}</MockText>
      <MockPressable onPress={resetError}>
        <MockText>Reset Error</MockText>
      </MockPressable>
    </>
  );
}

describe('ErrorBoundary', () => {
  const originalError = console.error;

  beforeAll(() => {
    console.error = jest.fn();
  });

  afterAll(() => {
    console.error = originalError;
  });

  it('renders children when there is no error', () => {
    const { getByText } = render(
      <ErrorBoundary>
        <MockText>Healthy Child</MockText>
      </ErrorBoundary>,
    );

    expect(getByText('Healthy Child')).toBeTruthy();
  });

  it('renders fallback when child throws', () => {
    const { getByText } = render(
      <ErrorBoundary FallbackComponent={RecoveryFallback as any}>
        <CrashComponent />
      </ErrorBoundary>,
    );

    expect(getByText('Fallback Active')).toBeTruthy();
    expect(getByText('render crash')).toBeTruthy();
  });

  it('calls onError and exposes reset action from fallback', () => {
    const onError = jest.fn();
    const { getByText } = render(
      <ErrorBoundary FallbackComponent={RecoveryFallback as any} onError={onError}>
        <CrashComponent />
      </ErrorBoundary>,
    );

    expect(onError).toHaveBeenCalled();
    fireEvent.press(getByText('Reset Error'));
    expect(getByText('Fallback Active')).toBeTruthy();
  });
});
