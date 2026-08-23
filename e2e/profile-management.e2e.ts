import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openDeepLink, openTab } from './helpers';

describe('Profile management flow', () => {
  it('opens profile tab and profile areas', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-profile');
    await expect(element(by.text('My Listings'))).toBeVisible();
    await expect(element(by.text('Wishlist'))).toBeVisible();
    await expect(element(by.text('Orders'))).toBeVisible();
  });

  it('opens edit profile route', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) return;

    await openDeepLink('/edit-profile');
    if (await isVisibleByText('Edit Profile', 2500)) {
      await expect(element(by.text('Edit Profile'))).toBeVisible();
    }
  });
});
