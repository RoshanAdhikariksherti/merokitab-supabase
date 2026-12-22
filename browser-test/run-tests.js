/**
 * Main browser feature test runner for MeroKitab (Expo web).
 * Phase 1: unauthenticated screens. Phase 2: auth + full flows (needs live Supabase).
 * Run: node run-tests.js [--headed] [--phase=1|2|all]
 */
const H = require("./harness");
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const HEADED = args.includes("--headed");
const PHASE = (args.find((a) => a.startsWith("--phase=")) || "--phase=all").split("=")[1];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function main() {
  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH,
    headless: !HEADED,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });

  try {
    const page = await H.newPage(browser);
    page.setDefaultTimeout(180000);

    // ---------- Load root ----------
    H.log(`Opening ${H.APP_URL} ...`);
    const t0 = Date.now();
    await page.goto(H.APP_URL, { waitUntil: "domcontentloaded", timeout: 240000 });
    let text = await H.waitForText(page, /(Mero|Kitab|Discover|Home|Browse|login|Sign)/i, 240000);
    H.log(`App shell loaded in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    await H.shot(page, "00-root");
    if (!text) {
      H.record("app-loads", false, "no recognizable text after load");
      text = await H.pageText(page);
    } else {
      H.record("app-loads", true, `landed on: ${text.slice(0, 80).replace(/\n/g, " | ")}`);
    }

    // ---------- PHASE 1: unauthenticated UI ----------
    if (PHASE === "1" || PHASE === "all") {
      // Onboarding
      await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded" });
      text = await H.waitForText(page, "Discover Rare Gems");
      H.record("onboarding-slides", !!text, text ? "slide 1 ok" : "not found");
      if (text) {
        await H.shot(page, "01-onboarding");
        // swipe / next buttons
        try {
          await H.clickByText(page, "Next");
          await sleep(600);
          await H.shot(page, "01-onboarding-2");
        } catch (e) { H.record("onboarding-next", false, e.message); }
        try {
          await H.clickByText(page, "Skip");
          await sleep(1200);
          H.record("onboarding-skip", true);
        } catch (e) { H.record("onboarding-skip", false, e.message); }
      }

      // Login
      await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
      text = await H.waitForText(page, /(login|sign in|welcome back)/i);
      H.record("login-screen", !!text);
      await H.shot(page, "02-login");
      const emailInput = await page.$('input[placeholder="name@email.com"]');
      H.record("login-email-field", !!emailInput);
      const googleBtn = await page.evaluate(() =>
        !!Array.from(document.querySelectorAll("div,button"))
          .find((d) => /google/i.test(d.textContent || ""))
      );
      H.record("login-google-button", googleBtn);

      // Signup
      await page.goto(H.APP_URL + "/signup", { waitUntil: "domcontentloaded" });
      text = await H.waitForText(page, /(create|sign ?up|register)/i);
      H.record("signup-screen", !!text);
      await H.shot(page, "03-signup");

      // Reset password
      await page.goto(H.APP_URL + "/reset-password", { waitUntil: "domcontentloaded" });
      await sleep(1500);
      text = await H.pageText(page);
      H.record("reset-password-screen", /reset|password|email/i.test(text));
      await H.shot(page, "04-reset-password");

      // Tabs — home (open to all)
      await page.goto(H.APP_URL + "/", { waitUntil: "domcontentloaded" });
      await H.waitForText(page, /(Buy & Sell|Recommended|Category|Softcopy)/i, 60000);
      await H.shot(page, "05-home-guest");
      text = await H.pageText(page);
      H.record("home-guest", /Buy & Sell Books|Recommended|Browse by Category/i.test(text),
        text.slice(0, 120).replace(/\n/g, " | "));

      // Tab bar testIDs present?
      const tabs = await page.evaluate(() =>
        ["tab-home", "tab-browse", "tab-sell", "tab-cart", "tab-profile"]
          .map((id) => !!document.querySelector(`[data-testid="${id}"]`))
      );
      H.record("tab-bar", tabs.every(Boolean), JSON.stringify(tabs));

      // Browse
      try {
        await H.clickTestId(page, "tab-browse");
        await sleep(2500);
        await H.shot(page, "06-browse");
        text = await H.pageText(page);
        H.record("browse-opens", /(browse|books|filter|sort|search)/i.test(text));
      } catch (e) { H.record("browse-opens", false, e.message); }

      // Cart
      try {
        await H.clickTestId(page, "tab-cart");
        await sleep(2000);
        await H.shot(page, "07-cart-guest");
        text = await H.pageText(page);
        H.record("cart-guest", /cart|empty|browse books/i.test(text));
      } catch (e) { H.record("cart-guest", false, e.message); }

      // Categories
      await page.goto(H.APP_URL + "/categories", { waitUntil: "domcontentloaded" });
      await H.waitForText(page, /Fiction|Science|Education|Category/i, 30000);
      await H.shot(page, "08-categories");
      text = await H.pageText(page);
      const catCount = ["Fiction", "Science", "Education", "Technology", "Literature", "Children", "History"]
        .filter((c) => text.includes(c)).length;
      H.record("categories-screen", catCount >= 5, `${catCount}/7 categories visible`);

      // Wallet (guest)
      await page.goto(H.APP_URL + "/wallet", { waitUntil: "domcontentloaded" });
      await sleep(2000);
      await H.shot(page, "09-wallet-guest");
      text = await H.pageText(page);
      H.record("wallet-screen", /wallet|points|login/i.test(text));

      // Features / Earn Point
      await page.goto(H.APP_URL + "/features", { waitUntil: "domcontentloaded" });
      await H.waitForText(page, /Earn Point|Watch/i, 30000);
      await H.shot(page, "10-features");
      text = await H.pageText(page);
      const featCount = ["Video Ads", "Marketing Ads", "Google Ads", "Referral Program", "Sponsored Listing"]
        .filter((f) => text.includes(f)).length;
      H.record("earn-point-screen", featCount >= 4, `${featCount}/5 modules visible`);

      // Settings
      await page.goto(H.APP_URL + "/settings", { waitUntil: "domcontentloaded" });
      await H.waitForText(page, /Settings|Theme/i, 30000);
      await H.shot(page, "11-settings");
      text = await H.pageText(page);
      H.record("settings-screen", /Appearance|Notifications|Account/i.test(text));

      // Notifications
      await page.goto(H.APP_URL + "/notifications", { waitUntil: "domcontentloaded" });
      await sleep(2000);
      await H.shot(page, "12-notifications");
      text = await H.pageText(page);
      H.record("notifications-screen", /notification|no notifications|all read/i.test(text));

      // 404
      await page.goto(H.APP_URL + "/definitely-not-a-page", { waitUntil: "domcontentloaded" });
      await sleep(2000);
      await H.shot(page, "13-not-found");
      text = await H.pageText(page);
      H.record("not-found-screen", /not found|doesn't exist|404/i.test(text));
    }

    // ---------- PHASE 2: authenticated, backend flows ----------
    if (PHASE === "2" || PHASE === "all") {
      await runAuthenticatedFlows(page);
    }
  } finally {
    const report = {
      startedAt: new Date().toISOString(),
      results: H.results,
      consoleErrors: H.consoleErrors.slice(0, 80),
      pageErrors: H.pageErrors.slice(0, 40),
      failedRequests: H.failedRequests.slice(0, 80),
    };
    fs.writeFileSync(path.join(__dirname, "report.json"), JSON.stringify(report, null, 2));
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, r.note || "");
    if (H.pageErrors.length) { H.log("\nPage errors:"); H.pageErrors.slice(0, 20).forEach((e) => H.log(" -", e.slice(0, 300))); }
    if (H.consoleErrors.length) { H.log("\nConsole errors:"); H.consoleErrors.slice(0, 20).forEach((e) => H.log(" -", e.slice(0, 300))); }
    await browser.close();
  }
}

async function runAuthenticatedFlows(page) {
  // Try creating/logging in a dedicated QA account through the real UI.
  const qaEmail = process.env.QA_EMAIL || "qa.merokitab+test@gmail.com";
  const qaPass = process.env.QA_PASS || "MeroTest#2024";

  H.log("\n--- Phase 2: auth via signup/login UI ---");
  await page.goto(H.APP_URL + "/signup", { waitUntil: "domcontentloaded" });
  await H.waitForText(page, /(create|sign ?up|register|full name)/i, 60000);

  let ok = false;

  // Simpler & more reliable: drive via page.type on the placeholders directly.
  try {
    await page.evaluate(() => { const els = document.querySelectorAll("input"); return els.length; });
    const fill = async (ph, val) => {
      const sel = `input[placeholder="${ph}"]`;
      const el = await page.$(sel);
      if (!el) throw new Error("missing input " + ph);
      await el.click({ clickCount: 3 });
      await el.type(val, { delay: 10 });
    };
    await fill("Your full name", "QA Tester");
    await fill("name@email.com", qaEmail);
    await fill("Min. 8 characters", qaPass);
    await fill("Re-enter password", qaPass);
    await H.shot(page, "20-signup-filled");
    // Submit
    const submit = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button"));
      const btn = els.reverse().find((d) => /^(sign ?up|create account|register|get started)$/i.test((d.textContent || "").trim()));
      if (btn) { btn.dispatchEvent(new MouseEvent("click", { bubbles: true })); return true; }
      return false;
    });
    H.record("signup-submit-clicked", !!submit);
    await sleep(4000);
    await H.shot(page, "21-signup-result");
    const text = await H.pageText(page);
    H.log("signup result text:", text.slice(0, 300).replace(/\n/g, " | "));
    if (/otp|code|verif/i.test(text)) {
      H.record("signup-otp-screen", true, "OTP verification screen shown");
      // OTP goes to email — cannot auto-read. Record state and continue as guest.
    } else if (/welcome|home|browse|tab/i.test(text)) {
      H.record("signup-otp-screen", false, "no OTP required — account created");
    }
  } catch (e) {
    H.record("signup-form-fill", false, e.message);
  }

  // Login flow with the QA account
  try {
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(login|welcome)/i, 30000);
    const fill = async (ph, val) => {
      const el = await page.$(`input[placeholder="${ph}"]`);
      if (!el) throw new Error("missing input " + ph);
      await el.click({ clickCount: 3 });
      await el.type(val, { delay: 10 });
    };
    await fill("name@email.com", qaEmail);
    await fill("Min. 6 characters", qaPass);
    await H.shot(page, "22-login-filled");
    const submit = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button"));
      const btn = els.reverse().find((d) => /^(login|log in|sign in)$/i.test((d.textContent || "").trim()));
      if (btn) { btn.dispatchEvent(new MouseEvent("click", { bubbles: true })); return true; }
      return false;
    });
    await sleep(5000);
    await H.shot(page, "23-login-result");
    const text = await H.pageText(page);
    H.record("login-flow", !/(password is incorrect|invalid login|failed)/i.test(text),
      text.slice(0, 140).replace(/\n/g, " | "));
  } catch (e) {
    H.record("login-flow", false, e.message);
  }

  // Home sections when authenticated
  try {
    await page.goto(H.APP_URL + "/", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(Recommended|Category|Buy & Sell)/i, 60000);
    await sleep(2000);
    await H.shot(page, "24-home-auth");
    const text = await H.pageText(page);
    ["Recommended For You", "Softcopy Category", "Offers for You", "Top Sellers", "New Arrivals", "Browse by Category"]
      .forEach((section) => H.record("home-section: " + section, text.includes(section)));
  } catch (e) { H.record("home-auth", false, e.message); }
}

main().catch((e) => { console.error("RUNNER CRASH:", e); process.exit(1); });
