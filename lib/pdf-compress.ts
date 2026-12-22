import { PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef } from "pdf-lib";

/**
 * Real PDF size reduction.
 *
 * Re-serialising a PDF (object streams) only saves a few percent, because the bytes are dominated
 * by the embedded JPEG scans. This module re-encodes those images at a lower resolution/quality,
 * strips document metadata and page thumbnails, then re-packs the file.
 *
 * The JPEG re-encoder is injected so the transformation can be unit tested in Node, while the app
 * uses expo-image-manipulator on device (see lib/media-optimizer.ts).
 */
export type JpegRecompressResult = { bytes: Uint8Array; width: number; height: number } | null;
export type JpegRecompressor = (bytes: Uint8Array) => Promise<JpegRecompressResult>;

export type CompressPdfResult =
  | {
      ok: true;
      base64: string;
      totalImages: number;
      recompressedImages: number;
      strippedMetadata: boolean;
    }
  | { ok: false; reason: string };

function toNameString(value: unknown): string {
  const named = value as { toString?: () => string } | undefined;
  return named?.toString?.() ?? "";
}

/** Iterates every /Image XObject that is stored as raw DCT (JPEG) bytes. */
function collectJpegImages(
  doc: PDFDocument,
): Array<{ rpc: PDFDocument["context"]; ref: PDFRef; dict: PDFDict; stream: PDFRawStream }> {
  const found: Array<{ rpc: PDFDocument["context"]; ref: PDFRef; dict: PDFDict; stream: PDFRawStream }> = [];
  for (const page of doc.getPages()) {
    const resources = page.node.Resources();
    if (!resources) continue;
    const xObjects = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
    if (!xObjects) continue;
    for (const [, rawRef] of xObjects.entries()) {
      const ref = rawRef as PDFRef;
      const object = doc.context.lookup(ref);
      if (!(object instanceof PDFRawStream)) continue;
      if (toNameString(object.dict.lookup(PDFName.of("Subtype"))) !== "/Image") continue;
      const filterName = toNameString(object.dict.lookup(PDFName.of("Filter")));
      if (!filterName.includes("DCTDecode")) continue;
      found.push({ rpc: doc.context, ref, dict: object.dict, stream: object });
    }
  }
  return found;
}

export async function compressPdf(
  sourceBase64: string,
  recompressJpeg: JpegRecompressor,
): Promise<CompressPdfResult> {
  if (!sourceBase64) return { ok: false, reason: "empty_file" };

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(sourceBase64, { ignoreEncryption: false, updateMetadata: false });
  } catch (error) {
    // Encrypted or malformed PDFs are never rewritten: a corrupt book file is worse than a big one.
    return { ok: false, reason: error instanceof Error ? error.message : "unreadable_pdf" };
  }

  let strippedMetadata = false;
  try {
    doc.catalog.delete(PDFName.of("Metadata"));
    strippedMetadata = true;
    // Old scanner/export tools leave big producer strings and thumbnails behind.
    for (const page of doc.getPages()) {
      if (page.node.has(PDFName.of("Thumb"))) page.node.delete(PDFName.of("Thumb"));
    }
  } catch {
    strippedMetadata = false;
  }

  const images = collectJpegImages(doc);
  let recompressedImages = 0;

  for (const image of images) {
    try {
      const original = image.stream.contents;
      if (!original || original.length < 1024) continue;
      const result = await recompressJpeg(original);
      if (!result || !result.bytes?.length) continue;
      // Only accept a meaningful win; otherwise keep the original bytes.
      if (result.bytes.length >= original.length * 0.92) continue;

      const nextDict = image.stream.dict;
      if (result.width > 0) nextDict.set(PDFName.of("Width"), PDFNumber.of(result.width));
      if (result.height > 0) nextDict.set(PDFName.of("Height"), PDFNumber.of(result.height));
      nextDict.delete(PDFName.of("DecodeParms"));
      nextDict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));

      image.rpc.assign(image.ref, PDFRawStream.of(nextDict, result.bytes));
      recompressedImages += 1;
    } catch {
      // A single undecodable image must not abort the whole compression.
    }
  }

  try {
    doc.setTitle("");
    doc.setAuthor("");
    doc.setSubject("");
    doc.setKeywords([]);
    doc.setProducer("MeroKitab");
    doc.setCreator("MeroKitab");
  } catch {
    // Metadata is optional.
  }

  try {
    const base64 = await doc.saveAsBase64({
      dataUri: false,
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
    return {
      ok: true,
      base64,
      totalImages: images.length,
      recompressedImages,
      strippedMetadata,
    };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "save_failed" };
  }
}
