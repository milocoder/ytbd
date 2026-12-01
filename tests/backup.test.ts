import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { openDatabase, SCHEMA_VERSION } from '../src/db.js';
import { BudgetService } from '../src/budgetService.js';
import {
  computeNextBackupRun,
  createDatabaseBackup,
  DEFAULT_RETENTION_DAYS,
  listBackupFiles,
} from '../src/backup.js';

test('nightly backup creates valid SQLite snapshot and enforces 8-week (56-day) rolling retention', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytbd-backup-test-'));
  const dbPath = path.join(tmpDir, 'budget.db');
  const backupDir = path.join(tmpDir, 'backups');

  const db = openDatabase(dbPath);
  const service = new BudgetService(db);

  try {
    const p = service.createPeriod({
      name: 'December 2026',
      period_key: '2026-12',
      start_date: '2026-11-25',
      end_date: '2026-12-24',
      allocated_income: 250000,
    });
    service.createEnvelope(p.id, {
      name: 'Groceries',
      group_name: 'Daily Expenses',
      assigned_amount: 40000,
    });

    // Simulate 60 consecutive nightly backups -> must keep exactly 56 (8 weeks), pruning the 4 oldest
    const start = new Date(2026, 9, 1, 3, 0, 0); // 2026-10-01 local
    let lastResult = null;
    for (let i = 0; i < 60; i += 1) {
      const day = new Date(start.getTime());
      day.setDate(start.getDate() + i);
      lastResult = await createDatabaseBackup(db, {
        backupDir,
        retentionDays: DEFAULT_RETENTION_DAYS,
        date: day,
      });
    }

    assert.ok(lastResult);
    assert.equal(lastResult.totalBackups, 56);

    const files = listBackupFiles(backupDir);
    assert.equal(files.length, 56);
    assert.equal(files[0], 'budget-2026-10-05.db'); // Oct 1..4 pruned
    assert.equal(files[files.length - 1], 'budget-2026-11-29.db');

    // Verify no leftover temp files
    const rawEntries = fs.readdirSync(backupDir);
    assert.equal(rawEntries.length, 56);

    // Open the latest backup standalone and verify data + schema_version
    const restored = openDatabase(path.join(backupDir, files[files.length - 1]));
    try {
      const userVersion = restored.pragma('user_version', { simple: true });
      assert.equal(userVersion, SCHEMA_VERSION);
      const periods = new BudgetService(restored).listPeriods().periods;
      assert.equal(periods.length, 1);
      assert.equal(periods[0].name, 'December 2026');
    } finally {
      restored.close();
    }
  } finally {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('older pre-migration backup DBs remain safely importable via openDatabase()', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytbd-legacy-backup-'));
  const legacyPath = path.join(tmpDir, 'legacy-v0.db');

  // Create a minimal original-version DB before period_key, category_key, is_income, account_id existed
  const raw = new Database(legacyPath);
  raw.exec(`
    CREATE TABLE periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      allocated_income INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE envelopes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      assigned_amount INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE transactions (
      id TEXT PRIMARY KEY,
      imported_id TEXT UNIQUE,
      period_id INTEGER,
      envelope_id INTEGER,
      date TEXT NOT NULL,
      payee TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL
    );
    INSERT INTO periods (id, name, start_date, end_date, allocated_income)
      VALUES (1, 'Legacy Period', '2026-11-25', '2026-12-24', 200000);
    INSERT INTO envelopes (id, period_id, name, assigned_amount)
      VALUES (1, 1, 'Groceries', 40000);
    INSERT INTO transactions (id, imported_id, period_id, envelope_id, date, payee, notes, amount)
      VALUES ('tx-old', 'imp-old', 1, 1, '2026-11-26', 'Aldi', '', -2500);
  `);
  raw.close();

  const migrated = openDatabase(legacyPath);
  try {
    const dash = new BudgetService(migrated).getPeriodDashboard(1);
    assert.equal(dash.period.name, 'Legacy Period');
    assert.equal(dash.envelopes.length, 1);
    assert.equal(dash.envelopes[0].category_key, 'groceries');
    assert.equal(dash.envelopes[0].spent_amount, 2500);
    assert.equal(dash.envelopes[0].remaining_amount, 37500);
    assert.equal(migrated.pragma('user_version', { simple: true }), SCHEMA_VERSION);
  } finally {
    migrated.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v1 backup DB migrates cleanly to latest schema and supports manual accounts & transfers', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytbd-v1-backup-'));
  const v1Path = path.join(tmpDir, 'legacy-v1.db');

  const raw = new Database(v1Path);
  raw.exec(`
    CREATE TABLE periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      period_key TEXT,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      allocated_income INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE envelopes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      category_key TEXT NOT NULL DEFAULT '',
      group_name TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_income INTEGER NOT NULL DEFAULT 0,
      assigned_amount INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE transactions (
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
      actual_category TEXT
    );
    CREATE TABLE accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      offbudget INTEGER NOT NULL DEFAULT 0,
      closed INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT);
    INSERT INTO app_meta (key, value) VALUES ('schema_version', '1');
    INSERT INTO accounts (id, name, offbudget, closed, sort_order) VALUES ('acc-1', 'ASN Current Account', 0, 0, 0);
    INSERT INTO periods (id, name, period_key, start_date, end_date, allocated_income)
      VALUES (1, 'December 2026', '2026-12', '2026-11-25', '2026-12-24', 0);
    INSERT INTO transactions (id, imported_id, period_id, envelope_id, account_id, account_name, date, payee, notes, amount, actual_category)
      VALUES ('tx-v1', 'imp-v1', 1, NULL, 'acc-1', 'ASN Current Account', '2026-12-01', 'Revolut Bank UAB', '', -3000, NULL);
  `);
  raw.pragma('user_version = 1');
  raw.close();

  const migrated = openDatabase(v1Path);
  try {
    assert.equal(migrated.pragma('user_version', { simple: true }), SCHEMA_VERSION);
    const service = new BudgetService(migrated);
    const { account: revolut } = service.createAccount({ name: 'Revolut', starting_balance: 0 });
    service.updateTransaction('tx-v1', { transfer_account_id: revolut.id });
    const dash = service.getPeriodDashboard(1);
    assert.equal(dash.summary.uncategorized_count, 0);
    assert.equal(dash.accounts.find((a) => a.id === revolut.id)?.balance, 3000);
    assert.equal(dash.accounts.find((a) => a.id === 'acc-1')?.balance, -3000);
  } finally {
    migrated.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('computeNextBackupRun schedules same day before target time and next day after', () => {
  const before = computeNextBackupRun('03:00', new Date(2026, 10, 29, 2, 15, 0));
  assert.equal(before.getDate(), 29);
  assert.equal(before.getHours(), 3);
  assert.equal(before.getMinutes(), 0);

  const after = computeNextBackupRun('03:00', new Date(2026, 10, 29, 14, 0, 0));
  assert.equal(after.getDate(), 30);
  assert.equal(after.getHours(), 3);
  assert.equal(after.getMinutes(), 0);
});
