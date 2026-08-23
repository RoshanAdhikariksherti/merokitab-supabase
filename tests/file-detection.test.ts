import test from "node:test";
import assert from "node:assert/strict";
import { detectFileFormat, detectPdfFormat } from "../server/routes/helpers.ts";

test("detectFileFormat magic bytes", () => {
    // JPEG (needs 12 bytes)
    const jpeg = Buffer.alloc(12);
    jpeg.writeUInt8(0xff, 0);
    jpeg.writeUInt8(0xd8, 1);
    jpeg.writeUInt8(0xff, 2);
    assert.deepEqual(detectFileFormat(jpeg), { mime: "image/jpeg", ext: "jpg" });

    // PNG (needs 12 bytes)
    const png = Buffer.alloc(12);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
    assert.deepEqual(detectFileFormat(png), { mime: "image/png", ext: "png" });

    // PDF
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj...");
    assert.deepEqual(detectFileFormat(pdf), { mime: "application/pdf", ext: "pdf" });

    // MP4
    const mp4 = Buffer.alloc(12);
    mp4.write("ftyp", 4);
    assert.deepEqual(detectFileFormat(mp4), { mime: "video/mp4", ext: "mp4" });
});

test("detectPdfFormat validation", () => {
    const valid = Buffer.from("%PDF-1.7\n...");
    assert.equal(detectPdfFormat(valid), true);

    const invalid = Buffer.from("NOT-A-PDF");
    assert.equal(detectPdfFormat(invalid), false);
    
    const short = Buffer.from("%PDF-");
    assert.equal(detectPdfFormat(short), false);
});
