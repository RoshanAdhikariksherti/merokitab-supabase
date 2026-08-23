import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { MUIProvider, useMUI } from '../MaterialUI';
import { Text, Pressable, Animated } from 'react-native';

const TestComponent = () => {
  const { showToast, showAlert, showSuccess, showWarning, showOrderReceipt, showPaymentModal } = useMUI();
  return (
    <>
      <Pressable onPress={() => showToast('Test Message', 'success')}>
        <Text>Show Toast</Text>
      </Pressable>
      <Pressable onPress={() => showAlert({ title: 'Alert Title', message: 'Alert Message' })}>
        <Text>Show Alert</Text>
      </Pressable>
      <Pressable onPress={() => showSuccess('Success Title', 'Success Message')}>
        <Text>Show Success</Text>
      </Pressable>
      <Pressable onPress={() => showWarning('Warning Title', 'Warning Message', jest.fn())}>
        <Text>Show Warning</Text>
      </Pressable>
      <Pressable onPress={() => showOrderReceipt({
        orderId: 'ORD-123',
        items: [{ title: 'Book 1', author: 'Author 1', price: 499 }],
        total: 500,
        method: 'esewa',
        date: '2023-01-01',
        status: 'pending'
      })}>
        <Text>Show Receipt</Text>
      </Pressable>
      <Pressable onPress={() => showPaymentModal('khalti', 999, jest.fn())}>
        <Text>Show Payment</Text>
      </Pressable>
    </>
  );
};

describe('MaterialUI System', () => {
  let springSpy: jest.SpyInstance;
  let timingSpy: jest.SpyInstance;

  beforeEach(() => {
    springSpy = jest.spyOn(Animated, 'spring').mockImplementation(
      (() => ({
        start: (cb?: (result: { finished: boolean }) => void) => cb?.({ finished: true }),
        stop: jest.fn(),
        reset: jest.fn(),
      })) as any,
    );
    timingSpy = jest.spyOn(Animated, 'timing').mockImplementation(
      (() => ({
        start: (cb?: (result: { finished: boolean }) => void) => cb?.({ finished: true }),
        stop: jest.fn(),
        reset: jest.fn(),
      })) as any,
    );
  });

  afterEach(() => {
    springSpy.mockRestore();
    timingSpy.mockRestore();
  });

  it('shows toast when showToast is called', async () => {
    const { getByText } = render(
      <MUIProvider>
        <TestComponent />
      </MUIProvider>
    );

    fireEvent.press(getByText('Show Toast'));
    expect(getByText('Test Message')).toBeTruthy();
  });

  it('shows alert dialog when showAlert is called', () => {
    const { getByText } = render(
      <MUIProvider>
        <TestComponent />
      </MUIProvider>
    );

    fireEvent.press(getByText('Show Alert'));
    expect(getByText('Alert Title')).toBeTruthy();
    expect(getByText('Alert Message')).toBeTruthy();
  });

  it('shows success modal when showSuccess is called', () => {
    const { getByText } = render(
      <MUIProvider>
        <TestComponent />
      </MUIProvider>
    );

    fireEvent.press(getByText('Show Success'));
    expect(getByText('Success Title')).toBeTruthy();
    expect(getByText('Success Message')).toBeTruthy();
  });

  it('shows warning modal when showWarning is called', () => {
    const { getByText } = render(
      <MUIProvider>
        <TestComponent />
      </MUIProvider>
    );

    fireEvent.press(getByText('Show Warning'));
    expect(getByText('Warning Title')).toBeTruthy();
    expect(getByText('Warning Message')).toBeTruthy();
  });

  it('shows order receipt modal when showOrderReceipt is called', () => {
    const { getByText, getAllByText } = render(
      <MUIProvider>
        <TestComponent />
      </MUIProvider>
    );

    fireEvent.press(getByText('Show Receipt'));
    expect(getByText('Order Receipt')).toBeTruthy();
    expect(getByText('Book 1')).toBeTruthy();
    expect(getByText('Rs. 499')).toBeTruthy();
    expect(getAllByText('Rs. 500').length).toBeGreaterThan(0);
  });

  it('shows payment modal when showPaymentModal is called', () => {
    const { getByText, getAllByText } = render(
      <MUIProvider>
        <TestComponent />
      </MUIProvider>
    );

    fireEvent.press(getByText('Show Payment'));
    expect(getByText('Khalti Payment')).toBeTruthy();
    expect(getAllByText('Rs. 999').length).toBeGreaterThan(0);
  });
});
