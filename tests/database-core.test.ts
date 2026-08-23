import test from "node:test";
import assert from "node:assert/strict";

/**
 * Logic extracted from server/database.ts
 */

type ParamsInput = unknown[] | Record<string, unknown>;

function compileSql(sqlText: string, params: ParamsInput = []) {
  const values: unknown[] = [];
  let text = sqlText.trim().replace(/;\s*$/, "");

  if (Array.isArray(params)) {
    let idx = 0;
    text = text.replace(/\?/g, () => {
      idx += 1;
      return `$${idx}`;
    });
    return { text, values: params };
  }

  text = text.replace(/@([a-zA-Z_][a-zA-Z0-9_]*)/g, (_match, key: string) => {
    values.push(params[key]);
    return `$${values.length}`;
  });
  return { text, values };
}

function quoteIdent(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

// Tests for compileSql

test("compileSql - array params (?)", () => {
    const sql = "SELECT * FROM users WHERE id = ? AND email = ?";
    const params = ["u1", "test@example.com"];
    const { text, values } = compileSql(sql, params);
    
    assert.strictEqual(text, "SELECT * FROM users WHERE id = $1 AND email = $2");
    assert.deepStrictEqual(values, params);
});

test("compileSql - object params (@key)", () => {
    const sql = "UPDATE books SET title = @title WHERE id = @id";
    const params = { title: "New Title", id: "b1" };
    const { text, values } = compileSql(sql, params);
    
    assert.strictEqual(text, "UPDATE books SET title = $1 WHERE id = $2");
    assert.deepStrictEqual(values, ["New Title", "b1"]);
});

test("compileSql - removes trailing semicolon", () => {
    const { text } = compileSql("SELECT 1;   ");
    assert.strictEqual(text, "SELECT 1");
});

test("quoteIdent - escaping", () => {
    assert.strictEqual(quoteIdent("users"), '"users"');
    assert.strictEqual(quoteIdent('table"name'), '"table""name"');
});

// Mocking PgStatement behavior (simplified version of class from database.ts)

test("PgStatement logic mock", async () => {
    const mockExecutor = {
        query: async (text: string, values: any[]) => {
            return {
                rows: [{ id: values[0], status: "mocked" }],
                rowCount: 1
            };
        }
    };

    const sqlText = "SELECT * FROM items WHERE id = ?";
    
    // Equivalent of get(...) in database.ts
    const get = async (executor: any, sql: string, ...params: any[]) => {
        const compiled = compileSql(`SELECT * FROM (${sql}) AS _q LIMIT 1`, params);
        const result = await executor.query(compiled.text, compiled.values);
        return result.rows[0];
    };

    const row = await get(mockExecutor, sqlText, "item-123");
    assert.ok(row);
    assert.strictEqual(row.id, "item-123");
});
