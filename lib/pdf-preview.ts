import { PDFDocument } from "pdf-lib";

/**
 * Builds the 20% preview that buyers get for a paid softcopy.
 *
 * The full file stays private and is only ever signed server-side after an entitlement check
 * (mk_softcopy_grant). The preview is a *separate* smaller PDF created at upload time, so the
 * full document is never downloaded by someone who has not paid — a client-side "hide the rest"
 * approach would still ship the whole file.
 */
export const PREVIEW_PAGE_RATIO = 0.2;
export const PREVIEW_MIN_PAGES = 1;
export const PREVIEW_MAX_PAGES = 12;

/** Table of contents style preview: 20% of the pages, at least one, never more than 12. */
export function previewPageCount(totalPages: number): number {
  if (!Number.isFinite(totalPages) || totalPages <= 0) return 0;
  const proportional = Math.ceil(totalPages * PREVIEW_PAGE_RATIO);
  return Math.min(PREVIEW_MAX_PAGES, Math.max(PREVIEW_MIN_PAGES, proportional));
}

export type PdfIo = {
  /** Reads a file URI as base64 (no data: prefix). */
  readBase64: (uri: string) => Promise<string>;
  /** Writes the base64 payload somewhere usable and returns its URI. */
  writeBase64: (base64: string) => Promise<string>;
};

export type PreviewResult = {
  uri: string;
  totalPages: number;
  previewPages: number;
};

/**
 * Returns null when a preview cannot be produced (encrypted/corrupt PDF, or a file with no pages).
 * Callers treat null as "no preview available" rather than blocking the upload.
 */
export async function buildPreviewPdf(
  sourceUri: string,
  io: PdfIo,
): Promise<PreviewResult | null> {
  try {
    const base64 = await io.readBase64(sourceUri);
    if (!base64) return null;

    const source = await PDFDocument.load(base64, { ignoreEncryption: false });
    const totalPages = source.getPageCount();
    const previewPages = previewPageCount(totalPages);
    if (previewPages <= 0) return null;

    const preview = await PDFDocument.create();
    // Preserve document metadata so the preview still shows a sensible title.
    const title = source.getTitle();
    const author = source.getAuthor();
    if (title) preview.setTitle(title);
    if (author) preview.setAuthor(author);
    preview.setProducer("MeroKitab");
    preview.setCreator("MeroKitab preview");

    const indices = Array.from({ length: previewPages }, (_, index) => index);
    const copied = await preview.copyPages(source, indices);
    for (const page of copied) preview.addPage(page);

    const previewBase64 = await preview.saveAsBase64({ useObjectStreams: true });
    const uri = await io.writeBase64(previewBase64);
    if (!uri) return null;

    return { uri, totalPages, previewPages };
  } catch {
    return null;
  }
}
