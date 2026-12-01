import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import {
  syncAndFetchAccountTransactions,
  type SyncAccountOptions,
  type SyncAccountResult,
} from './actual.js';
import { AuthManager } from './auth.js';
import { startNightlyBackupScheduler } from './backup.js';
import { BudgetService, NotFoundError, ValidationError } from './budgetService.js';
import { assertActualConfig, getConfig, type AppConfig } from './config.js';
import { openDatabase } from './db.js';

export type SyncRunner = (
  config: AppConfig,
  options: SyncAccountOptions,
) => Promise<SyncAccountResult>;

export interface CreateAppOptions {
  config: AppConfig;
  db: Database.Database;
  syncRunner?: SyncRunner;
}

function parseIntId(raw: string | string[] | undefined, name: string): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !/^\d+$/.test(value)) {
    throw new ValidationError(`Invalid ${name}.`);
  }
  const num = Number(value);
  if (!Number.isSafeInteger(num)) {
    throw new ValidationError(`Invalid ${name}.`);
  }
  return num;
}

export function createApp({
  config,
  db,
  syncRunner = syncAndFetchAccountTransactions,
}: CreateAppOptions): express.Express {
  const app = express();
  app.set('trust proxy', 'loopback');
  const service = new BudgetService(db);
  const auth = new AuthManager(db, config);

  app.use(express.json());

  app.get('/api/auth/status', auth.handleStatus);
  app.post('/api/auth/login', auth.handleLogin);
  app.post('/api/auth/logout', auth.handleLogout);

  app.use('/api', auth.requireAuth);

  app.get('/api/config', (_req, res) => {
    const account = service.getAccountInfo();
    res.json({
      currency: config.currency,
      cachedActualCategoryCount: service.getCachedActualCategoryCount(),
      accountName: account.name,
      accountBalance: account.balance,
      accounts: service.getAccountsSummary(),
      lastSyncedAt: account.last_synced_at,
      hasActualConfig: Boolean(
        config.actualServerUrl &&
          config.actualPassword &&
          config.actualSyncId &&
          config.actualAccountId,
      ),
    });
  });

  app.get('/api/periods', (_req, res) => {
    res.json(service.listPeriods());
  });

  app.post('/api/periods/ensure', (req, res) => {
    const monthKey = typeof req.body?.monthKey === 'string' ? req.body.monthKey.trim() : '';
    const period = service.ensurePeriodForMonth(monthKey);
    const dashboard = service.getPeriodDashboard(period.id);
    const list = service.listPeriods();
    res.json({ period, dashboard, periods: list.periods, currentMonthKey: list.currentMonthKey });
  });

  app.post('/api/periods', (req, res) => {
    const body = req.body ?? {};
    const period = service.createPeriod({
      name: body.name,
      start_date: body.start_date,
      end_date: body.end_date,
      allocated_income: body.allocated_income,
      copyFromPeriodId: body.copyFromPeriodId ?? null,
      preloadFromActual: body.preloadFromActual,
    });
    res.status(201).json({ period });
  });

  app.get('/api/periods/:id', (req, res) => {
    const id = parseIntId(req.params.id, 'period id');
    res.json(service.getPeriodDashboard(id));
  });

  app.patch('/api/periods/:id', (req, res) => {
    const id = parseIntId(req.params.id, 'period id');
    const body = req.body ?? {};
    const result = service.updatePeriod(id, {
      name: body.name,
      start_date: body.start_date,
      end_date: body.end_date,
      allocated_income: body.allocated_income,
      linkAdjacent: body.linkAdjacent,
    });
    res.json(result);
  });

  app.delete('/api/periods/:id', (req, res) => {
    const id = parseIntId(req.params.id, 'period id');
    service.deletePeriod(id);
    res.status(204).end();
  });

  app.post('/api/periods/:id/envelopes', (req, res) => {
    const periodId = parseIntId(req.params.id, 'period id');
    const body = req.body ?? {};
    const envelope = service.createEnvelope(periodId, {
      name: body.name,
      assigned_amount: body.assigned_amount,
      group_name: body.group_name,
    });
    res.status(201).json({ envelope });
  });

  app.patch('/api/envelopes/:id', (req, res) => {
    const envelopeId = parseIntId(req.params.id, 'envelope id');
    const body = req.body ?? {};
    const envelope = service.updateEnvelope(envelopeId, {
      name: body.name,
      assigned_amount: body.assigned_amount,
      group_name: body.group_name,
    });
    res.json({ envelope });
  });

  app.delete('/api/envelopes/:id', (req, res) => {
    const envelopeId = parseIntId(req.params.id, 'envelope id');
    service.deleteEnvelope(envelopeId);
    res.status(204).end();
  });

  app.post('/api/accounts', (req, res) => {
    const body = req.body ?? {};
    const result = service.createAccount({
      name: body.name,
      starting_balance: body.starting_balance,
      starting_date: body.starting_date,
    });
    res.status(201).json(result);
  });

  app.patch('/api/accounts/:id', (req, res) => {
    const accountId = req.params.id;
    if (!accountId || typeof accountId !== 'string') {
      throw new ValidationError('Invalid account id.');
    }
    const body = req.body ?? {};
    const account = service.updateAccount(accountId, {
      name: body.name,
    });
    res.json({ account });
  });

  app.delete('/api/accounts/:id', (req, res) => {
    const accountId = req.params.id;
    if (!accountId || typeof accountId !== 'string') {
      throw new ValidationError('Invalid account id.');
    }
    service.deleteAccount(accountId);
    res.status(204).end();
  });

  app.post('/api/transactions', (req, res) => {
    const body = req.body ?? {};
    const rawEnvelopeId = body.envelope_id;
    const envelopeId =
      rawEnvelopeId === undefined || rawEnvelopeId === null || rawEnvelopeId === ''
        ? null
        : Number(rawEnvelopeId);

    const result = service.createTransaction({
      account_id: body.account_id,
      date: body.date,
      payee: body.payee,
      notes: body.notes,
      amount: body.amount,
      envelope_id: envelopeId,
      transfer_account_id: body.transfer_account_id ?? null,
    });
    res.status(201).json(result);
  });

  app.patch('/api/transactions/:id', (req, res) => {
    const txId = req.params.id;
    if (!txId || typeof txId !== 'string') {
      throw new ValidationError('Invalid transaction id.');
    }
    const body = req.body ?? {};
    const allowedKeys = [
      'envelope_id',
      'transfer_account_id',
      'account_id',
      'date',
      'payee',
      'notes',
      'amount',
    ];
    if (!allowedKeys.some((k) => k in body)) {
      throw new ValidationError(
        'Request body must include at least one editable transaction field.',
      );
    }

    const input: {
      envelope_id?: number | null;
      transfer_account_id?: string | null;
      account_id?: string;
      date?: string;
      payee?: string;
      notes?: string;
      amount?: number;
    } = {};

    if ('envelope_id' in body) {
      const rawEnvelopeId = body.envelope_id;
      input.envelope_id =
        rawEnvelopeId === null || rawEnvelopeId === '' ? null : Number(rawEnvelopeId);
    }
    if ('transfer_account_id' in body) {
      input.transfer_account_id =
        body.transfer_account_id === null || body.transfer_account_id === ''
          ? null
          : String(body.transfer_account_id);
    }
    if ('account_id' in body) input.account_id = body.account_id;
    if ('date' in body) input.date = body.date;
    if ('payee' in body) input.payee = body.payee;
    if ('notes' in body) input.notes = body.notes;
    if ('amount' in body) input.amount = body.amount;

    const result = service.updateTransaction(txId, input);
    res.json(result);
  });

  app.delete('/api/transactions/:id', (req, res) => {
    const txId = req.params.id;
    if (!txId || typeof txId !== 'string') {
      throw new ValidationError('Invalid transaction id.');
    }
    const result = service.deleteTransaction(txId);
    res.json(result);
  });

  app.get('/api/periods/:id/copy-previous-budget/preview', (req, res) => {
    const periodId = parseIntId(req.params.id, 'period id');
    const preview = service.previewCopyPreviousPeriodBudget(periodId);
    res.json(preview);
  });

  app.post('/api/periods/:id/copy-previous-budget', (req, res) => {
    const periodId = parseIntId(req.params.id, 'period id');
    const result = service.copyPreviousPeriodBudget(periodId);
    res.json(result);
  });

  app.post('/api/sync', async (_req, res) => {
    assertActualConfig(config, { requireAccountId: true });
    const dateRange = service.getSyncDateRange();

    const syncResult = await syncRunner(config, {
      startDate: dateRange.startDate,
      endDate: dateRange.endDate,
      runBankSync: true,
    });

    const imported = service.importFromActual(
      syncResult.categories,
      syncResult.transactions,
      syncResult.syncedAccounts,
    );
    const syncedAt = new Date().toISOString();
    if (syncResult.account?.name) {
      service.setMeta('account_name', syncResult.account.name);
    }
    service.setMeta('last_synced_at', syncedAt);

    res.json({
      importedCount: imported.importedCount,
      fetchedCount: imported.fetchedCount,
      matchedToPeriodCount: imported.matchedToPeriodCount,
      categoriesCachedCount: imported.categoriesCachedCount,
      envelopesCreatedCount: imported.envelopesCreatedCount,
      autoCategorizedCount: imported.autoCategorizedCount,
      accountName:
        syncResult.syncedAccounts.length > 1
          ? `${syncResult.syncedAccounts.length} accounts`
          : (syncResult.account?.name ?? null),
      bankSyncError: syncResult.bankSyncError,
      dateRange,
      syncedAt,
    });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const publicDir = path.resolve(currentDir, '..', 'public');
  const interFontDir = path.resolve(
    currentDir,
    '..',
    'node_modules',
    '@fontsource-variable',
    'inter',
    'files',
  );
  app.use('/fonts/inter', express.static(interFontDir, { maxAge: '30d' }));
  app.use(express.static(publicDir));

  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ValidationError || err instanceof NotFoundError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error('[server error]', err);
    res.status(500).json({ error: message });
  });

  return app;
}

function startServer() {
  const config = getConfig();
  const db = openDatabase(config.dbPath);
  const app = createApp({ config, db });

  const backupScheduler = startNightlyBackupScheduler(db, {
    backupDir: config.backupDir,
    backupTime: config.backupTime,
    retentionDays: config.backupRetentionDays,
  });

  const server = app.listen(config.port, config.host, () => {
    console.log(`Envelope Budget app listening on http://${config.host}:${config.port}`);
    console.log(`Database: ${config.dbPath}`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${config.port} is already in use. Set a different PORT in .env (for example, PORT=3000 — different from Actual Budget's port).`,
      );
      backupScheduler.stop();
      db.close();
      process.exit(1);
    }
    throw err;
  });

  const shutdown = () => {
    console.log('\nShutting down...');
    backupScheduler.stop();
    server.close(() => {
      db.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

const isMainModule =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  startServer();
}
