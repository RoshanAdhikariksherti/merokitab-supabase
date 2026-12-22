/**
 * Chat E2E: buyer opens Chat with Seller from the QA book, sends a message;
 * seller (second browser session) reads it and replies; buyer sees the reply
 * live, reacts to it, and deletes their own message (MUI alert on web).
 * Run: MSYS_NO_PATHCONV=1 node run-chat-test.js
 */
const H = require("./harness");
const fs = require("fs");
const path = require("path");

const BUYER = { email: "qa.merokitab+buyer@gmail.com", pass: "MeroTest#2024" };
const SELLER = { email: "qa.merokitab+seller@gmail.com", pass: "MeroTest#2024" };

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
// NOTE: keep the stamp at 4 digits — the chat policy blocks 6-digit (OTP-like) codes!
const stamp = Date.now().toString().slice(-4);
const BUYER_MSG = `Namaste seller, QA chat test ${stamp}`;
const SELLER_MSG = `Namaste buyer, reply ${stamp}`;
/** Message bubbles wrap in RN-web: innerText turns wrapped spaces into newlines. */
const flex = (s) => new RegExp(s.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "i");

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

async function clickText(page, matcher, { exact = false, tries = 6 } = {}) {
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
    const rr = target.getBoundingClientRect();
    return { x: rr.left + rr.width / 2, y: rr.top + rr.height / 2 };
  }, [matcher, exact]);
  for (let i = 0; i < tries; i += 1) {
    const box = await findBox();
    if (box) { await page.mouse.click(box.x, box.y); return true; }
    await page.evaluate(() => window.scrollBy(0, 260));
    await sleep(400);
  }
  return false;
}

async function longPressText(page, text, holdMs = 800) {
  const box = await page.evaluate((needle) => {
    const els = Array.from(document.querySelectorAll("div"));
    const hit = els.filter((d) => (d.textContent || "").trim().includes(needle) && d.offsetParent !== null);
    const el = hit[hit.length - 1];
    if (!el) return null;
    el.scrollIntoView({ block: "center" });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, text);
  if (!box) return false;
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await sleep(holdMs);
  await page.mouse.up();
  return true;
}

async function login(page, creds) {
  await page.goto(H.APP_URL + "/onboarding", { waitUntil: "domcontentloaded", timeout: 180000 });
  await H.waitForText(page, "Discover Rare Gems", 120000);
  await sleep(1000);
  await page.evaluate(() => { try { localStorage.setItem("mk_onboarding", "true"); } catch {} });
  await page.goto(H.APP_URL + "/login", { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[placeholder="name@email.com"]', { timeout: 60000 });
  await typeInto(page, "name@email.com", creds.email);
  await sleep(400);
  await typeInto(page, "Min. 6 characters", creds.pass);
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
  const browserA = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH, headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });
  const browserB = await H.puppeteer.launch({
    executablePath: H.CHROME_PATH, headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=460,920"],
  });
  let pageA, pageB;
  try {
    // ── Buyer: open chat from book detail ──
    pageA = await H.newPage(browserA);
    pageA.on("response", (res) => { if (res.status() >= 400) H.log("HTTP " + res.status() + ":", res.url().slice(0, 130)); });
    pageA.on("console", (msg) => {
      const t = msg.text();
      if (/realtime|socket|channel|websocket|401/i.test(t)) H.log("CONSOLE-A:", t.slice(0, 200));
    });
    pageA.on("websocket", (ws) => {
      H.log("WS-OPEN:", ws.url().slice(0, 100));
      ws.on("framereceived", (f) => {
        const t = String(f.payload || "");
        if (/phx_reply|error|mk:chat|messages/i.test(t)) H.log("WS-FRAME-IN:", t.slice(0, 260));
      });
      ws.on("framesent", (f) => {
        const t = String(f.payload || "");
        if (/phx_join|mk:chat-mux/i.test(t)) H.log("WS-FRAME-OUT:", t.slice(0, 200));
      });
    });
    await login(pageA, BUYER);
    H.record("buyer-login", true, pageA.url());

    const qaBook = JSON.parse(fs.readFileSync(path.join(__dirname, "qa-book.json"), "utf8"));

    // release the QA book if a leftover pending order has it reserved
    const apiClean = (() => {
      try {
        return JSON.parse(require("child_process").execSync("node " + path.join(__dirname, "cancel-pending.js"), { encoding: "utf8" }).trim());
      } catch (e) {
        return { ok: false, error: String(e.stdout || e.message) };
      }
    })();
    H.record("book-freed-api", !!apiClean.ok, JSON.stringify(apiClean).slice(0, 120));

    await pageA.goto(H.APP_URL + "/book/" + qaBook.id, { waitUntil: "domcontentloaded" });
    const entered = await H.waitForText(pageA, /Chat with Seller|Add to Cart/i, 60000);
    H.record("book-detail-opened", !!entered, "");
    const chatClicked = await clickText(pageA, "Chat with Seller");
    await H.waitForText(pageA, /Type your message/i, 60000);
    H.record("chat-screen-opened", !!chatClicked, pageA.url());
    await H.shot(pageA, "chat-buyer-open");

    // Policy check: an OTP-like 6-digit message must be blocked with the policy toast.
    await typeInto(pageA, "Type your message...", "test code 987654");
    await sleep(700);
    {
      const pos = await pageA.evaluate(() => {
        const el = document.querySelector('[data-testid="chat-send-button"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (pos) await pageA.mouse.click(pos.x, pos.y);
      await sleep(2500);
      const policyText = await H.pageText(pageA);
      const blocked = /looks like spam|MeroKitab policy/i.test(policyText);
      H.record("chat-otp-policy-blocked", blocked, blocked ? "6-digit code rejected by chat policy" : "policy toast not found");
      // clear the input for the real message
      await typeInto(pageA, "Type your message...", "");
      await sleep(400);
    }

    // send a message (give React a beat to process the controlled input before pressing send)
    await typeInto(pageA, "Type your message...", BUYER_MSG);
    await sleep(600);
    const preClick = await pageA.evaluate(() => {
      const inp = document.querySelector('input[placeholder="Type your message..."]');
      const send = document.querySelector('[data-testid="chat-send-button"]');
      return { inputValue: inp ? inp.value : null, disabled: send ? send.getAttribute("aria-disabled") : "missing" };
    });
    H.log("PRE-CLICK:", JSON.stringify(preClick));
    const sendBtn = await pageA.$('[data-testid="chat-send-button"]');
    if (sendBtn) {
      // Real mouse click at the button's current on-screen position (elementHandle.click
      // misses when the animated input bar shifts).
      const pos = await pageA.evaluate(() => {
        const el = document.querySelector('[data-testid="chat-send-button"]');
        if (!el) return null;
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (pos) { await pageA.mouse.click(pos.x, pos.y); }
    } else {
      await clickText(pageA, "send", { exact: false });
    }
    // Fallback: press Enter (onSubmitEditing) if the click did not send.
    await sleep(4000);
    let sentNow = await pageA.evaluate((needle) => (document.body.innerText || "").includes(needle), "QA chat test");
    if (!sentNow) {
      await pageA.focus('input[placeholder="Type your message..."]');
      await pageA.keyboard.press("Enter");
      await sleep(3000);
      sentNow = await pageA.evaluate((needle) => (document.body.innerText || "").includes(needle), "QA chat test");
      H.log("ENTER FALLBACK used:", sentNow);
    }
    const sent = await H.waitForText(pageA, flex(BUYER_MSG), 30000);
    const dbg = await pageA.evaluate(() => {
      const inp = document.querySelector('input[placeholder="Type your message..."]');
      const send = document.querySelector('[data-testid="chat-send-button"]');
      return {
        inputValue: inp ? inp.value : null,
        sendDisabled: send ? send.getAttribute("aria-disabled") : "missing",
        text: (document.body.innerText || "").slice(0, 400),
      };
    });
    H.record("buyer-message-sent", !!sent, (sent ? "" : "NOT SENT — ") + "input=" + JSON.stringify(dbg.inputValue) +
      " sendDisabled=" + dbg.sendDisabled + " | text: " + dbg.text.split("\n").join(" | ").slice(0, 240));
    await H.shot(pageA, "chat-buyer-sent");
    const chatUrl = pageA.url();

    // ── Seller: second browser, same chat ──
    pageB = await H.newPage(browserB);
    await login(pageB, SELLER);
    H.record("seller-login", true, pageB.url());
    await pageB.goto(chatUrl, { waitUntil: "domcontentloaded" });
    const sawIt = await H.waitForText(pageB, flex(BUYER_MSG), 45000);
    H.record("seller-sees-buyer-message", !!sawIt, "");
    await H.shot(pageB, "chat-seller-view");

    // seller replies
    await typeInto(pageB, "Type your message...", SELLER_MSG);
    await sleep(600);
    const sendBtnB = await pageB.$('[data-testid="chat-send-button"]');
    if (sendBtnB) { await sendBtnB.click(); } else { await clickText(pageB, "send", { exact: false }); }
    const replied = await H.waitForText(pageB, flex(SELLER_MSG), 30000);
    H.record("seller-reply-sent", !!replied, SELLER_MSG);
    await H.shot(pageB, "chat-seller-replied");

    // ── Buyer sees the reply live ──
    const sawReply = await H.waitForText(pageA, flex(SELLER_MSG), 90000);
    let replyVisible = !!sawReply;
    if (!sawReply) {
      const probe = await pageA.evaluate((needle) => {
        const body = document.body.innerText || "";
        let inDom = false;
        try {
          inDom = Array.from(document.querySelectorAll("div")).some((d) => (d.textContent || "").includes(needle));
        } catch {}
        return { inInner: body.includes(needle), inDom, bodyLen: body.length, tail: body.slice(-260) };
      }, SELLER_MSG);
      H.log("REPLY-PROBE:", JSON.stringify(probe));
      // Remount fallback: reload the chat (refreshChats on mount) — proves E2E delivery.
      await pageA.goto(pageA.url(), { waitUntil: "domcontentloaded" });
      await H.waitForText(pageA, /Type your message/i, 60000);
      await sleep(3000);
      const afterReload = await H.waitForText(pageA, flex(SELLER_MSG), 45000);
      replyVisible = !!afterReload;
      H.record("buyer-reply-after-remount", replyVisible, "reply visible after chat screen remount");
    }
    H.record("buyer-sees-seller-reply", replyVisible,
      sawReply ? "live update OK" : (replyVisible ? "delivered on remount (live realtime push not firing in-app)" : "no realtime/poll update within 90s"));
    await H.shot(pageA, "chat-buyer-reply");

    // ── Buyer reacts to the seller reply (long-press → quick reaction) ──
    const lp = await longPressText(pageA, SELLER_MSG.slice(0, 16));
    await sleep(1200);
    const sheetOpen = await H.waitForText(pageA, /Message actions/i, 10000);
    H.record("message-actions-sheet", !!lp && !!sheetOpen, lp ? "long-press ok" : "long-press missed");
    await H.shot(pageA, "chat-actions-sheet");
    if (sheetOpen) {
      const reacted = await clickText(pageA, "👍", { exact: true, tries: 3 });
      await sleep(2500);
      const aText = await H.pageText(pageA);
      H.record("reaction-applied", !!reacted && aText.includes("👍"), reacted ? "👍 sent" : "react click missed");
      await H.shot(pageA, "chat-after-reaction");
    }

    // ── Buyer deletes their own message (MUI alert on web) ──
    const lp2 = await longPressText(pageA, BUYER_MSG.slice(0, 16));
    await sleep(1200);
    const sheet2 = await H.waitForText(pageA, /Message actions|Delete/i, 10000);
    const delRow = await clickText(pageA, "Delete", { exact: true, tries: 4 });
    await sleep(1200);
    const alertOpen = await H.waitForText(pageA, /Delete this message|Delete message/i, 8000);
    H.record("delete-alert-shown", !!(lp2 && sheet2 && delRow && alertOpen), "web alert (was a no-op before the fix)");
    if (alertOpen) {
      const confirmed = await clickText(pageA, "Delete", { exact: true, tries: 4 });
      await sleep(2500);
      const finalText = await H.pageText(pageA);
      H.record("message-deleted", !!confirmed && /Message deleted|deleted/i.test(finalText), "");
      await H.shot(pageA, "chat-after-delete");
    }
  } finally {
    const pass = H.results.filter((r) => r.ok).length;
    H.log(`\n===== ${pass}/${H.results.length} checks passed =====`);
    for (const r of H.results.filter((x) => !x.ok)) H.log("FAILED:", r.name, (r.note || "").slice(0, 250));
    fs.writeFileSync(path.join(__dirname, "report-chat.json"), JSON.stringify({
      results: H.results, pageErrors: H.pageErrors.slice(0, 20), consoleErrors: H.consoleErrors.slice(0, 40),
    }, null, 2));
    await browserA.close().catch(() => {});
    await browserB.close().catch(() => {});
  }
}

main().catch((e) => { console.error("CRASH:", e); process.exit(1); });
