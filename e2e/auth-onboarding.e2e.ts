import { by, device, element, expect } from 'detox';

describe('Mobile app onboarding and auth navigation', () => {
  beforeEach(async () => {
    await device.launchApp({ newInstance: true, delete: true });
  });

  it('completes onboarding and lands on login', async () => {
    await expect(element(by.id('onboarding-screen'))).toBeVisible();

    await element(by.id('onboarding-next-button')).tap();
    await element(by.id('onboarding-next-button')).tap();
    await element(by.id('onboarding-next-button')).tap();

    await expect(element(by.id('login-screen'))).toBeVisible();
    await expect(element(by.id('login-submit-button'))).toBeVisible();
  });

  it('navigates from login to signup and back to login', async () => {
    await expect(element(by.id('onboarding-screen'))).toBeVisible();
    await element(by.id('onboarding-skip-button')).tap();

    await expect(element(by.id('login-screen'))).toBeVisible();
    await element(by.id('login-go-signup-button')).tap();

    await expect(element(by.id('signup-screen'))).toBeVisible();
    await expect(element(by.id('signup-submit-button'))).toBeVisible();

    await element(by.id('signup-go-login-button')).tap();
    await expect(element(by.id('login-screen'))).toBeVisible();
  });
});
