import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import type Database from 'better-sqlite3';
import {
  syncAndFetchAccountTransactions,
  type SyncAccountOptions,
  type SyncAccountResult,
} from './actual.js';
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
  const service = new BudgetService(db);

  app.use(express.json());

  app.get('/api/config', (_req, res) => {
    const account = service.getAccountInfo();
    res.json({
      currency: config.currency,
      cachedActualCategoryCount: service.getCachedActualCategoryCount(),
      accountName: account.name,
      accountBalance: account.balance,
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

  app.patch('/api/transactions/:id', (req, res) => {
    const txId = req.params.id;
    if (!txId || typeof txId !== 'string') {
      throw new ValidationError('Invalid transaction id.');
    }
    const body = req.body ?? {};
    if (!('envelope_id' in body)) {
      throw new ValidationError('Request body must include envelope_id (number or null).');
    }
    const rawEnvelopeId = body.envelope_id;
    const envelopeId =
      rawEnvelopeId === null || rawEnvelopeId === '' ? null : Number(rawEnvelopeId);

    const transaction = service.categorizeTransaction(txId, envelopeId);
    res.json({ transaction });
  });

  app.post('/api/periods/:id/import-categories', async (req, res) => {
    const periodId = parseIntId(req.params.id, 'period id');
    service.getPeriod(periodId);

    if (service.getCachedActualCategoryCount() === 0) {
      assertActualConfig(config, { requireAccountId: true });
      const dateRange = service.getSyncDateRange();
      const syncResult = await syncRunner(config, {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        runBankSync: false,
      });
      const imported = service.importFromActual(syncResult.categories, syncResult.transactions);
      const extra = service.importActualCategoriesIntoPeriod(periodId);
      res.json({
        envelopesCreatedCount: imported.envelopesCreatedCount + extra.envelopesCreatedCount,
        autoCategorizedCount: imported.autoCategorizedCount + extra.autoCategorizedCount,
        importedTransactionsCount: imported.importedCount,
      });
      return;
    }

    const result = service.importActualCategoriesIntoPeriod(periodId);
    res.json({
      envelopesCreatedCount: result.envelopesCreatedCount,
      autoCategorizedCount: result.autoCategorizedCount,
      importedTransactionsCount: 0,
    });
  });

  app.post('/api/sync', async (_req, res) => {
    assertActualConfig(config, { requireAccountId: true });
    const dateRange = service.getSyncDateRange();

    const syncResult = await syncRunner(config, {
      startDate: dateRange.startDate,
      endDate: dateRange.endDate,
      runBankSync: true,
    });

    const imported = service.importFromActual(syncResult.categories, syncResult.transactions);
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
      accountName: syncResult.account?.name ?? null,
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

  const server = app.listen(config.port, () => {
    console.log(`Envelope Budget app listening on http://localhost:${config.port}`);
    console.log(`Database: ${config.dbPath}`);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${config.port} is already in use. Set a different PORT in .env (for example, PORT=3000 — different from Actual Budget's port).`,
      );
      db.close();
      process.exit(1);
    }
    throw err;
  });

  const shutdown = () => {
    console.log('\nShutting down...');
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
