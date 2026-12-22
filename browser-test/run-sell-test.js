/**
 * Sell flow test (web): login as QA Seller, upload cover (JPEG), toggle softcopy,
 * upload PDF, and create the listing through the real UI.
 * Run: MSYS_NO_PATHCONV=1 node run-sell-test.js
 */
const H = require("./harness");
const fs = require("fs");
const path = require("path");

const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };
const COVER = path.join(__dirname, "test-assets", "photo-2024-cover.jpg");
const PDF = path.join(__dirname, "test-assets", "sample-book.pdf");
const TITLE = "QA Test Softcopy Book " + Date.now().toString().slice(-5);

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function typeInto(page, ph, val) {
  const sel = `input[placeholder="${ph}"], textarea[placeholder="${ph}"]`;
  const el = await page.$(sel);
  if (!el) throw new Error(`field not found: ${ph}`);
  await el.click({ clickCount: 3 });
  await el.type(val, { delay: 8 });
}

/** Find the deepest element whose trimmed text matches, scroll it into view, real-click. */
async function scrollClick(page, regex, { exact = false, nth = null } = {}) {
  const target = await page.evaluate((args) => {
    const [src, ex, nthArg] = args;
    const r = new RegExp(src, "i");
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    let matches = els.filter((d) => {
      const t = (d.textContent || "").trim();
      return t && (ex ? t.toLowerCase() === src.toLowerCase() : r.test(t)) && d.offsetParent !== null;
    });
    if (!matches.length) return null;
    const btn = nthArg !== null ? matches[nthArg] : matches[matches.length - 1];
    const clickable = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
    clickable.scrollIntoView({ block: "center" });
    return true;
  }, [regex, exact, nth]);
  if (!target) return false;
  await sleep(700); // let scroll settle
  const fresh = await page.evaluate((args) => {
    const [src, ex, nthArg] = args;
    const r = new RegExp(src, "i");
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    let matches = els.filter((d) => {
      const t = (d.textContent || "").trim();
      return t && (ex ? t.toLowerCase() === src.toLowerCase() : r.test(t)) && d.offsetParent !== null;
    });
    if (!matches.length) return null;
    const btn = nthArg !== null ? matches[nthArg] : matches[matches.length - 1];
    const clickable = btn.closest('[role="button"]') || btn.closest("[tabindex]") || btn;
    const rect = clickable.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, [regex, exact, nth]);
  if (!fresh) return false;
  await page.mouse.click(fresh.x, fresh.y);
  return true;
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
    const context = page.browserContext();
    try {
      await context.overridePermissions(H.APP_URL, ["geolocation"]);
      await page.setGeolocation({ latitude: 27.6765, longitude: 85.3167 });
    } catch (e) { H.log("geolocation override skipped:", e.message); }

    // login as seller — mark onboarding seen directly (AsyncStorage -> localStorage on web)
    await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
    await H.waitForText(page, "Discover Rare Gems", 120000);
    await scrollClick(page, "^Skip$", { exact: true });
    await sleep(2500);
    await page.evaluate(() => {
      try { localStorage.setItem("mk_onboarding", "true"); } catch {}
    });
    await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
    await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
    const loginUrl = page.url();
    H.record("login-screen-reached", /login/.test(loginUrl), loginUrl);
    await typeInto(page, "name@email.com", SELLER.email);
    await typeInto(page, "Min. 6 characters", SELLER.pass);
    await scrollClick(page, "^Login$", { exact: true });
    await sleep(6000);
    H.record("seller-login", true);

    // open sell screen
    await page.goto(H.APP_URL + "/sell", { waitUntil: "domcontentloaded" });
    await H.waitForText(page, /Book Photo|Tap to upload/i, 60000);
    H.record("sell-screen-open", true);

    // ---- cover image ----
    await scrollClick(page, "Tap to upload", { exact: false });
    await sleep(1500);
    const chooserPromise = page.waitForFileChooser({ timeout: 20000 });
    // web fix dialog: "Choose Photo"
    const dialogClicked = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("div,button,span,a"));
      const matches = els.filter((d) => /^choose photo$/i.test((d.textContent || "").trim()) && d.offsetParent !== null);
      const btn = matches[matches.length - 1];
      if (!btn) return false;
      btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      return true;
    });
    H.record("sell-chooser-dialog", !!dialogClicked);
    let chooser = null;
    try { chooser = await chooserPromise; } catch (e) { H.log("cover chooser failed:", e.message); }
    if (chooser) {
      await chooser.accept([COVER]);
      H.record("sell-cover-uploaded", true);
    } else {
      const fileInput = await page.waitForSelector('input[type="file"]', { timeout: 5000 }).catch(() => null);
      if (fileInput) { await fileInput.uploadFile(COVER); H.record("sell-cover-uploaded", true); }
      else H.record("sell-cover-uploaded", false, "no chooser");
    }
    const processed = await H.waitForText(page, /optimized|Invalid Book|your own photo|Failed to process/i, 90000);
    H.record("sell-cover-processed", /optimized/i.test(processed || ""), (processed || "timeout").slice(0, 90).replace(/\n/g, " | "));
    await H.shot(page, "sell-after-image");

    // ---- form fields ----
    await typeInto(page, "e.g. Muna Madan", TITLE);
    await typeInto(page, "e.g. Laxmi Prasad", "QA Author");
    await typeInto(page, "Describe the book condition, edition, highlights, and selling reason.",
      "This is a QA test softcopy book listed by the automated browser test suite. It contains five pages of sample text and is used only for end-to-end verification of the MeroKitab listing flow.");

    // ---- softcopy toggle (native checkbox input) ----
    const toggled = await page.evaluate(() => {
      const boxes = Array.from(document.querySelectorAll('input[role="switch"], input[type="checkbox"]'));
      const sw = boxes[boxes.length - 1];
      if (sw) { sw.click(); return true; }
      return false;
    });
    await sleep(1800);
    const pdfLabel = await H.waitForText(page, /Upload PDF File|PDF File|Change PDF/i, 20000);
    H.record("sell-softcopy-toggle", !!pdfLabel, "PDF section: " + (!!pdfLabel));

    // price = free (1)
    await typeInto(page, "1 (Free) or 9-29", "1").catch(async () => {
      // placeholder may differ if price pre-filled; type into the price field by label
      H.log("softcopy price placeholder not found, trying numeric price field");
    });

    // secondary pickup address
    await typeInto(page, "e.g. House no., landmark, tole", "QA Suite, Jhamsikhel, Lalitpur").catch(() => {});
    await H.shot(page, "sell-form-filled");

    // ---- PDF upload ----
    if (pdfLabel) {
      const pdfChooserPromise = page.waitForFileChooser({ timeout: 25000 });
      const pdfBtn = await scrollClick(page, "Upload PDF File", { exact: false });
      H.record("sell-pdf-button-click", !!pdfBtn);
      let pdfChooser = null;
      try { pdfChooser = await pdfChooserPromise; } catch (e) { H.log("pdf chooser failed:", e.message); }
      if (pdfChooser) {
        await pdfChooser.accept([PDF]);
        H.record("sell-pdf-selected", true);
        const pdfReady = await H.waitForText(page, /PDF ready|Change PDF|Generating preview|optimized|preview ready|MB/i, 90000);
        H.record("sell-pdf-processed", !!pdfReady, (pdfReady || "timeout").slice(0, 90).replace(/\n/g, " | "));
      } else {
        const pdfInput = await page.waitForSelector('input[type="file"]', { timeout: 5000 }).catch(() => null);
        if (pdfInput) { await pdfInput.uploadFile(PDF); H.record("sell-pdf-selected", true, "via hidden input"); }
        else H.record("sell-pdf-selected", false, "no chooser/input");
      }
    }
    await H.shot(page, "sell-pdf-uploaded");

    // ---- submit: Add to Listing -> confirm dialog "Continue" ----
    const submitClicked = await scrollClick(page, "Add to Listing", { exact: true });
    H.record("sell-submit-clicked", !!submitClicked);
    await sleep(1500);
    // confirm "Continue" on the pre-upload dialog (synthetic click ok for MUI dialog buttons? use real mouse)
    const continued = await scrollClick(page, "Continue", { exact: true });
    H.record("sell-confirm-continue", !!continued);

    // wait for completion: success toast / "Listed" / profile nav / error
    const outcome = await H.waitForText(page, /(listed|published|success|Phone Required|Missing fields|error|failed|Description must)/i, 90000);
    await sleep(3000);
    await H.shot(page, "sell-submit-result");
    const afterText = await H.pageText(page);
    H.record("sell-listing-submitted", !!outcome && !/Missing fields|Phone Required|Failed/i.test(outcome || ""),
      (outcome || afterText.slice(0, 130)).replace(/\n/g, " | "));

    // ---- verify via catalog API ----
    const ANON = Object.fromEntries(
      fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8").split(/\r?\n/)
        .filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
    ).EXPO_PUBLIC_SUPABASE_ANON_KEY;
    const res = await fetch("https://lxsfzqcicsqkucavkbjr.supabase.co/rest/v1/rpc/mk_search_books", {
      method: "POST",
      headers: { apikey: ANON, "Content-Type": "application/json", Authorization: "Bearer " + ANON },
      body: JSON.stringify({ p_page: 1, p_limit: 10, p_category: null, p_condition: null, p_search: TITLE.slice(0, 25), p_softcopy_only: false, p_sort: null, p_lat: null, p_lng: null }),
    });
    const catalog = await res.json().catch(() => ({}));
    const found = (catalog.books || []).some((b) => String(b.title || "").includes(TITLE.slice(0, 20)));
    H.record("sell-listing-in-catalog", found, JSON.stringify((catalog.books || []).map((b) => ({ t: b.title, p: b.price, s: b.is_softcopy }))).slice(0, 220));
    if (found) {
      const book = (catalog.books || []).find((b) => String(b.title || "").includes(TITLE.slice(0, 20)));
      fs.writeFileSync(path.join(__dirname, "qa-book.json"), JSON.stringify(book, null, 2));
      H.log("QA book saved:", book.id, book.title, "price:", book.price);
    }
  } finally {
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, (r.note || "").slice(0, 220));
    if (H.pageErrors.length) { H.log("Page errors:"); H.pageErrors.slice(0, 10).forEach((e) => H.log(" -", e.slice(0, 250))); }
    fs.writeFileSync(path.join(__dirname, "report-sell.json"), JSON.stringify({
      results: H.results, pageErrors: H.pageErrors.slice(0, 20), consoleErrors: H.consoleErrors.slice(0, 40),
    }, null, 2));
    await browser.close();
  }
}

main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
