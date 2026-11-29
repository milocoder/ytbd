import 'dotenv/config';
import path from 'node:path';

export interface AppConfig {
  port: number;
  currency: string;
  dbPath: string;
  actualCacheDir: string;
  actualServerUrl: string;
  actualPassword: string;
  actualSyncId: string;
  actualAccountId: string;
  actualEncryptionPassword?: string;
}

export function getConfig(): AppConfig {
  const port = Number(process.env.PORT ?? 3000);
  const rawCurrency = (process.env.CURRENCY ?? 'EUR').trim().toUpperCase();
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'EUR';
  return {
    port: Number.isFinite(port) ? port : 3000,
    currency,
    dbPath: path.resolve(process.env.DB_PATH ?? './budget.db'),
    actualCacheDir: path.resolve(process.env.ACTUAL_CACHE_DIR ?? './actual-cache'),
    actualServerUrl: (process.env.ACTUAL_SERVER_URL ?? '').trim(),
    actualPassword: process.env.ACTUAL_PASSWORD ?? '',
    actualSyncId: (process.env.ACTUAL_SYNC_ID ?? '').trim(),
    actualAccountId: (process.env.ACTUAL_ACCOUNT_ID ?? '').trim(),
    actualEncryptionPassword: process.env.ACTUAL_ENCRYPTION_PASSWORD?.trim() || undefined,
  };
}

export function assertActualConfig(
  config: AppConfig,
  options: { requireAccountId?: boolean } = {},
): void {
  const missing: string[] = [];

  if (!config.actualServerUrl) missing.push('ACTUAL_SERVER_URL');
  if (!config.actualPassword) missing.push('ACTUAL_PASSWORD');
  if (!config.actualSyncId) missing.push('ACTUAL_SYNC_ID');
  if (options.requireAccountId && !config.actualAccountId) {
    missing.push('ACTUAL_ACCOUNT_ID');
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. Copy .env.example to .env and fill in your Actual Budget credentials.`,
    );
  }
}
