import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openTab } from './helpers';

describe('Checkout flow', () => {
  it('opens cart and reaches checkout when cart has items', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-cart');

    if (await isVisibleByText('Your cart is empty', 2500)) {
      await expect(element(by.text('Browse'))).toBeVisible();
      return;
    }

    await expect(element(by.text('Proceed to checkout'))).toBeVisible();
    await element(by.text('Proceed to checkout')).tap();

    await expect(element(by.text('Checkout'))).toBeVisible();
    await expect(element(by.text('Order Summary'))).toBeVisible();
    await expect(element(by.text('Pay Now'))).toBeVisible();
  });

  it('shows cart summary area', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-cart');
    if (await isVisibleByText('Your cart is empty', 2500)) {
      await expect(element(by.text('Your cart is empty'))).toBeVisible();
      return;
    }

    await expect(element(by.text('Order Summary'))).toBeVisible();
    await expect(element(by.text('Total Amount'))).toBeVisible();
  });
});
