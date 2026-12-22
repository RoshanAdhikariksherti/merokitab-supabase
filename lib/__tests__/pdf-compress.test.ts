import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { compressPdf } from "@/lib/pdf-compress";

/**
 * Builds a PDF whose page carries a raw /DCTDecode image XObject.
 * The bytes are synthetic (no JPEG decoder runs here); what matters is that the object is shaped
 * exactly like a real embedded cover photo, which is what compressPdf rewrites.
 */
async function makePdfWithImage(pageCount: number, imageBytes = 4096): Promise<string> {
  const doc = await PDFDocument.create();
  const context = doc.context;
  for (let index = 0; index < pageCount; index += 1) {
    const page = doc.addPage([400, 600]);
    page.drawText("Page " + (index + 1), { x: 20, y: 560, size: 12 });

    const dict = context.obj({
      Type: "XObject",
      Subtype: "Image",
      Width: 40,
      Height: 60,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
      Filter: "DCTDecode",
    }) as PDFDict;
    const bytes = new Uint8Array(imageBytes).fill(200);
    const stream = PDFRawStream.of(dict, bytes);
    const ref = context.register(stream);

    const resources = page.node.Resources() as PDFDict;
    let xObjects = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
    if (!xObjects) {
      xObjects = context.obj({}) as PDFDict;
      resources.set(PDFName.of("XObject"), xObjects);
    }
    xObjects.set(PDFName.of("Im" + index), ref);
  }
  doc.setTitle("A very long title that would otherwise be stored in the file");
  doc.setAuthor("Some Author");
  return doc.saveAsBase64({ useObjectStreams: false });
}

describe("compressPdf", () => {
  it("re-encodes JPEG images and reports what changed", async () => {
    const source = await makePdfWithImage(3);
    let calls = 0;
    const result = await compressPdf(source, async (bytes) => {
      calls += 1;
      expect(bytes.length).toBe(4096);
      return { bytes: new Uint8Array(512).fill(9), width: 20, height: 30 };
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(calls).toBeGreaterThan(0);
    expect(result.totalImages).toBeGreaterThan(0);
    expect(result.recompressedImages).toBe(result.totalImages);
    expect(result.strippedMetadata).toBe(true);
    expect(result.base64.length).toBeLessThan(source.length);
  });

  it("keeps the original image when the re-encode is not smaller", async () => {
    const source = await makePdfWithImage(1);
    const result = await compressPdf(source, async () => null);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.recompressedImages).toBe(0);
    const loaded = await PDFDocument.load(result.base64);
    expect(loaded.getPageCount()).toBe(1);
  });

  it("preserves every page", async () => {
    const source = await makePdfWithImage(5);
    const result = await compressPdf(source, async () => ({
      bytes: new Uint8Array(256).fill(3),
      width: 20,
      height: 30,
    }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const loaded = await PDFDocument.load(result.base64);
    expect(loaded.getPageCount()).toBe(5);
  });

  it("refuses encrypted or unreadable input instead of corrupting it", async () => {
    const result = await compressPdf("not-a-pdf", async () => null);
    expect(result.ok).toBe(false);
  });

  it("reports zero images for a text-only PDF", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 400]).drawText("text only");
    const source = await doc.saveAsBase64({ useObjectStreams: false });
    let calls = 0;
    const result = await compressPdf(source, async () => {
      calls += 1;
      return { bytes: new Uint8Array(100), width: 1, height: 1 };
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.totalImages).toBe(0);
    expect(calls).toBe(0);
  });
});
