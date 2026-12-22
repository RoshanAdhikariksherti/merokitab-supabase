/** Focus: after login + chat open, does the app open a Supabase realtime WebSocket? */
const H = require("./harness");
const path = require("path");
const fs = require("fs");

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
  if (!ok) throw new Error("field not found: " + ph);
}

(async () => {
  const browser = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH, headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });
  const page = await H.newPage(browser);
  const wsEvents = [];
  page.on("websocket", (ws) => {
    wsEvents.push("OPEN " + ws.url().slice(0, 110));
    console.log("WS-OPEN:", ws.url().slice(0, 110));
    ws.on("framereceived", (f) => {
      const t = String(f.payload || "");
      if (/phx_reply|error/i.test(t)) console.log("WS-IN:", t.slice(0, 200));
    });
    ws.on("close", () => console.log("WS-CLOSE:", ws.url().slice(0, 80)));
  });
  page.on("console", (m) => {
    const t = m.text();
    if (/realtime|channel|presence/i.test(t)) console.log("CONSOLE:", t.slice(0, 200));
  });

  // login buyer
  await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
  await H.waitForText(page, "Discover Rare Gems", 120000);
  await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); } catch {} });
  await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
  await typeInto(page, "name@email.com", "qa.merokitab+buyer@gmail.com");
  await sleep(300);
  await typeInto(page, "Min. 6 characters", "MeroTest#2024");
  const box = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll("div,button,span,a"));
    const m = els.filter((d) => (d.textContent || "").trim().toLowerCase() === "login" && d.offsetParent !== null);
    const btn = m[m.length - 1];
    const r = (btn.closest('[role="button"]') || btn).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
  await H.waitForText(page, /Namaste|Complete your profile/i, 60000);
  console.log("logged in, waiting 20s on home for realtime to connect...");
  await sleep(20000);
  console.log("WS events so far:", wsEvents.length);

  // open the chat screen directly
  await page.goto(H.APP_URL + "/chat/d4f4d7e0-4bdc-4c45-b40e-31848fb6bffd", { waitUntil: "domcontentloaded" });
  await H.waitForText(page, /Type your message/i, 60000);
  await sleep(15000);
  const text = await H.pageText(page);
  console.log("header shows Online?", /Online/i.test(text));
  console.log("TOTAL WS EVENTS:", wsEvents.length);
  wsEvents.forEach((e) => console.log("  ", e));
  await browser.close();
})().catch((e) => { console.error("CRASH:", e.message); process.exit(1); });
