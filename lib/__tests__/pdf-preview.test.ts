import { PDFDocument } from "pdf-lib";
import { buildPreviewPdf, previewPageCount, PREVIEW_MAX_PAGES } from "@/lib/pdf-preview";

function inMemoryIo() {
  const store = new Map<string, string>();
  let counter = 0;
  return {
    store,
    io: {
      readBase64: async (uri: string) => {
        const value = store.get(uri);
        if (!value) throw new Error("missing " + uri);
        return value;
      },
      writeBase64: async (base64: string) => {
        const uri = "memory://preview-" + counter++;
        store.set(uri, base64);
        return uri;
      },
    },
  };
}

async function makePdf(pages: number): Promise<string> {
  const doc = await PDFDocument.create();
  doc.setTitle("Computer Networks");
  doc.setAuthor("Author");
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([300, 400]);
    page.drawText("Page " + (i + 1), { x: 24, y: 300, size: 18 });
  }
  return doc.saveAsBase64({ useObjectStreams: true });
}

describe("previewPageCount", () => {
  it("takes 20% of the pages", () => {
    expect(previewPageCount(20)).toBe(4);
    expect(previewPageCount(50)).toBe(10);
  });

  it("never returns zero for a real document", () => {
    expect(previewPageCount(1)).toBe(1);
    expect(previewPageCount(3)).toBe(1);
    expect(previewPageCount(4)).toBe(1);
  });

  it("caps very large documents", () => {
    expect(previewPageCount(400)).toBe(PREVIEW_MAX_PAGES);
  });

  it("returns zero when there is nothing to preview", () => {
    expect(previewPageCount(0)).toBe(0);
    expect(previewPageCount(-5)).toBe(0);
    expect(previewPageCount(Number.NaN)).toBe(0);
  });
});

describe("buildPreviewPdf", () => {
  it("produces a smaller PDF that keeps only the first 20% of pages", async () => {
    const { store, io } = inMemoryIo();
    const full = await makePdf(20);
    store.set("memory://full.pdf", full);

    const result = await buildPreviewPdf("memory://full.pdf", io);

    expect(result).not.toBeNull();
    expect(result?.totalPages).toBe(20);
    expect(result?.previewPages).toBe(4);

    const previewBase64 = store.get(result!.uri)!;
    const previewDoc = await PDFDocument.load(previewBase64);
    expect(previewDoc.getPageCount()).toBe(4);
    expect(previewDoc.getTitle()).toBe("Computer Networks");
    // The preview must be smaller than the original it came from.
    expect(previewBase64.length).toBeLessThan(full.length);
  });

  it("keeps at least one page for a two-page document", async () => {
    const { store, io } = inMemoryIo();
    store.set("memory://short.pdf", await makePdf(2));
    const result = await buildPreviewPdf("memory://short.pdf", io);
    expect(result?.previewPages).toBe(1);
    expect((await PDFDocument.load(store.get(result!.uri)!)).getPageCount()).toBe(1);
  });

  it("returns null for an unreadable file instead of throwing", async () => {
    const { io } = inMemoryIo();
    const result = await buildPreviewPdf("memory://nope.pdf", io);
    expect(result).toBeNull();
  });

  it("returns null for a corrupt PDF", async () => {
    const { store, io } = inMemoryIo();
    store.set("memory://bad.pdf", "bm90IGEgcGRm");
    await expect(buildPreviewPdf("memory://bad.pdf", io)).resolves.toBeNull();
  });
});
