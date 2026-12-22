/** Convert the generated PNG cover into a camera-like JPEG via Chrome canvas. */
const fs = require("fs");
const path = require("path");
const H = require("./harness");
async function main() {
  const png = fs.readFileSync(path.join(__dirname, "test-assets", "book-cover.png"));
  const browser = await H.puppeteer.launch({ executablePath: H.CHROME_PATH, headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const dataUrl = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = "data:image/png;base64," + b64;
      await new Promise((r) => { img.onload = r; });
      const c = document.createElement("canvas");
      c.width = img.width; c.height = img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      return c.toDataURL("image/jpeg", 0.92);
    }, png.toString("base64"));
    const jpeg = Buffer.from(dataUrl.split(",")[1], "base64");
    fs.writeFileSync(path.join(__dirname, "test-assets", "photo-2024-cover.jpg"), jpeg);
    console.log("JPEG written:", jpeg.length, "bytes");
  } finally { await browser.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
