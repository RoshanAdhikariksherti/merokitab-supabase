import test from "node:test";
import assert from "node:assert/strict";

type ErrorLike = {
  status?: number;
  statusCode?: number;
  message?: string;
};

function deriveHttpError(err: unknown): { status: number; message: string } {
  const error = err as ErrorLike;
  const status = error.status || error.statusCode || 500;
  const message = error.message || "Internal Server Error";
  return { status, message };
}

function shouldCallNext(headersSent: boolean) {
  return headersSent;
}

test("derives status and message from structured error", () => {
  const result = deriveHttpError({ status: 404, message: "Not Found" });
  assert.equal(result.status, 404);
  assert.equal(result.message, "Not Found");
});

test("prefers statusCode when status is absent", () => {
  const result = deriveHttpError({ statusCode: 401, message: "Unauthorized" });
  assert.equal(result.status, 401);
  assert.equal(result.message, "Unauthorized");
});

test("falls back to internal server defaults", () => {
  const result = deriveHttpError({});
  assert.equal(result.status, 500);
  assert.equal(result.message, "Internal Server Error");
});

test("returns next-path when headers were already sent", () => {
  assert.equal(shouldCallNext(true), true);
  assert.equal(shouldCallNext(false), false);
});
