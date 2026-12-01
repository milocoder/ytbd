import Database from 'better-sqlite3';

// Increment whenever adding schema migrations; keep openDatabase() backward-compatible with all prior versions.
export const SCHEMA_VERSION = 3;

export interface Period {
  id: number;
  name: string;
  period_key: string | null; // YYYY-MM for paycheck-month agenda periods
  start_date: string;
  end_date: string;
  allocated_income: number; // integer cents
}

export interface Envelope {
  id: number;
  period_id: number;
  name: string;
  category_key: string;
  group_name: string;
  sort_order: number;
  is_income: number; // 0 = expense envelope, 1 = income category
  assigned_amount: number; // integer cents
}

export interface Transaction {
  id: string; // Actual Budget transaction ID or manual-tx-<uuid>
  imported_id: string | null;
  period_id: number | null;
  envelope_id: number | null;
  account_id: string | null;
  account_name: string | null;
  date: string; // ISO YYYY-MM-DD
  payee: string;
  notes: string;
  amount: number; // integer cents
  actual_category: string | null;
  is_manual: number; // 0 = synced from Actual, 1 = created manually in YTBD
  transfer_id: string | null; // counterpart transaction id when this is an account transfer
  transfer_account_id: string | null; // counterpart account id when this is an account transfer
}

export interface AccountRecord {
  id: string;
  name: string;
  offbudget: number;
  closed: number;
  sort_order: number;
  is_manual: number;
}

export interface CachedActualCategory {
  id: string;
  name: string;
  group_name: string;
  is_income: number;
  default_assigned: number;
  sort_order: number;
}

export function openDatabase(dbPath: string): Database.Database {
  const db = new Database(dbPath);

  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      period_key TEXT,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      allocated_income INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS envelopes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category_key TEXT NOT NULL DEFAULT '',
      group_name TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_income INTEGER NOT NULL DEFAULT 0,
      assigned_amount INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (period_id) REFERENCES periods(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      imported_id TEXT UNIQUE,
      period_id INTEGER,
      envelope_id INTEGER,
      account_id TEXT,
      account_name TEXT,
      date TEXT NOT NULL,
      payee TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL,
      actual_category TEXT,
      is_manual INTEGER NOT NULL DEFAULT 0,
      transfer_id TEXT,
      transfer_account_id TEXT,
      FOREIGN KEY (period_id) REFERENCES periods(id) ON DELETE SET NULL,
      FOREIGN KEY (envelope_id) REFERENCES envelopes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      offbudget INTEGER NOT NULL DEFAULT 0,
      closed INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_manual INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS actual_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      group_name TEXT NOT NULL DEFAULT '',
      is_income INTEGER NOT NULL DEFAULT 0,
      default_assigned INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_envelopes_period_id ON envelopes(period_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_period_id ON transactions(period_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_envelope_id ON transactions(envelope_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `);

  // Safe migrations for existing databases
  const periodColumns = db.pragma('table_info(periods)') as Array<{ name: string }>;
  if (!periodColumns.some((c) => c.name === 'period_key')) {
    db.exec('ALTER TABLE periods ADD COLUMN period_key TEXT');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_periods_period_key ON periods(period_key)');

  const txColumns = db.pragma('table_info(transactions)') as Array<{ name: string }>;
  if (!txColumns.some((c) => c.name === 'actual_category')) {
    db.exec('ALTER TABLE transactions ADD COLUMN actual_category TEXT');
  }
  if (!txColumns.some((c) => c.name === 'account_id')) {
    db.exec('ALTER TABLE transactions ADD COLUMN account_id TEXT');
  }
  if (!txColumns.some((c) => c.name === 'account_name')) {
    db.exec('ALTER TABLE transactions ADD COLUMN account_name TEXT');
  }
  if (!txColumns.some((c) => c.name === 'is_manual')) {
    db.exec('ALTER TABLE transactions ADD COLUMN is_manual INTEGER NOT NULL DEFAULT 0');
  }
  if (!txColumns.some((c) => c.name === 'transfer_id')) {
    db.exec('ALTER TABLE transactions ADD COLUMN transfer_id TEXT');
  }
  if (!txColumns.some((c) => c.name === 'transfer_account_id')) {
    db.exec('ALTER TABLE transactions ADD COLUMN transfer_account_id TEXT');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_transactions_transfer_id ON transactions(transfer_id)');

  const acctColumns = db.pragma('table_info(accounts)') as Array<{ name: string }>;
  if (!acctColumns.some((c) => c.name === 'is_manual')) {
    db.exec('ALTER TABLE accounts ADD COLUMN is_manual INTEGER NOT NULL DEFAULT 0');
  }

  const envColumns = db.pragma('table_info(envelopes)') as Array<{ name: string }>;
  if (!envColumns.some((c) => c.name === 'group_name')) {
    db.exec("ALTER TABLE envelopes ADD COLUMN group_name TEXT NOT NULL DEFAULT ''");
  }
  if (!envColumns.some((c) => c.name === 'sort_order')) {
    db.exec('ALTER TABLE envelopes ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
  }
  if (!envColumns.some((c) => c.name === 'is_income')) {
    db.exec('ALTER TABLE envelopes ADD COLUMN is_income INTEGER NOT NULL DEFAULT 0');
  }
  if (!envColumns.some((c) => c.name === 'category_key')) {
    db.exec("ALTER TABLE envelopes ADD COLUMN category_key TEXT NOT NULL DEFAULT ''");
  }
  db.exec("UPDATE envelopes SET category_key = LOWER(TRIM(name)) WHERE category_key = ''");

  const actualCatColumns = db.pragma('table_info(actual_categories)') as Array<{ name: string }>;
  if (!actualCatColumns.some((c) => c.name === 'is_income')) {
    db.exec('ALTER TABLE actual_categories ADD COLUMN is_income INTEGER NOT NULL DEFAULT 0');
  }

  // Backfill group_name and sort_order from cached actual_categories for existing envelopes
  db.exec(`
    UPDATE envelopes
    SET
      group_name = (
        SELECT ac.group_name
        FROM actual_categories ac
        WHERE LOWER(TRIM(ac.name)) = LOWER(TRIM(envelopes.name))
        LIMIT 1
      ),
      sort_order = COALESCE((
        SELECT ac.sort_order
        FROM actual_categories ac
        WHERE LOWER(TRIM(ac.name)) = LOWER(TRIM(envelopes.name))
        LIMIT 1
      ), sort_order)
    WHERE group_name = ''
      AND EXISTS (
        SELECT 1
        FROM actual_categories ac
        WHERE LOWER(TRIM(ac.name)) = LOWER(TRIM(envelopes.name))
          AND ac.group_name <> ''
      );
  `);

  // Stamp schema version so backup files are always self-describing for future imports
  db.pragma(`user_version = ${SCHEMA_VERSION}`);
  db.prepare(
    "INSERT INTO app_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(String(SCHEMA_VERSION));

  return db;
}
