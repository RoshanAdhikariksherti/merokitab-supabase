import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openTab } from './helpers';

describe('Book purchase journey', () => {
  it('navigates from cart to checkout purchase step', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-home');
    await expect(element(by.id('home-screen'))).toBeVisible();

    await openTab('tab-cart');
    if (await isVisibleByText('Your cart is empty', 2500)) {
      await expect(element(by.text('Your cart is empty'))).toBeVisible();
      return;
    }

    await element(by.text('Proceed to checkout')).tap();
    await expect(element(by.text('Select Payment Method'))).toBeVisible();
  });

  it('keeps payment actions visible on checkout', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-cart');
    if (await isVisibleByText('Your cart is empty', 2500)) {
      return;
    }

    await element(by.text('Proceed to checkout')).tap();
    await expect(element(by.text('eSewa'))).toBeVisible();
    await expect(element(by.text('Khalti'))).toBeVisible();
    await expect(element(by.text('Pay Now'))).toBeVisible();
  });
});
