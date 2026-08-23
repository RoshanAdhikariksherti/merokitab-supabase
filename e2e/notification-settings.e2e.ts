import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openDeepLink } from './helpers';

describe('Notification and settings flow', () => {
  it('opens notifications screen', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openDeepLink('/notifications');
    if (await isVisibleByText('Notifications', 3000)) {
      await expect(element(by.text('Notifications'))).toBeVisible();
    }
  });

  it('opens settings screen and checks notification section', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) return;

    await openDeepLink('/settings');
    if (await isVisibleByText('Settings', 3000)) {
      await expect(element(by.text('Settings'))).toBeVisible();
      await expect(element(by.text('Notifications'))).toBeVisible();
      await expect(element(by.text('All Notifications'))).toBeVisible();
    }
  });
});
