import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { formatIsoDateLocal } from './budgetService.js';

export const DEFAULT_RETENTION_DAYS = 56; // 8 weeks
const BACKUP_FILE_RE = /^budget-\d{4}-\d{2}-\d{2}\.db$/;

export interface BackupOptions {
  backupDir: string;
  retentionDays?: number;
  date?: Date;
}

export interface BackupResult {
  filePath: string;
  fileName: string;
  totalBackups: number;
  prunedFiles: string[];
  createdAt: string;
}

export interface BackupSchedulerOptions {
  backupDir: string;
  backupTime: string; // HH:MM (24-hour local time)
  retentionDays: number;
  logger?: Pick<Console, 'log' | 'error'>;
}

export function listBackupFiles(backupDir: string): string[] {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((name) => BACKUP_FILE_RE.test(name))
    .sort(); // chronological ascending (oldest -> newest)
}

export async function createDatabaseBackup(
  db: Database.Database,
  options: BackupOptions,
): Promise<BackupResult> {
  const retentionDays = Math.max(1, Math.floor(options.retentionDays ?? DEFAULT_RETENTION_DAYS));
  const now = options.date ?? new Date();
  const dateStr = formatIsoDateLocal(now);

  fs.mkdirSync(options.backupDir, { recursive: true });

  const fileName = `budget-${dateStr}.db`;
  const targetPath = path.join(options.backupDir, fileName);
  const tempPath = path.join(
    options.backupDir,
    `.${fileName}.tmp-${process.pid}-${Date.now()}`,
  );

  try {
    await db.backup(tempPath);
    fs.renameSync(tempPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
  }

  const allFiles = listBackupFiles(options.backupDir);
  const prunedFiles: string[] = [];

  if (allFiles.length > retentionDays) {
    const excess = allFiles.slice(0, allFiles.length - retentionDays);
    for (const oldName of excess) {
      try {
        fs.unlinkSync(path.join(options.backupDir, oldName));
        prunedFiles.push(oldName);
      } catch {
        // ignore individual unlink failure
      }
    }
  }

  const remaining = listBackupFiles(options.backupDir);

  return {
    filePath: targetPath,
    fileName,
    totalBackups: remaining.length,
    prunedFiles,
    createdAt: now.toISOString(),
  };
}

export function parseBackupTime(backupTime: string): { hours: number; minutes: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(backupTime.trim());
  if (!match) return { hours: 3, minutes: 0 };
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

export function computeNextBackupRun(backupTime: string, now = new Date()): Date {
  const { hours, minutes } = parseBackupTime(backupTime);
  const next = new Date(now.getTime());
  next.setHours(hours, minutes, 0, 0);
  if (next.getTime() <= now.getTime() + 1000) {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

export function startNightlyBackupScheduler(
  db: Database.Database,
  options: BackupSchedulerOptions,
): { stop: () => void } {
  const logger = options.logger ?? console;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;

  const runBackup = async (reason: string) => {
    if (stopped) return;
    try {
      const res = await createDatabaseBackup(db, {
        backupDir: options.backupDir,
        retentionDays: options.retentionDays,
      });
      const prunedNote =
        res.prunedFiles.length > 0 ? `, pruned ${res.prunedFiles.join(', ')}` : '';
      logger.log(
        `[backup] ${reason}: saved ${res.fileName} (${res.totalBackups}/${options.retentionDays} kept${prunedNote})`,
      );
    } catch (err) {
      logger.error('[backup] Failed to create database backup:', err);
    }
  };

  const scheduleNext = () => {
    if (stopped) return;
    const nextRun = computeNextBackupRun(options.backupTime);
    const delayMs = Math.max(1000, nextRun.getTime() - Date.now());
    timer = setTimeout(async () => {
      await runBackup('Nightly backup');
      scheduleNext();
    }, delayMs);
  };

  // Run an initial/catch-up backup on startup if no backups exist yet,
  // or if today's backup is missing after the scheduled nightly hour.
  const existing = listBackupFiles(options.backupDir);
  const todayFile = `budget-${formatIsoDateLocal(new Date())}.db`;
  const { hours, minutes } = parseBackupTime(options.backupTime);
  const now = new Date();
  const pastScheduledTimeToday =
    now.getHours() > hours || (now.getHours() === hours && now.getMinutes() >= minutes);

  if (existing.length === 0 || (pastScheduledTimeToday && !existing.includes(todayFile))) {
    void runBackup(existing.length === 0 ? 'Initial backup' : 'Catch-up backup');
  }

  scheduleNext();
  const nextRun = computeNextBackupRun(options.backupTime);
  logger.log(
    `[backup] Nightly backups enabled -> ${options.backupDir} (keep ${options.retentionDays} days / 8 weeks; next at ${nextRun.toLocaleString()})`,
  );

  return {
    stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
