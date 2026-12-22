/**
 * Phase 2: authenticated client tests (no media).
 * Creates QA accounts via Supabase auth REST, logs in through the real Login UI,
 * then walks every authenticated screen and records state.
 * Run: MSYS_NO_PATHCONV=1 node run-auth-tests.js
 */
const H = require("./harness");
const fs = require("fs");
const path = require("path");

const SUPA_URL = "https://lxsfzqcicsqkucavkbjr.supabase.co";
const envVars = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    })
);
const ANON = envVars.EXPO_PUBLIC_SUPABASE_ANON_KEY;

const BUYER = { email: "qa.merokitab+buyer@gmail.com", pass: "MeroTest#2024", name: "QA Buyer" };
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024", name: "QA Seller" };

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function ensureAccount(acct) {
  const res = await fetch(`${SUPA_URL}/auth/v1/signup`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email: acct.email, password: acct.pass, data: { full_name: acct.name } }),
  });
  const json = await res.json().catch(() => ({}));
  if (json.access_token) return { created: true, ok: true };
  if (String(json.msg || "").includes("already")) return { created: false, ok: true };
  return { ok: false, msg: json.msg || res.status };
}

async function typeInto(page, ph, val) {
  const el = await page.$(`input[placeholder="${ph}"]`);
  if (!el) throw new Error(`input not found: ${ph}`);
  await el.click({ clickCount: 3 });
  await el.type(val, { delay: 8 });
}

async function clickExact(page, txt) {
  const ok = await page.evaluate((label) => {
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const btn = els.find(
      (d) => (d.textContent || "").trim().toLowerCase() === label.toLowerCase() &&
        (d.getAttribute("role") === "button" || d.querySelector("*") === null || d.tagName === "BUTTON" || d.tagName === "A")
    );
    const clickable = btn && (btn.closest('[role="button"]') || btn.closest("button") || btn.closest("a") || btn);
    if (clickable) { clickable.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); return true; }
    return false;
  }, txt);
  if (!ok) throw new Error(`button not found: ${txt}`);
}

async function dump(page, name, assertFn, note) {
  await sleep(2500);
  const text = await H.pageText(page);
  const ok = assertFn(text);
  H.record(name, ok, (ok ? "" : "TEXT: ") + (note || text.slice(0, 150).replace(/\n/g, " | ")));
  await H.shot(page, name.replace(/[^a-z0-9]+/gi, "-"));
  return text;
}

async function main() {
  // 1. ensure accounts exist
  const b = await ensureAccount(BUYER);
  const s = await ensureAccount(SELLER);
  H.record("qa-accounts-ready", b.ok && s.ok, JSON.stringify({ buyer: b, seller: s }));

  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });
  try {
    const page = await H.newPage(browser);
    page.setDefaultTimeout(120000);

    // 2. onboarding skip first (fresh browser profile)
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    try { await clickExact(page, "Skip"); } catch {}
    await sleep(2500);

    // 3. Login through the real UI
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(email|password)/i, 60000);
    await typeInto(page, "name@email.com", BUYER.email);
    await typeInto(page, "Min. 6 characters", BUYER.pass);
    await H.shot(page, "auth-login-filled");
    await clickExact(page, "Login");
    await sleep(6000);
    const afterLogin = await H.pageText(page);
    H.record("ui-login", !/incorrect|invalid|failed|error/i.test(afterLogin) && afterLogin.length > 30,
      afterLogin.slice(0, 130).replace(/\n/g, " | "));
    await H.shot(page, "auth-after-login");

    // 4. Home sections (authenticated, empty catalog)
    await page.goto(H.APP_URL + "/", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(Namaste|Recommended|Category|Softcopy)/i, 60000);
    await sleep(3000);
    const homeText = await dump(page, "auth-home", () => true);
    ["Recommended For You", "Softcopy Category", "Offers for You", "Top Sellers", "New Arrivals", "Browse by Category", "Near You"]
      .forEach((s) => H.record("home-section: " + s, homeText.includes(s)));

    // 5. Browse empty + search + filters
    await page.goto(H.APP_URL + "/browse", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(browse|books|filter)/i, 60000);
    const searchText = await dump(page, "auth-browse", (t) => /browse/i.test(t) || /no books/i.test(t));
    await typeInto(page, "Search books, authors...", "science");
    await sleep(2000);
    await dump(page, "auth-browse-search", () => true);
    // clear search
    await page.evaluate(() => {
      const el = document.querySelector('input[placeholder*="Search books"]');
      if (el) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
        setter.call(el, ""); el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await sleep(1000);

    // 6. Categories
    await page.goto(H.APP_URL + "/categories", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Fiction|Science|Category/i, 30000);
    await dump(page, "auth-categories", (t) => ["Fiction", "Science", "Education", "History"].filter((c) => t.includes(c)).length >= 4);

    // 7. Profile tabs
    await page.goto(H.APP_URL + "/profile", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(My Listings|Wishlist|Orders|Messages|QA)/i, 60000);
    const profText = await dump(page, "auth-profile", () => true);
    ["My Listings", "Wishlist", "Orders", "Messages"].forEach((t) => H.record("profile-tab: " + t, profText.includes(t)));
    for (const tab of ["Wishlist", "Orders", "Messages"]) {
      try { await clickExact(page, tab); await sleep(1500); await H.shot(page, "auth-profile-tab-" + tab.toLowerCase()); H.record("profile-tab-click: " + tab, true); }
      catch (e) { H.record("profile-tab-click: " + tab, false, e.message); }
    }

    // 8. Wallet (auth'd — no redirect)
    await page.goto(H.APP_URL + "/wallet", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /wallet|points/i, 30000);
    const walletText = await dump(page, "auth-wallet", (t) => /Available Points|Wallet/i.test(t));
    ["Total Earning Points", "Total Donated Points", "Donation History", "Earning Point History"].forEach((t) =>
      H.record("wallet-section: " + t, walletText.includes(t)));

    // 9. Features / Earn point (rewarded ad web behavior)
    await page.goto(H.APP_URL + "/features", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Earn Point|Watch/i, 30000);
    const featText = await dump(page, "auth-features", () => true);
    ["Video Ads", "Marketing Ads", "Google Ads", "Custom Ads", "Affiliate Links", "Referral Program", "Sponsored Listing", "Commission Support"]
      .forEach((m) => H.record("earn-module: " + m, featText.includes(m)));

    // 10. Notifications (auth'd)
    await page.goto(H.APP_URL + "/notifications", { waitUntil: "domcontentloaded" });
    await sleep(2500);
    const notifText = await H.pageText(page);
    H.record("auth-notifications", /notification|No notifications|all read/i.test(notifText) && !/onboarding/i.test(notifText),
      notifText.slice(0, 120).replace(/\n/g, " | "));
    await H.shot(page, "auth-notifications");

    // 11. Transactions (auth'd)
    await page.goto(H.APP_URL + "/transactions", { waitUntil: "domcontentloaded" });
    await sleep(2500);
    const txText = await H.pageText(page);
    H.record("auth-transactions", /Transaction|No transactions|Pending|Completed/i.test(txText),
      txText.slice(0, 120).replace(/\n/g, " | "));
    await H.shot(page, "auth-transactions");

    // 12. Settings: themes + support bot + account details
    await page.goto(H.APP_URL + "/settings", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Settings|Appearance/i, 30000);
    const setText = await dump(page, "auth-settings", (t) => /Appearance|Notifications/i.test(t));
    ["Standard Themes", "Premium Aether Themes", "Account & Activity", "About Mero Kitab"].forEach((t) =>
      H.record("settings-section: " + t, setText.includes(t)));
    // theme switch to Dark then back
    try {
      await clickExact(page, "Dark");
      await sleep(2000);
      await H.shot(page, "auth-settings-dark");
      await clickExact(page, "Blue");
      await sleep(1500);
      H.record("settings-theme-switch", true);
    } catch (e) { H.record("settings-theme-switch", false, e.message); }
    // support bot
    try {
      await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll("div,button"));
        const bot = els.find((d) => /chatbot|assistant/i.test(d.textContent || ""));
        if (bot) { bot.dispatchEvent(new MouseEvent("click", { bubbles: true })); return true; }
        return false;
      });
      await sleep(1500);
      await typeInto(page, "Type your question...", "How do I sell a book?");
      await page.keyboard.press("Enter");
      await sleep(1500);
      const botText = await H.pageText(page);
      H.record("settings-support-bot", /sell on MeroKitab|clear cover photo/i.test(botText), botText.slice(0, 100).replace(/\n/g, " | "));
      await H.shot(page, "auth-settings-bot");
    } catch (e) { H.record("settings-support-bot", false, e.message); }

    // 13. Edit profile (text only)
    await page.goto(H.APP_URL + "/edit-profile", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(Full Name|Basic Information|About You)/i, 60000);
    const epText = await dump(page, "auth-edit-profile", (t) => /Full Name|Basic Information/i.test(t));
    ["Full Name *", "Phone Number *", "About You", "Education", "Book Interests", "Gender", "Address / City"].forEach((t) =>
      H.record("edit-profile-field: " + t, epText.includes(t)));

    // 14. Verify phone screen renders
    await page.goto(H.APP_URL + "/verify-phone", { waitUntil: "domcontentloaded" });
    await sleep(2500);
    const vpText = await H.pageText(page);
    H.record("verify-phone-screen", /verify|whatsapp|phone|98/i.test(vpText), vpText.slice(0, 100).replace(/\n/g, " | "));
    await H.shot(page, "auth-verify-phone");

    // 15. Sell screen (form render only)
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(Book Details|Add to Listing|Book Photo)/i, 60000);
    const sellText = await dump(page, "auth-sell-form", (t) => /Book Details|Book Photo|Add to Listing/i.test(t));
    ["Book Photo", "Book Details", "Seller Location", "Negotiable", "Softcopy", "Upload PDF File", "Detect Exact Location"].forEach((t) =>
      H.record("sell-form-part: " + t, sellText.includes(t)));

    // 16. Cart (auth'd, empty)
    await page.goto(H.APP_URL + "/cart", { waitUntil: "domcontentloaded" });
    await sleep(2000);
    const cartText = await H.pageText(page);
    H.record("auth-cart", /cart is empty|Browse books|cart/i.test(cartText), cartText.slice(0, 100).replace(/\n/g, " | "));
    await H.shot(page, "auth-cart");

    // 17. Checkout guard (empty cart → redirect or message)
    await page.goto(H.APP_URL + "/checkout", { waitUntil: "domcontentloaded" });
    await sleep(2500);
    const coText = await H.pageText(page);
    H.record("auth-checkout-guard", /checkout|cart|empty|browse/i.test(coText), coText.slice(0, 120).replace(/\n/g, " | "));
    await H.shot(page, "auth-checkout-guard");
  } finally {
    const report = {
      results: H.results,
      consoleErrors: H.consoleErrors.slice(0, 60),
      pageErrors: H.pageErrors.slice(0, 30),
      failedRequests: H.failedRequests.slice(0, 60),
    };
    fs.writeFileSync(path.join(__dirname, "report-auth.json"), JSON.stringify(report, null, 2));
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, (r.note || "").slice(0, 200));
    if (H.pageErrors.length) { H.log("\nPage errors:"); H.pageErrors.slice(0, 15).forEach((e) => H.log(" -", e.slice(0, 250))); }
    await browser.close();
  }
}

main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
