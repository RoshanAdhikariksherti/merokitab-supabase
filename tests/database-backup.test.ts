import test from "node:test";
import assert from "node:assert/strict";
import { createDatabaseBackup, initDatabase, pruneOldBackups } from "../server/database";

test("createDatabaseBackup returns managed postgres metadata", async () => {
  await initDatabase();
  const backup = createDatabaseBackup({
    directory: "tmp-managed",
    prefix: "test",
  });

  assert.equal(backup.mode, "managed-postgres");
  assert.equal(backup.backupPath, null);
  assert.equal(backup.sizeBytes, 0);
  assert.equal(backup.directory, "tmp-managed");
  assert.equal(backup.prefix, "test");
  assert.ok(typeof backup.note === "string" && backup.note.length > 0);
});

test("pruneOldBackups reports managed postgres no-op", () => {
  const result = pruneOldBackups({
    directory: "tmp-managed",
    retentionDays: 1,
  });

  assert.equal(result.mode, "managed-postgres");
  assert.equal(result.deleted, 0);
  assert.ok(typeof result.note === "string" && result.note.length > 0);
});
