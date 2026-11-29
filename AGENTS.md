# YTBD Agent Instructions

## Production Deployment & Update Workflow

This app runs in production via `systemd` (`ytbd.service`), executing `node dist/server.js` bound to `127.0.0.1` behind an Nginx reverse proxy.

Whenever you make changes to this repository:
1. **Automatically verify and build** (do not wait for the user to ask):
   - Run `npm run typecheck`
   - Run `npm test`
   - Run `npm run build` (required for any `src/` changes because `ytbd.service` runs `dist/server.js`)
2. **Tell the user how to apply the update live:**
   - If any backend file in `src/` (or `.env`) changed, always remind the user to run:
     ```bash
     sudo systemctl restart ytbd
     ```
   - If only frontend files in `public/` changed, a browser refresh is enough (no restart needed).
3. **Keep terminal commands short** (under ~65 chars per line) when giving commands for the user to run, so they don't wrap and break on copy-paste.

## Security & Data Safety

- **Localhost-only binding:** Keep `HOST` defaulting to `127.0.0.1` in `src/config.ts` and `src/server.ts`. Never bind to `0.0.0.0` by default.
- **Never commit personal data or secrets:** `.env`, `*.db*`, `backups/`, and `actual-cache/` must remain gitignored and never staged or committed.
- **Backward-compatible backups:** Whenever changing the SQLite schema or data model, bump `SCHEMA_VERSION` in `src/db.ts`, add additive idempotent migrations in `openDatabase()`, and keep legacy backup restore tests passing in `tests/backup.test.ts`.
