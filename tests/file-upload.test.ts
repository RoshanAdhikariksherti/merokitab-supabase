import test from "node:test";
import assert from "node:assert/strict";
import { ALLOWED_BOOK_MIME_TYPES, validateFilesBuffer } from "../server/routes/helpers.ts";

function makeRes() {
  const state: { statusCode?: number; body?: unknown } = {};
  return {
    state,
    res: {
      status(code: number) {
        state.statusCode = code;
        return {
          json(payload: unknown) {
            state.body = payload;
          },
        };
      },
    },
  };
}

function makeJpegBuffer() {
  const jpeg = Buffer.alloc(12);
  jpeg[0] = 0xff;
  jpeg[1] = 0xd8;
  jpeg[2] = 0xff;
  return jpeg;
}

function makeMp4Buffer() {
  const mp4 = Buffer.alloc(12);
  mp4.write("ftyp", 4);
  return mp4;
}

test("validateFilesBuffer accepts valid image buffer and normalizes mimetype", () => {
  const middleware = validateFilesBuffer(ALLOWED_BOOK_MIME_TYPES);
  const req: any = {
    file: {
      buffer: makeJpegBuffer(),
      mimetype: "application/octet-stream",
    },
  };
  const { state, res } = makeRes();
  let nextCalled = false;

  middleware(req, res as any, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(state.statusCode, undefined);
  assert.equal(req.file.mimetype, "image/jpeg");
});

test("validateFilesBuffer rejects disallowed mime type even with valid magic bytes", () => {
  const middleware = validateFilesBuffer(ALLOWED_BOOK_MIME_TYPES);
  const req: any = {
    file: {
      buffer: makeMp4Buffer(),
      mimetype: "image/png",
    },
  };
  const { state, res } = makeRes();
  let nextCalled = false;

  middleware(req, res as any, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.statusCode, 400);
  assert.match(String((state.body as any)?.error || ""), /disallowed MIME type/i);
});

test("validateFilesBuffer rejects unknown/corrupted file buffers", () => {
  const middleware = validateFilesBuffer(ALLOWED_BOOK_MIME_TYPES);
  const req: any = {
    file: {
      buffer: Buffer.from("this-is-not-a-real-file"),
      mimetype: "application/pdf",
    },
  };
  const { state, res } = makeRes();
  let nextCalled = false;

  middleware(req, res as any, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(state.statusCode, 400);
  assert.match(String((state.body as any)?.error || ""), /unsupported|corrupted/i);
});
