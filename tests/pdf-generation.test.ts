import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { compressPdfBuffer, detectPdfFormat } from "../server/routes/helpers.ts";

async function buildSimplePdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([300, 300]);
  const bytes = await pdf.save();
  return Buffer.from(bytes);
}

test("detectPdfFormat validates PDF signature and version", () => {
  const valid = Buffer.from("%PDF-1.7\n...");
  const invalid = Buffer.from("NOT_PDF");

  assert.equal(detectPdfFormat(valid), true);
  assert.equal(detectPdfFormat(invalid), false);
});

test("compressPdfBuffer returns valid optimized PDF metadata", async () => {
  const input = await buildSimplePdf();
  const result = await compressPdfBuffer(input);

  assert.equal(detectPdfFormat(result.buffer), true);
  assert.ok(result.originalSize > 0);
  assert.ok(result.compressedSize > 0);
  assert.ok(result.compressedSize <= result.originalSize);
});

test("compressPdfBuffer throws for invalid PDF input", async () => {
  await assert.rejects(
    async () => compressPdfBuffer(Buffer.from("plain-text")),
    /Invalid PDF file signature/,
  );
});
