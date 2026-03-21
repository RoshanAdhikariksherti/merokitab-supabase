import test from "node:test";
import assert from "node:assert/strict";

test("createDatabaseBackup returns managed postgres metadata", async () => {
  process.env.DATABASE_URL = "postgres://mock:mock@localhost/mock";
  const { createDatabaseBackup } = await import("../server/database.ts");
  
  const backup = await createDatabaseBackup({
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

test("pruneOldBackups reports managed postgres no-op", async () => {
  process.env.DATABASE_URL = "postgres://mock:mock@localhost/mock";
  const { pruneOldBackups } = await import("../server/database.ts");

  const result = await pruneOldBackups({
    directory: "tmp-managed",
    retentionDays: 1,
  });

  assert.equal(result.mode, "managed-postgres");
  assert.equal(result.deleted, 0);
  assert.ok(typeof result.note === "string" && result.note.length > 0);
});
