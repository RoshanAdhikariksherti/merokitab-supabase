import "dotenv/config";
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, type PoolClient, type QueryResult } from "pg";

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

async function queryWith(
  executor: Pick<Pool, "query"> | Pick<PoolClient, "query">,
  sqlText: string,
  params?: ParamsInput,
) {
  const compiled = compileSql(sqlText, params || []);
  return executor.query(compiled.text, compiled.values);
}

export type RunResult = { changes: number; lastInsertRowid?: string | number | null };

class PgStatement {
  constructor(
    private readonly executor: Pick<Pool, "query"> | Pick<PoolClient, "query">,
    private readonly sqlText: string,
  ) { }

  async get(...params: unknown[]) {
    const result = await queryWith(
      this.executor,
      `SELECT * FROM (${this.sqlText}) AS _mk_q LIMIT 1`,
      params,
    );
    return result.rows[0];
  }

  async all(...params: unknown[]) {
    const result = await queryWith(this.executor, this.sqlText, params);
    return result.rows;
  }

  async run(...params: unknown[]) {
    let finalParams: ParamsInput = params;
    if (params.length === 1 && params[0] && typeof params[0] === "object" && !Array.isArray(params[0])) {
      finalParams = params[0] as Record<string, unknown>;
    }
    const result = await queryWith(this.executor, this.sqlText, finalParams);
    const output: RunResult = { changes: result.rowCount || 0, lastInsertRowid: null };
    return output;
  }
}

class PgDatabase {
  constructor(private readonly executor: Pool | PoolClient) { }

  prepare(sqlText: string) {
    return new PgStatement(this.executor, sqlText);
  }

  async exec(sqlText: string) {
    return queryWith(this.executor, sqlText, []);
  }
}

function quoteIdent(value: string) {
  return `"${value.replace(/"/g, "\"\"")}"`;
}

const databaseUrl = process.env.DATABASE_URL?.trim() || "";
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required. SQLite runtime has been removed.");
}

const IS_PRODUCTION_DB = process.env.NODE_ENV === "production";
const poolOptions = {
  max: Math.max(2, Number(process.env.PG_POOL_MAX || 10)),
  idleTimeoutMillis: Math.max(1_000, Number(process.env.PG_IDLE_TIMEOUT_MS || 30_000)),
  connectionTimeoutMillis: Math.max(1_000, Number(process.env.PG_CONNECT_TIMEOUT_MS || 10_000)),
  // Enforce TLS/SSL in production unless explicitly disabled via PG_SSL=false
  ssl: process.env.PG_SSL === "false" ? false : (IS_PRODUCTION_DB ? { rejectUnauthorized: false } : undefined),
};

const pool = new Pool({
  connectionString: databaseUrl,
  ...poolOptions
});

const databaseReadUrl = process.env.DATABASE_READ_URL?.trim() || "";
const readPool = (databaseReadUrl && databaseReadUrl !== databaseUrl) 
  ? new Pool({ connectionString: databaseReadUrl, ...poolOptions }) 
  : pool;

const txStorage = new AsyncLocalStorage<PgDatabase>();

async function ensureCoreSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      bio TEXT NOT NULL DEFAULT '',
      avatar_url TEXT NOT NULL DEFAULT '',
      avatar_updated_at TIMESTAMPTZ,
      instagram_url TEXT NOT NULL DEFAULT '',
      auth_provider TEXT NOT NULL DEFAULT 'email',
      email_verified SMALLINT NOT NULL DEFAULT 0,
      email_verified_at TIMESTAMPTZ,
      two_factor_enabled SMALLINT NOT NULL DEFAULT 0,
      notifications_enabled SMALLINT NOT NULL DEFAULT 1,
      push_token TEXT NOT NULL DEFAULT '',
      push_token_updated_at TIMESTAMPTZ,
      language TEXT NOT NULL DEFAULT 'en',
      theme TEXT NOT NULL DEFAULT 'system',
      token_version INTEGER NOT NULL DEFAULT 0,
      location_name TEXT NOT NULL DEFAULT '',
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      seller_level INTEGER NOT NULL DEFAULT 1,
      total_sold INTEGER NOT NULL DEFAULT 0,
      total_bought INTEGER NOT NULL DEFAULT 0,
      rating DOUBLE PRECISION NOT NULL DEFAULT 0,
      review_count INTEGER NOT NULL DEFAULT 0,
      is_verified SMALLINT NOT NULL DEFAULT 0,
      role TEXT NOT NULL DEFAULT 'user',
      is_admin SMALLINT NOT NULL DEFAULT 0,
      wallet_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
      wallet_pending NUMERIC(12,2) NOT NULL DEFAULT 0,
      total_earned NUMERIC(12,2) NOT NULL DEFAULT 0,
      total_spent NUMERIC(12,2) NOT NULL DEFAULT 0,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      publisher TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      price NUMERIC(12,2) NOT NULL DEFAULT 0,
      original_price NUMERIC(12,2) NOT NULL DEFAULT 0,
      condition TEXT NOT NULL DEFAULT 'Good',
      category TEXT NOT NULL DEFAULT 'Fiction',
      categories TEXT NOT NULL DEFAULT 'Fiction',
      is_softcopy SMALLINT NOT NULL DEFAULT 0,
      pdf_url TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'English',
      pages INTEGER NOT NULL DEFAULT 0,
      negotiable SMALLINT NOT NULL DEFAULT 0,
      image_url TEXT NOT NULL DEFAULT '',
      image_compressed SMALLINT NOT NULL DEFAULT 0,
      pickup_location TEXT NOT NULL DEFAULT '',
      ml_detected_title TEXT NOT NULL DEFAULT '',
      ml_detected_publisher TEXT NOT NULL DEFAULT '',
      ml_confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
      latitude DOUBLE PRECISION,
      longitude DOUBLE PRECISION,
      location_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      views INTEGER NOT NULL DEFAULT 0,
      favorites_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS favorites (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      book_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(user_id, book_id)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cart (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      book_id TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(user_id, book_id)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY,
      participant1_id TEXT NOT NULL,
      participant2_id TEXT NOT NULL,
      book_id TEXT NOT NULL,
      last_message TEXT NOT NULL DEFAULT '',
      last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      content TEXT NOT NULL DEFAULT '',
      message_type TEXT NOT NULL DEFAULT 'text',
      is_read SMALLINT NOT NULL DEFAULT 0,
      original_size INTEGER,
      compressed_size INTEGER,
      reply_to_message_id TEXT,
      reply_preview TEXT NOT NULL DEFAULT '',
      reaction_json TEXT NOT NULL DEFAULT '{}',
      is_deleted SMALLINT NOT NULL DEFAULT 0,
      edited_at TIMESTAMPTZ,
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'general',
      reference_id TEXT NOT NULL DEFAULT '',
      is_read SMALLINT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_number TEXT NOT NULL UNIQUE,
      buyer_id TEXT NOT NULL,
      seller_id TEXT NOT NULL,
      total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      commission NUMERIC(12,2) NOT NULL DEFAULT 0,
      payment_method TEXT NOT NULL,
      payment_status TEXT NOT NULL DEFAULT 'pending',
      payment_reference TEXT NOT NULL DEFAULT '',
      payment_provider_data TEXT NOT NULL DEFAULT '{}',
      payment_verified_at TIMESTAMPTZ,
      payment_failed_reason TEXT NOT NULL DEFAULT '',
      delivery_status TEXT NOT NULL DEFAULT 'pending',
      delivery_address TEXT NOT NULL DEFAULT '',
      buyer_latitude DOUBLE PRECISION,
      buyer_longitude DOUBLE PRECISION,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      book_id TEXT NOT NULL,
      price NUMERIC(12,2) NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '',
      reference_id TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'completed',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS payment_events (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      event_type TEXT NOT NULL,
      status TEXT NOT NULL,
      payload TEXT NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      reviewer_id TEXT NOT NULL,
      reviewed_user_id TEXT,
      book_id TEXT,
      rating INTEGER NOT NULL DEFAULT 5,
      comment TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(reviewer_id, reviewed_user_id)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL,
      reported_user_id TEXT,
      report_type TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS badges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      badge_name TEXT NOT NULL,
      badge_icon TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(user_id, badge_name)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS social_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      provider_email TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(provider, provider_user_id)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS two_factor_codes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'login',
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS location_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      latitude DOUBLE PRECISION NOT NULL,
      longitude DOUBLE PRECISION NOT NULL,
      location_name TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'app',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ads (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'BANNER',
      placement TEXT NOT NULL DEFAULT 'home',
      image_url TEXT NOT NULL DEFAULT '',
      target_url TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      impressions INTEGER NOT NULL DEFAULT 0,
      clicks INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL DEFAULT 'percentage',
      discount_value NUMERIC(12,2) NOT NULL DEFAULT 0,
      max_uses INTEGER NOT NULL DEFAULT 0,
      uses_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      icon TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      listings_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS pdf_reviews (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL,
      uploader_id TEXT NOT NULL,
      ai_risk_score DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewer_id TEXT,
      notes TEXT NOT NULL DEFAULT '',
      review_deadline TIMESTAMPTZ,
      rejection_reason TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      subject TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'open',
      assigned_to TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_logs (
      id TEXT PRIMARY KEY,
      action_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      confidence DOUBLE PRECISION NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      event_category TEXT NOT NULL,
      action_details TEXT NOT NULL,
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS privacy_requests (
      id TEXT PRIMARY KEY,
      request_number TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      request_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      deadline_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS delivery_zones (
      id TEXT PRIMARY KEY,
      zone_name TEXT NOT NULL UNIQUE,
      coverage_areas TEXT NOT NULL,
      base_fee NUMERIC(12,2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS system_metrics (
      id TEXT PRIMARY KEY,
      metric_key TEXT NOT NULL UNIQUE,
      metric_value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS analytics_events (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      session_id TEXT NOT NULL,
      event_name TEXT NOT NULL,
      screen_name TEXT NOT NULL DEFAULT '',
      button_name TEXT NOT NULL DEFAULT '',
      funnel_name TEXT NOT NULL DEFAULT '',
      funnel_step TEXT NOT NULL DEFAULT '',
      properties_json TEXT NOT NULL DEFAULT '{}',
      platform TEXT NOT NULL DEFAULT '',
      app_version TEXT NOT NULL DEFAULT '',
      device_os TEXT NOT NULL DEFAULT '',
      network_state TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_errors (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      session_id TEXT NOT NULL,
      error_name TEXT NOT NULL,
      error_message TEXT NOT NULL,
      error_stack TEXT NOT NULL DEFAULT '',
      screen_name TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'js',
      severity TEXT NOT NULL DEFAULT 'error',
      context_json TEXT NOT NULL DEFAULT '{}',
      platform TEXT NOT NULL DEFAULT '',
      app_version TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_performance_metrics (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      session_id TEXT NOT NULL,
      metric_name TEXT NOT NULL,
      duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
      screen_name TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'app',
      context_json TEXT NOT NULL DEFAULT '{}',
      platform TEXT NOT NULL DEFAULT '',
      app_version TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS analytics_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      session_id TEXT NOT NULL,
      log_type TEXT NOT NULL,
      event_name TEXT NOT NULL DEFAULT '',
      screen_name TEXT NOT NULL DEFAULT '',
      button_name TEXT NOT NULL DEFAULT '',
      funnel_name TEXT NOT NULL DEFAULT '',
      funnel_step TEXT NOT NULL DEFAULT '',
      error_name TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      error_stack TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      severity TEXT NOT NULL DEFAULT '',
      metric_name TEXT NOT NULL DEFAULT '',
      duration_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
      category TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      platform TEXT NOT NULL DEFAULT '',
      app_version TEXT NOT NULL DEFAULT '',
      device_os TEXT NOT NULL DEFAULT '',
      network_state TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      location TEXT NOT NULL DEFAULT '',
      preferred_categories TEXT NOT NULL DEFAULT '[]',
      preferred_price_min INTEGER NOT NULL DEFAULT 0,
      preferred_price_max INTEGER NOT NULL DEFAULT 10000,
      preferred_conditions TEXT NOT NULL DEFAULT '[]',
      recommendation_enabled SMALLINT NOT NULL DEFAULT 1,
      analytics_enabled SMALLINT NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS user_behavior_metrics (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      metric_type TEXT NOT NULL,
      metric_value DOUBLE PRECISION NOT NULL,
      time_window TEXT NOT NULL,
      calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS recommendation_interactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      recommendation_type TEXT NOT NULL,
      interaction_type TEXT NOT NULL,
      similarity_score DOUBLE PRECISION NOT NULL DEFAULT 0,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function ensureLegacyColumns() {
  const statements = [
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS address TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_updated_at TIMESTAMPTZ",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS instagram_url TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT DEFAULT 'email'",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified SMALLINT DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS two_factor_enabled SMALLINT DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS notifications_enabled SMALLINT DEFAULT 1",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS push_token TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS push_token_updated_at TIMESTAMPTZ",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'en'",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS theme TEXT DEFAULT 'system'",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS location_name TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_level INTEGER DEFAULT 1",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS total_sold INTEGER DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS total_bought INTEGER DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS rating DOUBLE PRECISION DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS review_count INTEGER DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified SMALLINT DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT DEFAULT 'user'",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin SMALLINT DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_balance NUMERIC(12,2) DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_pending NUMERIC(12,2) DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS total_earned NUMERIC(12,2) DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS total_spent NUMERIC(12,2) DEFAULT 0",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ DEFAULT NOW()",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()",
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()",

    "ALTER TABLE books ADD COLUMN IF NOT EXISTS author TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS publisher TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS description TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS price NUMERIC(12,2) DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS original_price NUMERIC(12,2) DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS condition TEXT DEFAULT 'Good'",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'Fiction'",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS categories TEXT DEFAULT 'Fiction'",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS is_softcopy SMALLINT DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS pdf_url TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS language TEXT DEFAULT 'English'",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS pages INTEGER DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS negotiable SMALLINT DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS image_url TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS image_compressed SMALLINT DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS pickup_location TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS ml_detected_title TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS ml_detected_publisher TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS ml_confidence DOUBLE PRECISION DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS location_name TEXT DEFAULT ''",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active'",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS views INTEGER DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS favorites_count INTEGER DEFAULT 0",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()",
    "ALTER TABLE books ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()",

    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS message_type TEXT DEFAULT 'text'",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_read SMALLINT DEFAULT 0",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS original_size INTEGER",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS compressed_size INTEGER",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_to_message_id TEXT",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS reply_preview TEXT DEFAULT ''",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS reaction_json TEXT DEFAULT '{}'",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_deleted SMALLINT DEFAULT 0",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ",
    "ALTER TABLE messages ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()",

    "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS icon TEXT DEFAULT ''",
    "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'general'",
    "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS reference_id TEXT DEFAULT ''",
    "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_read SMALLINT DEFAULT 0",

    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS commission NUMERIC(12,2) DEFAULT 0",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_reference TEXT DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_provider_data TEXT DEFAULT '{}'",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_verified_at TIMESTAMPTZ",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_failed_reason TEXT DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_status TEXT DEFAULT 'pending'",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_address TEXT DEFAULT ''",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_latitude DOUBLE PRECISION",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_longitude DOUBLE PRECISION",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW()",
    "ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()",

    "ALTER TABLE pdf_reviews ADD COLUMN IF NOT EXISTS review_deadline TIMESTAMPTZ",
    "ALTER TABLE pdf_reviews ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT ''",
  ];

  for (const statement of statements) {
    await pool.query(statement);
  }
}

async function transaction<T>(fn: () => Promise<T> | T) {
  const client = await pool.connect();
  const txDb = new PgDatabase(client);
  try {
    await client.query("BEGIN");
    const result = await txStorage.run(txDb, async () => fn());
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export interface DBLike {
  prepare: (sqlText: string) => PgStatement;
  exec: (sqlText: string) => Promise<QueryResult>;
  transaction: <T>(fn: (...args: any[]) => Promise<T> | T) => (...args: any[]) => Promise<T>;
}

const db: DBLike = {
  prepare(sqlText: string) {
    const txDb = txStorage.getStore();
    if (txDb) return txDb.prepare(sqlText);
    const isRead = /^\s*(SELECT|EXPLAIN)\b/i.test(sqlText);
    const executor = isRead ? readPool : pool;
    return new PgDatabase(executor).prepare(sqlText);
  },
  exec(sqlText: string) {
    const txDb = txStorage.getStore();
    if (txDb) return txDb.exec(sqlText);
    return new PgDatabase(pool).exec(sqlText);
  },
  transaction<T>(fn: (...args: any[]) => Promise<T> | T) {
    return async (...args: any[]) => transaction(() => fn(...args));
  },
};

export async function initDatabase() {
  await pool.query("SELECT 1");
  await ensureCoreSchema();
  await ensureLegacyColumns();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pending_signups (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      reserved_user_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS idx_pending_signups_email ON pending_signups(email)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_pending_signups_token_hash ON pending_signups(token_hash)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_books_status_created_at ON books(status, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_books_seller_status ON books(seller_id, status)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_books_price ON books(price)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_books_geo ON books(latitude, longitude)");
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_books_search_fts
    ON books
    USING GIN (
      to_tsvector(
        'simple',
        coalesce(title, '') || ' ' ||
        coalesce(author, '') || ' ' ||
        coalesce(publisher, '') || ' ' ||
        coalesce(category, '') || ' ' ||
        coalesce(categories, '') || ' ' ||
        coalesce(description, '')
      )
    )
  `);
  await pool.query("CREATE INDEX IF NOT EXISTS idx_favorites_user_book ON favorites(user_id, book_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_cart_user_book ON cart(user_id, book_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_messages_chat_created_at ON messages(chat_id, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_messages_chat_sender_read ON messages(chat_id, sender_id, is_read)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_chats_participant1_last_message ON chats(participant1_id, last_message_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_chats_participant2_last_message ON chats(participant2_id, last_message_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created ON notifications(user_id, is_read, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_orders_buyer_created_at ON orders(buyer_id, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_orders_seller_created_at ON orders(seller_id, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_orders_payment_status_created_at ON orders(payment_status, created_at DESC)");
  // Additional indexes for commonly queried columns
  await pool.query("CREATE INDEX IF NOT EXISTS idx_messages_sender_id ON messages(sender_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_order_items_book_id ON order_items(book_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_transactions_user_type ON transactions(user_id, type, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_reviews_reviewed_user ON reviews(reviewed_user_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_social_accounts_user ON social_accounts(user_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash ON refresh_tokens(token_hash)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at ON analytics_events(created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created_at ON analytics_events(event_name, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_events_screen_created_at ON analytics_events(screen_name, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_events_funnel ON analytics_events(funnel_name, funnel_step, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_events_user_created_at ON analytics_events(user_id, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_app_errors_created_at ON app_errors(created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_app_errors_source_created_at ON app_errors(source, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_app_performance_created_at ON app_performance_metrics(created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_app_performance_metric_created_at ON app_performance_metrics(metric_name, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_logs_created_at ON analytics_logs(created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_logs_type_created_at ON analytics_logs(log_type, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_logs_event_created_at ON analytics_logs(event_name, created_at DESC)");

  // Recommendation system indexes
  await pool.query("CREATE INDEX IF NOT EXISTS idx_user_preferences_user_id ON user_preferences(user_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_user_behavior_metrics_user_type ON user_behavior_metrics(user_id, metric_type)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_recommendation_interactions_user_book ON recommendation_interactions(user_id, book_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_recommendation_interactions_type_created ON recommendation_interactions(recommendation_type, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_recommendation_interactions_user_created ON recommendation_interactions(user_id, created_at DESC)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_analytics_logs_user_created_at ON analytics_logs(user_id, created_at DESC)");
  // Add updated_at to messages if missing
  await pool.query("ALTER TABLE messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ");
  await migrateLegacyTextTimestampColumns();
  await seedDefaultAccounts();
}

async function migrateLegacyTextTimestampColumns() {
  await pool.query(`
    CREATE OR REPLACE FUNCTION mk_safe_timestamptz(value TEXT)
    RETURNS TIMESTAMPTZ
    LANGUAGE plpgsql
    AS $$
    BEGIN
      IF value IS NULL OR BTRIM(value) = '' THEN
        RETURN NULL;
      END IF;
      RETURN value::timestamptz;
    EXCEPTION WHEN others THEN
      RETURN NULL;
    END;
    $$;
  `);

  const { rows } = await pool.query<{
    table_name: string;
    column_name: string;
    is_nullable: "YES" | "NO";
  }>(`
    SELECT table_name, column_name, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND data_type = 'text'
      AND column_name LIKE '%\\_at' ESCAPE '\\'
    ORDER BY table_name, column_name
  `);

  for (const row of rows) {
    const tableName = quoteIdent(row.table_name);
    const columnName = quoteIdent(row.column_name);
    const isNullable = row.is_nullable === "YES";

    // Drop text defaults before type conversion to avoid implicit cast failures.
    await pool.query(`ALTER TABLE ${tableName} ALTER COLUMN ${columnName} DROP DEFAULT`);

    const fallbackExpr =
      row.column_name === "expires_at"
        ? "NOW() - INTERVAL '100 years'"
        : "NOW()";

    const usingExpr = isNullable
      ? `mk_safe_timestamptz(${columnName})`
      : `COALESCE(mk_safe_timestamptz(${columnName}), ${fallbackExpr})`;

    await pool.query(`
      ALTER TABLE ${tableName}
      ALTER COLUMN ${columnName}
      TYPE TIMESTAMPTZ
      USING ${usingExpr}
    `);

    if (row.column_name === "created_at" || row.column_name === "updated_at") {
      await pool.query(`ALTER TABLE ${tableName} ALTER COLUMN ${columnName} SET DEFAULT NOW()`);
    }
  }

  await pool.query("DROP FUNCTION IF EXISTS mk_safe_timestamptz(TEXT)");
}

export async function createDatabaseBackup(options?: { directory?: string; prefix?: string }) {
  return {
    mode: "managed-postgres",
    provider: process.env.RENDER ? "render-postgres" : "external-postgres",
    backupPath: null,
    sizeBytes: 0,
    directory: options?.directory || process.env.DB_BACKUP_DIR || "managed",
    prefix: options?.prefix || "managed",
    createdAt: new Date().toISOString(),
    note: "File-based snapshots are disabled for PostgreSQL runtime. Use provider-managed backups.",
  };
}

export async function pruneOldBackups(_options?: { directory?: string; retentionDays?: number }) {
  return {
    mode: "managed-postgres",
    deleted: 0,
    note: "No local backup files to prune in PostgreSQL runtime.",
  };
}

async function seedDefaultAccounts() {
  // Opt-in seeding: privileged accounts are never created implicitly.
  // Set SEED_DEFAULT_ACCOUNTS=true and (recommended) DEFAULT_SEED_PASSWORD.
  if (process.env.SEED_DEFAULT_ACCOUNTS !== "true") return;

  const bcryptjs = await import("bcryptjs");
  const explicitPwd = process.env.DEFAULT_SEED_PASSWORD?.trim() || "";
  // When no explicit password is supplied, generate a strong one so deploys
  // never carry a guessable default like "test1234".
  const seedPwd = explicitPwd || crypto.randomBytes(12).toString("base64url");
  const passwordHash = bcryptjs.hashSync(seedPwd, 12);

  const accounts = [
    {
      email: "owner@merokitab.com",
      name: "Owner",
      role: "owner",
      userId: "MK-OWNER-001",
    },
    {
      email: "admin@merokitab.com",
      name: "Admin",
      role: "admin",
      userId: "MK-ADMIN-001",
    },
  ];

  for (const account of accounts) {
    const existing = await pool.query("SELECT id FROM users WHERE email = $1", [account.email]);
    if (existing.rows.length > 0) {
      // Ensure existing accounts have correct role and is_admin
      await pool.query(
        "UPDATE users SET role = $1, is_admin = 1, email_verified = 1 WHERE email = $2",
        [account.role, account.email]
      );
      continue;
    }
    const id = crypto.randomUUID();
    await pool.query(
      `INSERT INTO users (id, user_id, email, password, name, role, is_admin, email_verified, email_verified_at, is_verified)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 1, NOW(), 1)`,
      [id, account.userId, account.email, passwordHash, account.name, account.role]
    );
    // Mask the address; never log the password alongside it.
    const maskedEmail = account.email.replace(/^(.).*(@.*)$/, "$1***$2");
    console.log(`Seeded default account ${maskedEmail} (role: ${account.role})${explicitPwd ? "" : " using a generated password"}`);
  }
}

export { seedDefaultAccounts };
export default db;
export { db, pool };
