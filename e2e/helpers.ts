import { by, device, element, waitFor } from "detox";

export async function isVisibleById(id: string, timeout = 1500): Promise<boolean> {
  try {
    await waitFor(element(by.id(id))).toBeVisible().withTimeout(timeout);
    return true;
  } catch {
    return false;
  }
}

export async function isVisibleByText(text: string, timeout = 1500): Promise<boolean> {
  try {
    await waitFor(element(by.text(text))).toBeVisible().withTimeout(timeout);
    return true;
  } catch {
    return false;
  }
}

async function completeOnboardingIfNeeded() {
  if (!(await isVisibleById("onboarding-screen", 2500))) return;

  if (await isVisibleById("onboarding-skip-button", 1200)) {
    await element(by.id("onboarding-skip-button")).tap();
    return;
  }

  for (let i = 0; i < 3; i += 1) {
    if (await isVisibleById("onboarding-next-button", 1200)) {
      await element(by.id("onboarding-next-button")).tap();
    }
  }
}

async function tryLoginIfNeeded() {
  if (!(await isVisibleById("login-screen", 2500))) return;

  if (await isVisibleById("login-google-button", 1200)) {
    await element(by.id("login-google-button")).tap();
    if (await isVisibleById("tab-home", 9000)) return;
  }

  const email = String(process.env.E2E_EMAIL || "").trim();
  const password = String(process.env.E2E_PASSWORD || "").trim();

  if (!email || !password) return;
  if (!(await isVisibleById("login-email-input", 1200))) return;

  await element(by.id("login-email-input")).replaceText(email);
  await element(by.id("login-password-input")).replaceText(password);
  await element(by.id("login-submit-button")).tap();
}

export async function launchAndReachApp(): Promise<boolean> {
  await device.launchApp({ newInstance: true, delete: true });
  await completeOnboardingIfNeeded();

  if (await isVisibleById("tab-home", 4000)) return true;

  await tryLoginIfNeeded();
  return isVisibleById("tab-home", 9000);
}

export async function openTab(tabId: "tab-home" | "tab-browse" | "tab-sell" | "tab-cart" | "tab-profile") {
  await waitFor(element(by.id(tabId))).toBeVisible().withTimeout(5000);
  await element(by.id(tabId)).tap();
}

export async function openDeepLink(path: string) {
  const normalized = path.startsWith("/") ? path.slice(1) : path;
  await device.launchApp({ newInstance: false, url: `merokitab:///${normalized}` });
}
