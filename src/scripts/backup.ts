import { getConfig } from '../config.js';
import { openDatabase } from '../db.js';
import { createDatabaseBackup } from '../backup.js';

async function main() {
  const config = getConfig();
  const db = openDatabase(config.dbPath);

  try {
    const res = await createDatabaseBackup(db, {
      backupDir: config.backupDir,
      retentionDays: config.backupRetentionDays,
    });
    console.log(`Backup saved: ${res.filePath}`);
    console.log(`Retained backups: ${res.totalBackups}/${config.backupRetentionDays}`);
    if (res.prunedFiles.length > 0) {
      console.log(`Pruned oldest backup(s): ${res.prunedFiles.join(', ')}`);
    }
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('Backup failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
