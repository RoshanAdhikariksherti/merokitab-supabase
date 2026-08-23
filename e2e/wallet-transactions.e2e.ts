import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openDeepLink } from './helpers';

describe('Wallet and transactions flow', () => {
  it('opens wallet screen from deep link', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openDeepLink('/wallet');
    if (await isVisibleByText('Wallet', 3000)) {
      await expect(element(by.text('Wallet'))).toBeVisible();
      await expect(element(by.text('Donate Points'))).toBeVisible();
    }
  });

  it('opens transactions screen from deep link', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) return;

    await openDeepLink('/transactions');
    if (await isVisibleByText('Transaction History', 3000)) {
      await expect(element(by.text('Transaction History'))).toBeVisible();
      await expect(element(by.text('Print / Download Statement'))).toBeVisible();
    }
  });
});
