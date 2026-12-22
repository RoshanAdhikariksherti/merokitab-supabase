/**
 * MeroKitab — automated browser feature test harness.
 * Drives the Expo web app with headless Chrome via puppeteer-core,
 * walks through every screen, and records console errors, page errors,
 * failed network requests, and per-screen DOM assertions.
 *
 * Usage:
 *   node run-tests.js                 # full run
 *   node run-tests.js --screens=home  # single screen
 *   node run-tests.js --headed        # visible browser
 */
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

const APP_URL = process.env.APP_URL || "http://localhost:8090";
const CHROME_PATH =
  process.env.CHROME_PATH ||
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const SHOT_DIR = path.join(__dirname, "screenshots");

if (!fs.existsSync(SHOT_DIR)) fs.mkdirSync(SHOT_DIR, { recursive: true });

const results = [];
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

function log(...args) {
  console.log(...args);
}

async function newPage(browser) {
  const page = await browser.newPage();
  await page.setViewport({ width: 420, height: 880, isMobile: true, hasTouch: true });
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
    if (msg.type() === "warning") {
      const t = msg.text();
      if (/supabase|network|failed|error/i.test(t)) consoleErrors.push("[warn] " + t);
    }
  });
  page.on("pageerror", (err) => pageErrors.push(String(err && err.message ? err.message : err)));
  page.on("requestfailed", (req) => {
    failedRequests.push(`${req.method()} ${req.url()} :: ${req.failure() && req.failure().errorText}`);
  });
  page.on("response", (res) => {
    if (res.status() >= 400 && !res.url().includes("supabase.co")) {
      failedRequests.push(`HTTP ${res.status()} ${res.url()}`);
    }
  });
  return page;
}

/** Grab visible text of the page (RN-web renders text into DOM). */
async function pageText(page) {
  return page.evaluate(() => document.body.innerText || "");
}

async function shot(page, name) {
  try {
    await page.screenshot({ path: path.join(SHOT_DIR, `${name}.png`) });
  } catch {}
}

function record(name, ok, note) {
  results.push({ name, ok, note });
  log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? "  — " + note : ""}`);
}

async function waitForText(page, needle, timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const text = await pageText(page);
    if (typeof needle === "string" ? text.includes(needle) : needle.test(text)) return text;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

async function clickTestId(page, id) {
  const el = await page.$(`[data-testid="${id}"]`);
  if (!el) throw new Error(`testID not found: ${id}`);
  await el.click();
}

async function clickByText(page, needle, scopeSel = "body") {
  const clicked = await page.evaluate((sel, txt) => {
    const root = document.querySelector(sel) || document.body;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walk.nextNode())) {
      const t = (node.textContent || "").trim();
      if (t && t.toLowerCase().includes(String(txt).toLowerCase())) {
        const clickable = node.parentElement.closest('[role="button"], button, [data-testid], div[onclick], [class*="Pressable"], a');
        if (clickable) {
          clickable.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
          return true;
        }
      }
    }
    return false;
  }, scopeSel, needle);
  if (!clicked) throw new Error(`text not clickable: ${needle}`);
}

module.exports = {
  puppeteer, APP_URL, CHROME_PATH, SHOT_DIR,
  results, consoleErrors, pageErrors, failedRequests,
  log, newPage, pageText, shot, record, waitForText,
  clickTestId, clickByText,
};
