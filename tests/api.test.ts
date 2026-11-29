import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { openDatabase } from '../src/db.js';
import { createApp, type SyncRunner } from '../src/server.js';
import type { AppConfig } from '../src/config.js';
import type { ActualCategorySummary, ActualTransactionRecord } from '../src/actual.js';

function makeTestConfig(): AppConfig {
  return {
    port: 0,
    currency: 'EUR',
    dbPath: ':memory:',
    actualCacheDir: '/tmp/ytbd-test-cache',
    actualServerUrl: 'http://localhost:5006',
    actualPassword: 'test-password',
    actualSyncId: 'test-sync-id',
    actualAccountId: 'acc-1',
  };
}

async function withServer(
  mockData: () => {
    categories: ActualCategorySummary[];
    transactions: ActualTransactionRecord[];
  },
  fn: (baseUrl: string) => Promise<void>,
) {
  const db = openDatabase(':memory:');
  const syncRunner: SyncRunner = async () => {
    const data = mockData();
    return {
      accounts: [{ id: 'acc-1', name: 'Current Account', offbudget: false, closed: false }],
      account: { id: 'acc-1', name: 'Current Account', offbudget: false, closed: false },
      bankSyncAttempted: true,
      bankSyncError: null,
      categories: data.categories,
      transactions: data.transactions,
    };
  };

  const app = createApp({ config: makeTestConfig(), db, syncRunner });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
}

async function jsonFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const body = res.status === 204 ? null : await res.json();
  return { status: res.status, body };
}

test('preloads Actual categories, auto-categorizes transactions, deduplicates, and preserves manual edits', async () => {
  const actualCategories: ActualCategorySummary[] = [
    { id: 'cat-groc', name: 'Groceries', groupName: 'Essentials', budgeted: 40000, sortOrder: 0 },
    { id: 'cat-rent', name: 'Rent', groupName: 'Essentials', budgeted: 120000, sortOrder: 1 },
    { id: 'cat-coffee', name: 'Dining Out', groupName: 'Fun', budgeted: 8000, sortOrder: 2 },
  ];

  let actualRows: ActualTransactionRecord[] = [
    {
      id: 'tx-salary',
      imported_id: 'bank-000',
      date: '2026-11-25',
      payee: 'Employer Payroll',
      notes: 'Monthly salary',
      amount: 250000,
      category_name: null,
    },
    {
      id: 'tx-1',
      imported_id: 'bank-001',
      date: '2026-11-26',
      payee: 'Aldi',
      notes: 'Weekly groceries',
      amount: -4550,
      category_name: 'Groceries',
    },
    {
      id: 'tx-2',
      imported_id: 'bank-002',
      date: '2026-11-27',
      payee: 'Aldi Refund',
      notes: '',
      amount: 1000,
      category_name: 'Groceries',
    },
    {
      id: 'tx-3',
      imported_id: 'bank-003',
      date: '2026-12-28', // outside first period
      payee: 'Coffee Shop',
      notes: '',
      amount: -420,
      category_name: 'Dining Out',
    },
  ];

  await withServer(
    () => ({ categories: actualCategories, transactions: actualRows }),
    async (baseUrl) => {
      // Static UI defaults to dark mode & serves bundled Inter font
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /data-theme="dark"/);

      const fontRes = await fetch(`${baseUrl}/fonts/inter/inter-latin-wght-normal.woff2`);
      assert.equal(fontRes.status, 200);

      // Create custom period (2026-11-25 to 2026-12-24) with no envelopes yet
      const p1Res = await jsonFetch(`${baseUrl}/api/periods`, {
        method: 'POST',
        body: JSON.stringify({
          name: 'Dec Paycheck',
          start_date: '2026-11-25',
          end_date: '2026-12-24',
          allocated_income: 250000,
        }),
      });
      assert.equal(p1Res.status, 201);
      const p1Id = p1Res.body.period.id;

      // Sync preloads Actual categories into empty periods, auto-creates Jan 2027 (25 Dec -> 24 Jan) for tx-3, and auto-categorizes!
      const sync1 = await jsonFetch(`${baseUrl}/api/sync`, { method: 'POST' });
      assert.equal(sync1.status, 200);
      assert.equal(sync1.body.importedCount, 4);
      assert.equal(sync1.body.matchedToPeriodCount, 4);
      assert.equal(sync1.body.envelopesCreatedCount, 6); // 3 in Dec Paycheck + 3 in auto-created Jan 2027
      assert.equal(sync1.body.autoCategorizedCount, 3); // tx-1, tx-2, tx-3

      // Check dashboard math (cents)
      const dash = await jsonFetch(`${baseUrl}/api/periods/${p1Id}`);
      assert.equal(dash.status, 200);
      assert.equal(dash.body.envelopes.length, 3);
      assert.equal(dash.body.month_key, '2026-12');
      assert.equal(dash.body.daily_activity['2026-11-26'].count, 1);
      assert.equal(dash.body.daily_activity['2026-11-26'].net, -4550);
      assert.equal(dash.body.summary.allocated_income, 250000);
      assert.equal(dash.body.summary.total_assigned, 168000);
      assert.equal(dash.body.summary.unallocated_income, 82000);
      assert.equal(dash.body.summary.total_spent, 3550); // 4550 - 1000 refund
      assert.equal(dash.body.summary.period_inflows, 251000); // salary + refund
      assert.equal(dash.body.summary.uncategorized_count, 1); // tx-salary
      assert.equal(dash.body.account.name, 'Current Account');
      assert.equal(dash.body.account.balance, 246030); // 250000 - 4550 + 1000 - 420
      assert.equal(dash.body.account.opening_balance, 0);
      assert.ok(dash.body.account.last_synced_at);

      const groceries = dash.body.envelopes.find((e: { name: string }) => e.name === 'Groceries');
      const diningOut = dash.body.envelopes.find((e: { name: string }) => e.name === 'Dining Out');
      assert.equal(groceries.group_name, 'Essentials');
      assert.equal(diningOut.group_name, 'Fun');
      assert.equal(groceries.spent_amount, 3550);
      assert.equal(groceries.remaining_amount, 36450);

      // Manually re-categorize tx-1 to Dining Out and verify re-sync preserves manual choice & deduplicates
      const manualCat = await jsonFetch(`${baseUrl}/api/transactions/tx-1`, {
        method: 'PATCH',
        body: JSON.stringify({ envelope_id: diningOut.id }),
      });
      assert.equal(manualCat.status, 200);

      actualRows = [
        ...actualRows,
        {
          id: 'tx-1-reissued',
          imported_id: 'bank-001',
          date: '2026-11-26',
          payee: 'Aldi',
          notes: 'Duplicate bank import id',
          amount: -4550,
          category_name: 'Groceries',
        },
      ];
      const sync2 = await jsonFetch(`${baseUrl}/api/sync`, { method: 'POST' });
      assert.equal(sync2.status, 200);
      assert.equal(sync2.body.importedCount, 0);

      const dashAfterResync = await jsonFetch(`${baseUrl}/api/periods/${p1Id}`);
      const tx1After = dashAfterResync.body.transactions.find((t: { id: string }) => t.id === 'tx-1');
      assert.equal(tx1After.envelope_id, diningOut.id);

      // Agenda ensure endpoint retrieves auto-created January 2027 (2026-12-25 -> 2027-01-24) with tx-3
      const janRes = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2027-01' }),
      });
      assert.equal(janRes.status, 200);
      assert.equal(janRes.body.period.start_date, '2026-12-25');
      assert.equal(janRes.body.period.end_date, '2027-01-24');
      assert.equal(janRes.body.dashboard.envelopes.length, 3);
      assert.equal(janRes.body.dashboard.transactions.length, 1);
      assert.equal(janRes.body.dashboard.transactions[0].id, 'tx-3');
      assert.equal(janRes.body.dashboard.summary.uncategorized_count, 0); // tx-3 auto-categorized to Dining Out!
      assert.equal(janRes.body.dashboard.summary.total_spent, 420);

      // Can navigate infinitely into past and future (e.g. March 2027 and October 2026)
      const marRes = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2027-03' }),
      });
      assert.equal(marRes.status, 200);
      assert.equal(marRes.body.period.name, 'March 2027');
      assert.equal(marRes.body.period.start_date, '2027-02-25');
      assert.equal(marRes.body.period.end_date, '2027-03-24');
      assert.equal(marRes.body.dashboard.envelopes.length, 3);

      const octRes = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2026-10' }),
      });
      assert.equal(octRes.status, 200);
      assert.equal(octRes.body.period.name, 'October 2026');
      assert.equal(octRes.body.period.start_date, '2026-09-25');
      assert.equal(octRes.body.period.end_date, '2026-10-24');

      // Cross-period categorization is rejected
      const crossPeriod = await jsonFetch(`${baseUrl}/api/transactions/tx-3`, {
        method: 'PATCH',
        body: JSON.stringify({ envelope_id: groceries.id }),
      });
      assert.equal(crossPeriod.status, 400);

      // Linked month-border editing: extend Dec end_date to 2026-12-28 -> Jan 2027 auto-starts 2026-12-29
      // and tx-3 (2026-12-28) moves from Jan into Dec while preserving its "Dining Out" categorization!
      const extendDec = await jsonFetch(`${baseUrl}/api/periods/${p1Id}`, {
        method: 'PATCH',
        body: JSON.stringify({ end_date: '2026-12-28' }),
      });
      assert.equal(extendDec.status, 200);
      assert.equal(extendDec.body.period.end_date, '2026-12-28');
      assert.equal(extendDec.body.adjustedNeighbors.length, 1);
      assert.equal(extendDec.body.adjustedNeighbors[0].period_key, '2027-01');
      assert.equal(extendDec.body.adjustedNeighbors[0].start_date, '2026-12-29');

      const decAfterMove = await jsonFetch(`${baseUrl}/api/periods/${p1Id}`);
      const movedTx3 = decAfterMove.body.transactions.find((t: { id: string }) => t.id === 'tx-3');
      assert.ok(movedTx3, 'tx-3 should move into December after extending end_date');
      assert.equal(movedTx3.envelope_id, diningOut.id, 'tx-3 should keep Dining Out category across border move');

      const janAfterMove = await jsonFetch(`${baseUrl}/api/periods/${janRes.body.period.id}`);
      assert.equal(janAfterMove.body.period.start_date, '2026-12-29');
      assert.equal(janAfterMove.body.transactions.length, 0);

      // Editing end_date BEFORE next month exists: Mar 2027 ends 2027-03-27 -> ensuring Apr 2027 starts 2027-03-28
      const extendMar = await jsonFetch(`${baseUrl}/api/periods/${marRes.body.period.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ end_date: '2027-03-27' }),
      });
      assert.equal(extendMar.status, 200);

      const aprRes = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2027-04' }),
      });
      assert.equal(aprRes.status, 200);
      assert.equal(aprRes.body.period.start_date, '2027-03-28');
      assert.equal(aprRes.body.period.end_date, '2027-04-24');
    },
  );
});
