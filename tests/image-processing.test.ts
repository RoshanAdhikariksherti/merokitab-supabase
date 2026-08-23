import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { calculateEdgeDensity, detectIfBookImage, detectImageFormat } from "../server/routes/helpers.ts";

function makeAvifHeaderBuffer() {
  const avif = Buffer.alloc(12);
  avif.write("ftyp", 4);
  avif.write("avif", 8);
  return avif;
}

test("detectImageFormat identifies common image signatures", () => {
  const jpeg = Buffer.alloc(12);
  jpeg[0] = 0xff;
  jpeg[1] = 0xd8;
  jpeg[2] = 0xff;
  assert.deepEqual(detectImageFormat(jpeg), { mime: "image/jpeg", ext: "jpg" });

  const png = Buffer.alloc(12);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
  assert.deepEqual(detectImageFormat(png), { mime: "image/png", ext: "png" });

  const avif = makeAvifHeaderBuffer();
  assert.deepEqual(detectImageFormat(avif), { mime: "image/avif", ext: "avif" });
});

test("detectImageFormat returns null for invalid or too-small buffers", () => {
  assert.equal(detectImageFormat(Buffer.from([0xff, 0xd8])), null);
  assert.equal(detectImageFormat(Buffer.from("not-an-image-format")), null);
});

test("calculateEdgeDensity returns normalized value for generated image", async () => {
  const generated = await sharp({
    create: {
      width: 256,
      height: 256,
      channels: 3,
      background: { r: 255, g: 255, b: 255 },
    },
  })
    .png()
    .toBuffer();

  const density = await calculateEdgeDensity(generated);
  assert.equal(Number.isFinite(density), true);
  assert.ok(density >= 0 && density <= 1);
});

test("detectIfBookImage rejects non-image buffers", async () => {
  const result = await detectIfBookImage(Buffer.from("not-a-book-image"));
  assert.equal(result.isBook, false);
  assert.match(result.reasons.join(","), /invalid_format|too_small|unreadable_image/);
});
