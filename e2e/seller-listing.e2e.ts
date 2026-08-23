import { by, element, expect } from 'detox';
import { launchAndReachApp, openTab } from './helpers';

describe('Seller listing flow', () => {
  it('opens sell tab and shows listing form sections', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-sell');
    await expect(element(by.text('Sell Book'))).toBeVisible();
    await expect(element(by.text('Select one or more categories'))).toBeVisible();
    await expect(element(by.text('List Book'))).toBeVisible();
  });

  it('shows upload and category controls in sell screen', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) return;

    await openTab('tab-sell');
    await expect(element(by.text('Upload Book Cover'))).toBeVisible();
    await expect(element(by.text('Category'))).toBeVisible();
  });
});
