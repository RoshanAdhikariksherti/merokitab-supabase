import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { ErrorBoundary } from '../ErrorBoundary';

jest.mock('@/components/ErrorFallback', () => ({
  ErrorFallback: ({ error, resetError }: { error: Error; resetError: () => void }) => {
    return (
      <>
        <Text>Default Fallback Mock</Text>
        <Text>{error.message}</Text>
        <Pressable onPress={resetError}>
          <Text>Retry</Text>
        </Pressable>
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
      <Text>Fallback Active</Text>
      <Text>{error.message}</Text>
      <Pressable onPress={resetError}>
        <Text>Reset Error</Text>
      </Pressable>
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
        <Text>Healthy Child</Text>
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
