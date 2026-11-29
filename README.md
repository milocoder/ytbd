# YTBD — Paycheck-to-Paycheck Envelope Budgeting

Lightweight, self-hosted paycheck-to-paycheck envelope budgeting web app that uses a local **Actual Budget** server strictly as a bank-sync backend.

## Features

- **Custom Paycheck Periods (25th → 24th default):** Navigate infinitely backward and forward through paycheck months, with an interactive Agenda calendar widget and linked month-border date editing (changing one period's end date automatically adjusts the next period's start date).
- **Actual Budget-Style Envelope Math:** Zero-based budgeting with positive category balance rollover, `From last month`, `Overspent last month`, real `Income` categories, and integer-cent precision throughout.
- **Bank Sync via `@actual-app/api`:** One-click **Sync Bank** imports and deduplicates transactions (by Actual `id` and `imported_id`) across one or all on-budget accounts.
- **Single-Port Self-Hosted Architecture:** Node.js + TypeScript + Express + SQLite (`better-sqlite3`), serving a dark-mode-default web UI on a single port.

---

## Quick Start

Requires **Node.js >= 22**.

```bash
npm install
cp .env.example .env
# Fill in your Actual Budget connection settings in .env

# Verify Actual Budget connection
npm run test:sync

# Development (auto-reload)
npm run dev

# Production
npm run build
npm start
```

### Environment Variables (`.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | Port for the YTBD web app (must differ from Actual Budget's port) |
| `CURRENCY` | `EUR` | ISO 4217 display currency code |
| `DB_PATH` | `./budget.db` | Path to the SQLite database file |
| `BACKUP_DIR` | `./backups` | Directory where nightly SQLite backups are stored |
| `BACKUP_TIME` | `03:00` | Daily local time (`HH:MM`, 24-hour) for automatic nightly backups |
| `BACKUP_RETENTION_DAYS` | `56` | Number of daily backup snapshots to keep (`56` = 8 weeks) |
| `ACTUAL_CACHE_DIR` | `./actual-cache` | Local sync cache used by `@actual-app/api` |
| `ACTUAL_SERVER_URL` | — | URL of your local Actual Budget server (e.g. `http://localhost:5006`) |
| `ACTUAL_PASSWORD` | — | Actual Budget server login password |
| `ACTUAL_SYNC_ID` | — | Actual Budget Sync ID (*Settings → Show advanced settings → Sync ID*) |
| `ACTUAL_ACCOUNT_ID` | `all` | `all` (all open on-budget accounts), a single UUID, or comma-separated UUIDs |
| `ACTUAL_ENCRYPTION_PASSWORD` | *(optional)* | End-to-end encryption password if enabled in Actual |

---

## Automated Nightly Backups

YTBD includes a built-in nightly backup system (`src/backup.ts`) that runs automatically whenever the server is running:

- **Schedule:** Runs every night at `BACKUP_TIME` (default **`03:00`** local time). On server startup, if no backups exist yet (or today's backup was missed after `BACKUP_TIME`), a catch-up backup is created immediately.
- **Safe Online Snapshots:** Uses SQLite's native online backup API (`better-sqlite3` `db.backup()`) written atomically via a temporary file and renamed to `backups/budget-YYYY-MM-DD.db`. Each backup is a self-contained, single-file SQLite database safe to take while the app is live in WAL mode.
- **8-Week Rolling Retention:** Keeps the latest **56 daily backups** (8 weeks, configurable via `BACKUP_RETENTION_DAYS`). Once more than 56 snapshots exist, the oldest snapshot is automatically removed/rotated out.
- **Excluded from Git:** `backups/` is listed in `.gitignore` so personal financial data is never committed.
- **Manual Backup CLI:** You can also trigger a backup manually (or via system `cron` / `systemd` timer) at any time:
  ```bash
  npm run backup
  ```
- **Manual Restore (UI Import Planned Later):** There is intentionally no UI import button yet. To restore a snapshot manually:
  1. Stop the YTBD server.
  2. Replace `budget.db` (and remove any stale `budget.db-wal` / `budget.db-shm` files) with the chosen `backups/budget-YYYY-MM-DD.db` file.
  3. Start YTBD again—`openDatabase()` will automatically apply any needed schema migrations.

---

## Backward-Compatible Backup Policy (Important for All Future Changes)

> **Rule for all future development:** Whenever code or database schema changes are made to YTBD, **backups created by any previous software version MUST always remain importable and restorable without data loss.**

Follow these requirements on every schema or data-model change:

1. **Always bump `SCHEMA_VERSION` in `src/db.ts`** (which is stamped into both `PRAGMA user_version` and `app_meta.schema_version` on every database and backup snapshot).
2. **Write additive, idempotent migrations inside `openDatabase()`** (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN ... DEFAULT ...`, and safe data backfills) so opening any older backup file—from v1 onward—upgrades it cleanly in place.
3. **Never make destructive, unmigrated schema changes** (never drop or rename columns/tables without migrating existing data from older versions first).
4. **Preserve and expand backward-compatibility tests** in `tests/backup.test.ts` verifying that legacy backup fixtures from earlier versions open, migrate, and calculate balances accurately.
5. **When UI backup import is added in the future**, import the selected backup through the same `openDatabase()` migration pipeline (validating schema integrity and creating a safety snapshot of the current database before swapping).

---

## Scripts

```bash
npm run dev        # Start dev server with auto-reload
npm run build      # Compile TypeScript to dist/
npm start          # Run compiled production server
npm run backup     # Create an immediate backup snapshot and enforce 8-week retention
npm run test       # Run API, rollover, and backup test suite
npm run test:sync  # Standalone test of @actual-app/api bank sync connection
npm run typecheck  # TypeScript type check
```
