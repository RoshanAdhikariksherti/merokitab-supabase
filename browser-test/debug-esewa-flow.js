/**
 * Debug: does the eSewa checkout page auto-submit the form to the gateway?
 * Opens the saved checkoutUrl, logs every network request the page issues,
 * and locally verifies the form signature with the eSewa test secret.
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const puppeteer = require("puppeteer-core");

const CHROME_PATH = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const state = JSON.parse(fs.readFileSync(path.join(__dirname, "gateway-state.json"), "utf8"));
const checkoutUrl = state.url;

const requests = [];
const failures = [];

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: "new",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const page = await browser.newPage();
  page.on("request", (req) => {
    requests.push(`${req.method()} ${req.url().slice(0, 140)}`);
  });
  page.on("requestfailed", (req) => {
    failures.push(`${req.method()} ${req.url().slice(0, 120)} :: ${req.failure() && req.failure().errorText}`);
  });

  console.log("STEP 1: goto", checkoutUrl.slice(0, 110) + "...");
  await page.goto(checkoutUrl, { waitUntil: "domcontentloaded", timeout: 30000 });

  // Parse form inputs from the page.
  const form = await page.evaluate(() => {
    const el = document.getElementById("esewaForm");
    if (!el) return null;
    return {
      action: el.action,
      fields: Object.fromEntries([...el.querySelectorAll("input")].map((i) => [i.name, i.value])),
    };
  });

  if (!form) {
    console.log("FAIL: form not found on page");
  } else {
    console.log("\nSTEP 2: form action:", form.action);
    const { total_amount, transaction_uuid, product_code, signed_field_names, signature } = form.fields;
    const message = `${total_amount},${transaction_uuid},${product_code}`;
    console.log("STEP 3: locally verifying HMAC signature (signed_field_names:", signed_field_names + ")");
    // Secret from: supabase secrets list (ESEWA_SECRET_KEY) — official eSewa TEST secret.
    const expected = crypto.createHmac("sha256", "8gBm/:&EnhH.1/q").update(message).digest("base64");
    const matches = expected === signature;
    console.log("  message:", message);
    console.log("  expected sig:", expected);
    console.log("  form sig:   ", signature);
    console.log(matches ? "  SIGNATURE VALID ✓" : "  SIGNATURE MISMATCH ✗");
  }

  console.log("\nSTEP 4: waiting 25s to observe auto-submit / gateway requests...");
  await new Promise((r) => setTimeout(r, 25000));

  console.log("\nFINAL URL:", page.url());
  const text = await page.evaluate(() => document.body.innerText || "");
  console.log("PAGE TEXT:", text.slice(0, 200));

  console.log("\n=== REQUESTS ISSUED BY THE CHECKOUT PAGE ===");
  requests.forEach((r) => console.log(" ", r));
  console.log("=== FAILED REQUESTS ===");
  failures.forEach((r) => console.log(" ", r));
  if (!failures.length) console.log("  (none)");

  const posted = requests.some((r) => r.startsWith("POST https://rc-epay"));
  console.log("\nRESULT:", posted
    ? "AUTO-SUBMIT FIRED — POST to gateway issued. Gateway unreachable = external network issue, not an app bug."
    : "NO POST observed — auto-submit did not fire (would be an app bug).");

  await page.screenshot({ path: path.join(__dirname, "screenshots", "esewa-flow-final.png") });
  await browser.close();
  process.exit(0);
})().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
