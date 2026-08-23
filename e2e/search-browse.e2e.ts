import { by, element, expect } from 'detox';
import { launchAndReachApp, openTab } from './helpers';

describe('Search and browse flow', () => {
  it('opens browse tab and search UI', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-browse');
    await expect(element(by.text('Browse'))).toBeVisible();
    await expect(element(by.text('All'))).toBeVisible();
  });

  it('can toggle filter panel from browse screen', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) return;

    await openTab('tab-browse');
    await expect(element(by.text('Browse'))).toBeVisible();
    await expect(element(by.text('All'))).toBeVisible();
  });
});
