/**
 * Buyer flow test (idempotent): login as QA Buyer, clear any leftover cart
 * items, open the QA listing detail directly, wishlist it, add to cart
 * (confirming the purchase warning), and verify the cart.
 * Run: MSYS_NO_PATHCONV=1 node run-buy-test.js
 */
const H = require("./harness");
const fs = require("fs");
const path = require("path");

const BUYER = { email: "qa.merokitab+buyer@gmail.com", pass: "MeroTest#2024" };
const qaBook = JSON.parse(fs.readFileSync(path.join(__dirname, "qa-book.json"), "utf8"));

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function typeInto(page, ph, val) {
  const ok = await page.evaluate((args) => {
    const [phv, v] = args;
    const el = document.querySelector(`input[placeholder="${phv}"], textarea[placeholder="${phv}"]`);
    if (!el) return false;
    el.focus();
    const proto = el.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }, [ph, val]);
  if (!ok) throw new Error(`field not found: ${ph}`);
}

async function scrollClick(page, matcher, { exact = false } = {}) {
  const findBox = () => page.evaluate((args) => {
    const [src, ex] = args;
    const bare = src.replace(/^\^/, "").replace(/\$$/, "");
    const r = new RegExp(src, "i");
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const matches = els.filter((d) => {
      const t = (d.textContent || "").trim();
      return t && (ex ? t.toLowerCase() === bare.toLowerCase() : r.test(t)) && d.offsetParent !== null;
    });
    const btn = matches[matches.length - 1];
    if (!btn) return null;
    const target = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
    target.scrollIntoView({ block: "center" });
    const rect = target.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, [matcher, exact]);
  const box1 = await findBox();
  if (!box1) return false;
  await sleep(700);
  const box2 = await findBox();
  if (!box2) return false;
  await page.mouse.click(box2.x, box2.y);
  return true;
}

async function login(page, acct) {
  await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
  await H.waitForText(page, "Discover Rare Gems", 120000);
  await sleep(1200);
  await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); } catch {} });
  await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
  await typeInto(page, "name@email.com", acct.email);
  await sleep(400);
  await typeInto(page, "Min. 6 characters", acct.pass);
  const box = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
    const btn = m[m.length - 1];
    const r = (btn.closest('[role="button"]') || btn).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
  await H.waitForText(page, /Namaste|Complete your profile/i, 60000);
}

async function main() {
  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });
  try {
    const page = await H.newPage(browser);
    page.setDefaultTimeout(120000);
    await login(page, BUYER);
    H.record("buyer-login", true, page.url());

    // ---- home sections with a live listing ----
    await page.goto(H.APP_URL + "/", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /New Arrivals|Recommended|Browse by Category/i, 60000);
    await sleep(3000);
    const homeText = await H.pageText(page);
    ["Recommended For You", "Softcopy Category", "Near You", "New Arrivals", "Browse by Category"]
      .forEach((s) => H.record("home-section: " + s, homeText.includes(s)));
    await H.shot(page, "buy-home");

    // ---- browse search ----
    await page.goto(H.APP_URL + "/browse", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /(browse|items)/i, 60000);
    await typeInto(page, "Search books, authors...", "QA Hardy");
    await sleep(2500);
    const browseText = await H.pageText(page);
    H.record("browse-search-finds-book", /QA Hardy/i.test(browseText));
    await H.shot(page, "buy-browse-search");

    // ---- clean slate: remove leftover cart item ----
    await page.goto(H.APP_URL + "/cart", { waitUntil: "domcontentloaded" });
    await sleep(2500);
    let cartText = await H.pageText(page);
    if (/QA Hardy/i.test(cartText)) {
      // The remove control is a red trash-outline icon (Ionicons glyph), not text.
      const trashOk = await page.evaluate(() => {
        const glyphs = Array.from(document.querySelectorAll("div,span")).filter((d) => {
          if (d.offsetParent === null || (d.textContent || "").length !== 1) return false;
          const cs = window.getComputedStyle(d);
          return /ionicons/i.test(cs.fontFamily) && cs.color.replace(/\s/g, "") === "rgb(239,68,68)";
        });
        if (!glyphs.length) return null;
        const target = glyphs[0].closest('[role="button"]') || glyphs[0].closest("[tabindex]") || glyphs[0].parentElement;
        const r = target.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (trashOk) {
        target_loop: for (let attempt = 0; attempt < 3; attempt++) {
          await page.mouse.click(trashOk.x, trashOk.y);
          await sleep(2500);
          const now = await H.pageText(page);
          if (!/QA Hardy/i.test(now)) break target_loop;
        }
      }
      await sleep(1500);
      cartText = await H.pageText(page);
      H.record("cart-cleanup", !/QA Hardy/i.test(cartText), "leftover item removed: " + (!!trashOk));
    } else {
      H.record("cart-cleanup", true, "cart already empty");
    }

    // ---- book detail (direct URL) ----
    await page.goto(H.APP_URL + "/book/" + qaBook.id, { waitUntil: "domcontentloaded" });
    const ready = await H.waitForText(page, /Add to Cart/i, 45000);
    await sleep(1500);
    const detailText = await H.pageText(page);
    H.record("book-detail-ready", !!ready, detailText.slice(0, 100).split("\n").join(" | "));
    ["Add to Cart", "Buy Now", "Chat with Seller", "Seller Info", "Description"].forEach((label) =>
      H.record("detail-part: " + label, detailText.includes(label)));
    await H.shot(page, "buy-book-detail");

    // ---- wishlist: click the top-right heart glyph ----
    const heartOk = await page.evaluate(() => {
      const glyphs = Array.from(document.querySelectorAll("div,span")).filter((d) => {
        if (d.offsetParent === null || (d.textContent || "").length !== 1) return false;
        const r = d.getBoundingClientRect();
        return r.top < 240 && r.width > 0 && /ionicons/i.test(window.getComputedStyle(d).fontFamily);
      }).map((d) => ({ d, r: d.getBoundingClientRect() })).sort((a, b) => b.r.right - a.r.right);
      if (!glyphs.length) return null;
      const target = glyphs[0].d.closest('[role="button"]') || glyphs[0].d.closest("[tabindex]") || glyphs[0].d.parentElement;
      const tb = target.getBoundingClientRect();
      return { x: tb.left + tb.width / 2, y: tb.top + tb.height / 2 };
    });
    if (heartOk) {
      await page.mouse.click(heartOk.x, heartOk.y);
      await sleep(2000);
    }
    H.record("wishlist-toggle", !!heartOk, heartOk ? "heart clicked at " + Math.round(heartOk.x) + "," + Math.round(heartOk.y) : "heart glyph not found");
    await H.shot(page, "buy-wishlist");

    // ---- add to cart -> confirm warning ----
    const cartBtn = await scrollClick(page, "Add to Cart", { exact: true });
    const warned = await H.waitForText(page, /Purchase Warning/i, 10000).catch(() => null);
    H.record("cart-warning-dialog", !!warned, warned ? "shown" : "not shown");
    if (warned) {
      await scrollClick(page, "Confirm", { exact: true });
      const added = await H.waitForText(page, /Added to Cart|has been added/i, 30000);
      await sleep(1500);
      H.record("add-to-cart", !!added, (added || "timeout").slice(0, 100).split("\n").join(" | "));
    } else {
      H.record("add-to-cart", !!cartBtn && false, "no warning dialog");
    }
    await H.shot(page, "buy-add-to-cart");

    // ---- cart shows the book ----
    await page.goto(H.APP_URL + "/cart", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /QA Hardy|cart is empty/i, 30000);
    await sleep(2000);
    const cartNow = await H.pageText(page);
    H.record("cart-shows-book", /QA Hardy/i.test(cartNow), cartNow.slice(0, 160).split("\n").join(" | "));
    ["Order Summary", "Total Amount", "Proceed to checkout"].forEach((s) =>
      H.record("cart-part: " + s, cartNow.includes(s)));
    await H.shot(page, "buy-cart");

    // ---- profile wishlist has the book (toggle-aware: favorite if missing) ----
    async function profileWishlistHasBook() {
      await page.goto(H.APP_URL + "/profile", { waitUntil: "domcontentloaded" });
      await H.waitForText(page, /My Listings|Wishlist/i, 30000);
      await sleep(2000);
      await scrollClick(page, "Wishlist", { exact: true }).catch(() => {});
      await sleep(2000);
      return /QA Hardy/i.test(await H.pageText(page));
    }
    let wishOk = await profileWishlistHasBook();
    if (!wishOk) {
      // The heart toggle may have unfavorited a previously-favorited book: toggle again.
      await page.goto(H.APP_URL + "/book/" + qaBook.id, { waitUntil: "domcontentloaded" });
      await H.waitForText(page, /Description|QA Hardy/i, 45000);
      await sleep(1500);
      const heart = await page.evaluate(() => {
        const glyphs = Array.from(document.querySelectorAll("div,span")).filter((d) => {
          if (d.offsetParent === null || (d.textContent || "").length !== 1) return false;
          const r = d.getBoundingClientRect();
          return r.top < 240 && r.width > 0 && /ionicons/i.test(window.getComputedStyle(d).fontFamily);
        }).map((d) => ({ d, r: d.getBoundingClientRect() })).sort((a, b) => b.r.right - a.r.right);
        if (!glyphs.length) return null;
        const target = glyphs[0].d.closest('[role="button"]') || glyphs[0].d.closest("[tabindex]") || glyphs[0].d.parentElement;
        const tb = target.getBoundingClientRect();
        return { x: tb.left + tb.width / 2, y: tb.top + tb.height / 2 };
      });
      if (heart) { await page.mouse.click(heart.x, heart.y); await sleep(2000); }
      wishOk = await profileWishlistHasBook();
    }
    H.record("profile-wishlist-has-book", wishOk, wishOk ? "book in wishlist" : "still missing");
    await H.shot(page, "buy-profile-wishlist");
  } finally {
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, (r.note || "").slice(0, 220));
    if (H.pageErrors.length) { H.log("Page errors:"); H.pageErrors.slice(0, 8).forEach((e) => H.log(" -", e.slice(0, 250))); }
    fs.writeFileSync(path.join(__dirname, "report-buy.json"), JSON.stringify({
      results: H.results, pageErrors: H.pageErrors.slice(0, 20), consoleErrors: H.consoleErrors.slice(0, 40),
    }, null, 2));
    await browser.close();
  }
}

main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
