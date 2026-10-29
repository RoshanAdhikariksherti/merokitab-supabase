import test from "node:test";
import assert from "node:assert/strict";

import { CHUNK_SIZE, createChunkedStorage } from "../lib/session-storage-chunks.ts";

function fakeStore() {
  const data = new Map<string, string>();
  return {
    data,
    get: (key: string) => data.get(key) ?? null,
    set: (key: string, value: string) => {
      data.set(key, value);
    },
    del: (key: string) => {
      data.delete(key);
    },
  };
}

test("chunked storage round-trips a small value", async () => {
  const store = fakeStore();
  const storage = createChunkedStorage(store);
  const value = JSON.stringify({ access_token: "short", refresh_token: "also-short" });

  await storage.setItem("sb-ref-session", value);

  assert.equal(await storage.getItem("sb-ref-session"), value);
});

test("chunked storage round-trips a session larger than one chunk", async () => {
  const store = fakeStore();
  const storage = createChunkedStorage(store);
  // A Google OAuth session puts a long id_token in the payload, which is what overflowed
  // expo-secure-store's per-item limit.
  const value = JSON.stringify({ access_token: "a".repeat(CHUNK_SIZE * 3 + 137) });

  await storage.setItem("sb-ref-session", value);

  assert.equal(await storage.getItem("sb-ref-session"), value);
  assert.ok(store.data.size > 3, "expected the value to be split across fragments");
});

test("a shorter replacement session deletes the leftover fragments", async () => {
  const store = fakeStore();
  const storage = createChunkedStorage(store);

  await storage.setItem("sb-ref-session", JSON.stringify({ t: "x".repeat(CHUNK_SIZE * 4) }));
  const fragmentKeysAfterLargeWrite = [...store.data.keys()].filter((key) =>
    key.endsWith("__3"),
  );
  assert.equal(fragmentKeysAfterLargeWrite.length, 1);

  await storage.setItem("sb-ref-session", JSON.stringify({ t: "small" }));

  assert.equal(
    [...store.data.keys()].some((key) => key.endsWith("__3")),
    false,
    "stale fragment from the previous session is still on the device",
  );
  assert.deepEqual(
    [...store.data.keys()].filter((key) => key.startsWith("sb-ref-session")).sort(),
    ["sb-ref-session__0", "sb-ref-session__count"],
    "only the single live fragment and the counter should remain",
  );
  assert.equal(JSON.parse(await storage.getItem("sb-ref-session")).t, "small");
});

test("removeItem clears every fragment and the counter", async () => {
  const store = fakeStore();
  const storage = createChunkedStorage(store);
  const value = "y".repeat(CHUNK_SIZE * 2 + 5);

  await storage.setItem("sb-ref-session", value);
  await storage.removeItem("sb-ref-session");

  assert.equal(store.data.size, 0);
  assert.equal(await storage.getItem("sb-ref-session"), null);
});

test("reads a session written before chunking existed", async () => {
  const store = fakeStore();
  const storage = createChunkedStorage(store);
  store.data.set("sb-ref-session", "legacy-value");

  assert.equal(await storage.getItem("sb-ref-session"), "legacy-value");

  await storage.setItem("sb-ref-session", "new-value");
  assert.equal(await storage.getItem("sb-ref-session"), "new-value");
  assert.equal(store.data.has("sb-ref-session"), false, "bare key should be replaced");
});

test("a partially missing fragment set is treated as no session", async () => {
  const store = fakeStore();
  const storage = createChunkedStorage(store);

  await storage.setItem("sb-ref-session", "z".repeat(CHUNK_SIZE * 3));
  store.data.delete(`sb-ref-session__1`);

  assert.equal(await storage.getItem("sb-ref-session"), null);
});
