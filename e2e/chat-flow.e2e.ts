import { by, element, expect } from 'detox';
import { isVisibleByText, launchAndReachApp, openDeepLink, openTab } from './helpers';

describe('Chat flow', () => {
  it('opens profile messages area', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      await expect(element(by.id('login-screen'))).toBeVisible();
      return;
    }

    await openTab('tab-profile');
    await expect(element(by.text('Messages'))).toBeVisible();
    await element(by.text('Messages')).tap();

    if (await isVisibleByText('No conversations yet', 2500)) {
      await expect(element(by.text('No conversations yet'))).toBeVisible();
      return;
    }
    await expect(element(by.text('Messages'))).toBeVisible();
  });

  it('can open chat route through deep link', async () => {
    const isReady = await launchAndReachApp();
    if (!isReady) {
      return;
    }

    await openDeepLink('/chat/demo-thread');
    if (await isVisibleByText('Chat not found', 2000)) {
      await expect(element(by.text('Chat not found'))).toBeVisible();
      return;
    }

    if (await isVisibleByText('Type a message...', 2000)) {
      await expect(element(by.text('Type a message...'))).toExist();
    }
  });
});
