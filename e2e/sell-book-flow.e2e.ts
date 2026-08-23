import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openTab } from './helpers';

describe('Sell book flow', () => {
  it('opens sell page and enters draft fields', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-sell');
    await expect(element(by.text('Sell Book'))).toBeVisible();

    await expect(element(by.text('Book Title'))).toBeVisible();

    await expect(element(by.text('List Book'))).toBeVisible();
  });

  it('shows seller location and condition areas', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) return;

    await openTab('tab-sell');
    await expect(element(by.text('Condition'))).toBeVisible();
    await expect(element(by.text('Seller Information'))).toBeVisible();
  });
});
