import 'dotenv/config';
import path from 'node:path';

export interface AppConfig {
  host: string;
  port: number;
  currency: string;
  dbPath: string;
  backupDir: string;
  backupTime: string; // HH:MM (24-hour local time)
  backupRetentionDays: number;
  actualCacheDir: string;
  actualServerUrl: string;
  actualPassword: string;
  actualSyncId: string;
  actualAccountId: string;
  actualEncryptionPassword?: string;
  authPassword?: string;
  authUsername?: string;
  sessionTtlDays?: number;
}

export function getConfig(): AppConfig {
  const host = (process.env.HOST ?? '127.0.0.1').trim() || '127.0.0.1';
  const port = Number(process.env.PORT ?? 3000);
  const rawCurrency = (process.env.CURRENCY ?? 'EUR').trim().toUpperCase();
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'EUR';
  const rawBackupTime = (process.env.BACKUP_TIME ?? '03:00').trim();
  const backupTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawBackupTime) ? rawBackupTime : '03:00';
  const rawRetention = Number(process.env.BACKUP_RETENTION_DAYS ?? 56);
  const backupRetentionDays =
    Number.isInteger(rawRetention) && rawRetention > 0 ? rawRetention : 56;
  const rawSessionTtl = Number(process.env.SESSION_TTL_DAYS ?? 180);
  const sessionTtlDays =
    Number.isInteger(rawSessionTtl) && rawSessionTtl > 0 ? rawSessionTtl : 180;

  return {
    host,
    port: Number.isFinite(port) ? port : 3000,
    currency,
    dbPath: path.resolve(process.env.DB_PATH ?? './budget.db'),
    backupDir: path.resolve(process.env.BACKUP_DIR ?? './backups'),
    backupTime,
    backupRetentionDays,
    actualCacheDir: path.resolve(process.env.ACTUAL_CACHE_DIR ?? './actual-cache'),
    actualServerUrl: (process.env.ACTUAL_SERVER_URL ?? '').trim(),
    actualPassword: process.env.ACTUAL_PASSWORD ?? '',
    actualSyncId: (process.env.ACTUAL_SYNC_ID ?? '').trim(),
    actualAccountId: (process.env.ACTUAL_ACCOUNT_ID ?? '').trim(),
    actualEncryptionPassword: process.env.ACTUAL_ENCRYPTION_PASSWORD?.trim() || undefined,
    authPassword: process.env.AUTH_PASSWORD?.trim() || undefined,
    authUsername: process.env.AUTH_USERNAME?.trim() || undefined,
    sessionTtlDays,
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
