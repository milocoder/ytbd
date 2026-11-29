import { getConfig } from '../config.js';
import { syncAndFetchAccountTransactions } from '../actual.js';

function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '+';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, '0');
  return `${sign}${dollars}.${remainder}`;
}

function parseArgs(argv: string[]) {
  let runBankSync = true;
  let days = 30;
  let limit = 15;

  for (const arg of argv) {
    if (arg === '--no-bank-sync') {
      runBankSync = false;
    } else if (arg.startsWith('--days=')) {
      const parsed = Number(arg.slice('--days='.length));
      if (Number.isFinite(parsed) && parsed > 0) days = Math.floor(parsed);
    } else if (arg.startsWith('--limit=')) {
      const parsed = Number(arg.slice('--limit='.length));
      if (Number.isFinite(parsed) && parsed > 0) limit = Math.floor(parsed);
    }
  }

  return { runBankSync, days, limit };
}

async function main() {
  const { runBankSync, days, limit } = parseArgs(process.argv.slice(2));
  const config = getConfig();

  const endDateObj = new Date();
  const startDateObj = new Date(endDateObj);
  startDateObj.setDate(startDateObj.getDate() - days);

  const startDate = formatIsoDate(startDateObj);
  const endDate = formatIsoDate(endDateObj);

  console.log('=== Actual Budget Sync Connection Test ===');
  console.log(`Server URL:          ${config.actualServerUrl || '(not set)'}`);
  console.log(`Sync ID:             ${config.actualSyncId || '(not set)'}`);
  console.log(`Account ID:          ${config.actualAccountId || '(not set — will list accounts)'}`);
  console.log(`Encryption password: ${config.actualEncryptionPassword ? 'provided' : 'none'}`);
  console.log(`Cache dir:           ${config.actualCacheDir}`);
  console.log(`Date range:          ${startDate} -> ${endDate} (${days} days)`);
  console.log(`Run bank sync:       ${runBankSync ? 'yes' : 'no (--no-bank-sync)'}`);
  console.log('');

  const result = await syncAndFetchAccountTransactions(config, {
    startDate,
    endDate,
    runBankSync,
  });

  console.log(`Connected! Found ${result.accounts.length} account(s) in budget:`);
  for (const acc of result.accounts) {
    const marker = acc.id === config.actualAccountId ? '*' : ' ';
    const flags = [
      acc.offbudget ? 'off-budget' : 'on-budget',
      acc.closed ? 'closed' : 'open',
    ].join(', ');
    console.log(`  [${marker}] ${acc.name} (${flags}) -> ${acc.id}`);
  }
  console.log('');

  if (!result.account) {
    console.log(
      'ACTUAL_ACCOUNT_ID is not set in .env yet. Copy one of the account UUIDs above into .env and re-run `npm run test:sync`.',
    );
    return;
  }

  if (result.bankSyncAttempted) {
    if (result.bankSyncError) {
      console.warn(`Bank sync returned an error: ${result.bankSyncError}`);
      console.warn('Continuing with transactions currently present in Actual...');
    } else {
      console.log(`Bank sync succeeded for "${result.account.name}".`);
    }
  } else {
    console.log('Skipped bank sync (--no-bank-sync).');
  }

  const sorted = [...result.transactions].sort((a, b) => b.date.localeCompare(a.date));
  console.log(
    `\nFetched ${sorted.length} transaction(s) for "${result.account.name}" (${startDate} to ${endDate}).`,
  );

  if (sorted.length > 0) {
    const preview = sorted.slice(0, limit);
    console.log(`\nShowing latest ${preview.length} of ${sorted.length}:`);
    for (const tx of preview) {
      const amt = formatCents(tx.amount).padStart(10, ' ');
      const noteSuffix = tx.notes ? ` | ${tx.notes}` : '';
      const importTag = tx.imported_id ? ` [imported_id=${tx.imported_id}]` : '';
      console.log(`  ${tx.date}  ${amt}  ${tx.payee}${noteSuffix}  (id=${tx.id})${importTag}`);
    }
  }

  console.log('\nSync test completed successfully.');
}

main().catch((err) => {
  console.error('\nSync test failed:');
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
