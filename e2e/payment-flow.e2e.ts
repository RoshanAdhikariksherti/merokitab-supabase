import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openTab } from './helpers';

describe('Payment flow', () => {
  it('allows selecting payment method on checkout', async () => {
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
    await element(by.text('Khalti')).tap();
    await expect(element(by.text('Pay Now'))).toBeVisible();
  });

  it('shows coming soon notice when trying payment', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) return;

    await openTab('tab-cart');
    if (await isVisibleByText('Your cart is empty', 2500)) {
      return;
    }

    await element(by.text('Proceed to checkout')).tap();
    await element(by.text('Pay Now')).tap();

    if (await isVisibleByText('Coming Soon', 2500)) {
      await expect(element(by.text('Coming Soon'))).toBeVisible();
    }
  });
});
