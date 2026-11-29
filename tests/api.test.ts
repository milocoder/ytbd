import test from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { openDatabase } from '../src/db.js';
import { createApp, type SyncRunner } from '../src/server.js';
import type { AppConfig } from '../src/config.js';
import type {
  ActualAccountSummary,
  ActualCategorySummary,
  ActualTransactionRecord,
} from '../src/actual.js';

function makeTestConfig(): AppConfig {
  return {
    port: 0,
    currency: 'EUR',
    dbPath: ':memory:',
    actualCacheDir: '/tmp/ytbd-test-cache',
    actualServerUrl: 'http://localhost:5006',
    actualPassword: 'test-password',
    actualSyncId: 'test-sync-id',
    actualAccountId: 'all',
  };
}

async function withServer(
  mockData: () => {
    accounts: ActualAccountSummary[];
    categories: ActualCategorySummary[];
    transactions: ActualTransactionRecord[];
  },
  fn: (baseUrl: string) => Promise<void>,
) {
  const db = openDatabase(':memory:');
  const syncRunner: SyncRunner = async () => {
    const data = mockData();
    return {
      accounts: data.accounts,
      syncedAccounts: data.accounts,
      account: data.accounts[0] ?? null,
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

test('full Actual parity: income categories, rollover balances, multi-account, linked borders, deduplication', async () => {
  const mockAccounts: ActualAccountSummary[] = [
    { id: 'acc-1', name: 'ASN Current Account', offbudget: false, closed: false },
    { id: 'acc-2', name: 'ASN Savings', offbudget: false, closed: false },
  ];

  const actualCategories: ActualCategorySummary[] = [
    { id: 'cat-groc', name: 'Groceries', groupName: 'Essentials', isIncome: false, budgeted: 40000, sortOrder: 0 },
    { id: 'cat-rent', name: 'Rent', groupName: 'Essentials', isIncome: false, budgeted: 120000, sortOrder: 1 },
    { id: 'cat-coffee', name: 'Dining Out', groupName: 'Fun', isIncome: false, budgeted: 8000, sortOrder: 2 },
    { id: 'cat-sal', name: 'Salary', groupName: 'Income', isIncome: true, budgeted: 0, sortOrder: 3 },
  ];

  let actualRows: ActualTransactionRecord[] = [
    {
      id: 'tx-salary',
      imported_id: 'bank-000',
      account_id: 'acc-1',
      account_name: 'ASN Current Account',
      date: '2026-11-25',
      payee: 'Employer Payroll',
      notes: 'Monthly salary',
      amount: 250000,
      category_name: 'Salary',
    },
    {
      id: 'tx-savings',
      imported_id: 'bank-sav',
      account_id: 'acc-2',
      account_name: 'ASN Savings',
      date: '2026-11-25',
      payee: 'Starting Balance',
      notes: '',
      amount: 50000,
      category_name: 'Salary',
    },
    {
      id: 'tx-1',
      imported_id: 'bank-001',
      account_id: 'acc-1',
      account_name: 'ASN Current Account',
      date: '2026-11-26',
      payee: 'Aldi',
      notes: 'Weekly groceries',
      amount: -4550,
      category_name: 'Groceries',
    },
    {
      id: 'tx-2',
      imported_id: 'bank-002',
      account_id: 'acc-1',
      account_name: 'ASN Current Account',
      date: '2026-11-27',
      payee: 'Aldi Refund',
      notes: '',
      amount: 1000,
      category_name: 'Groceries',
    },
    {
      id: 'tx-3',
      imported_id: 'bank-003',
      account_id: 'acc-1',
      account_name: 'ASN Current Account',
      date: '2026-12-28',
      payee: 'Coffee Shop',
      notes: '',
      amount: -420,
      category_name: 'Dining Out',
    },
  ];

  await withServer(
    () => ({ accounts: mockAccounts, categories: actualCategories, transactions: actualRows }),
    async (baseUrl) => {
      // Static UI defaults to dark mode & serves bundled Inter font
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /data-theme="dark"/);

      const fontRes = await fetch(`${baseUrl}/fonts/inter/inter-latin-wght-normal.woff2`);
      assert.equal(fontRes.status, 200);

      // Sync creates 2026-12 (25 Nov -> 24 Dec) and 2027-01 (25 Dec -> 24 Jan) automatically!
      const sync1 = await jsonFetch(`${baseUrl}/api/sync`, { method: 'POST' });
      assert.equal(sync1.status, 200);
      assert.equal(sync1.body.importedCount, 5);
      assert.equal(sync1.body.matchedToPeriodCount, 5);
      assert.equal(sync1.body.autoCategorizedCount, 5); // Including Salary!

      // Fetch December 2026 via Agenda ensure
      const decEnsure = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2026-12' }),
      });
      assert.equal(decEnsure.status, 200);
      const decId = decEnsure.body.period.id;
      assert.equal(decEnsure.body.period.start_date, '2026-11-25');
      assert.equal(decEnsure.body.period.end_date, '2026-12-24');

      // Budget 400.00 in Groceries and 1200.00 in Rent in Dec
      const groceries = decEnsure.body.dashboard.envelopes.find((e: { name: string }) => e.name === 'Groceries');
      const rent = decEnsure.body.dashboard.envelopes.find((e: { name: string }) => e.name === 'Rent');
      const diningOut = decEnsure.body.dashboard.envelopes.find((e: { name: string }) => e.name === 'Dining Out');
      assert.equal(groceries.group_name, 'Essentials');
      assert.equal(diningOut.group_name, 'Fun');

      await jsonFetch(`${baseUrl}/api/envelopes/${groceries.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_amount: 40000 }),
      });
      await jsonFetch(`${baseUrl}/api/envelopes/${rent.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_amount: 120000 }),
      });

      const dash = await jsonFetch(`${baseUrl}/api/periods/${decId}`);
      assert.equal(dash.status, 200);
      assert.equal(dash.body.summary.categorized_income, 300000); // 2500 + 500 savings
      assert.equal(dash.body.summary.allocated_income, 300000);
      assert.equal(dash.body.summary.total_assigned, 160000);
      assert.equal(dash.body.summary.unallocated_income, 140000); // To Budget = 1400.00
      assert.equal(dash.body.summary.total_spent, 3550); // 4550 - 1000 refund
      assert.equal(dash.body.summary.uncategorized_count, 0); // Salary is categorized!
      assert.equal(dash.body.accounts.length, 2);
      assert.equal(dash.body.account.balance, 296030); // 300000 - 4550 + 1000 - 420

      const decGroc = dash.body.envelopes.find((e: { name: string }) => e.name === 'Groceries');
      assert.equal(decGroc.remaining_amount, 36450);
      assert.equal(decGroc.outflow_amount, 4550);
      assert.equal(decGroc.inflow_amount, 1000);
      assert.equal(decGroc.transaction_count, 2);

      // Verify ROLLOVER into January 2027!
      // Dec had: To Budget = 140000, Groceries balance = 36450, Rent balance = 120000.
      // Jan has: 0 income, 0 budgeted, tx-3 (-420 in Dining Out).
      const janRes = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2027-01' }),
      });
      assert.equal(janRes.status, 200);
      const janDash = janRes.body.dashboard;
      assert.equal(janDash.summary.from_last_month, 140000);
      assert.equal(janDash.summary.available_funds, 140000);
      assert.equal(janDash.summary.unallocated_income, 140000);
      const janGroc = janDash.envelopes.find((e: { name: string }) => e.name === 'Groceries');
      const janRent = janDash.envelopes.find((e: { name: string }) => e.name === 'Rent');
      const janDining = janDash.envelopes.find((e: { name: string }) => e.name === 'Dining Out');
      assert.equal(janGroc.carryover_in, 36450);
      assert.equal(janGroc.remaining_amount, 36450);
      assert.equal(janRent.carryover_in, 120000);
      assert.equal(janDining.remaining_amount, -420); // Overspent in Jan!

      // Verify OVERSPENT LAST MONTH in February 2027 (-420 deducted from Feb's available funds, Dining Out resets to 0!)
      const febRes = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2027-02' }),
      });
      assert.equal(febRes.status, 200);
      assert.equal(febRes.body.dashboard.summary.overspent_last_month, -420);
      assert.equal(febRes.body.dashboard.summary.available_funds, 139580); // 140000 - 420
      const febDining = febRes.body.dashboard.envelopes.find(
        (e: { name: string }) => e.name === 'Dining Out',
      );
      assert.equal(febDining.carryover_in, 0);

      // Copy previous budget works (copy Dec -> Jan)
      const copyRes = await jsonFetch(
        `${baseUrl}/api/periods/${janRes.body.period.id}/copy-previous-budget`,
        { method: 'POST' },
      );
      assert.equal(copyRes.status, 200);
      assert.equal(copyRes.body.updatedCount, 3);

      // Deduplication preserves manual edits
      await jsonFetch(`${baseUrl}/api/transactions/tx-1`, {
        method: 'PATCH',
        body: JSON.stringify({ envelope_id: diningOut.id }),
      });
      actualRows = [
        ...actualRows,
        {
          id: 'tx-1-reissued',
          imported_id: 'bank-001',
          account_id: 'acc-1',
          account_name: 'ASN Current Account',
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

      // Forward-only category rename: ensure Nov 2026 exists first, then rename Groceries -> Food & Groceries in Dec 2026
      // Nov 2026 keeps "Groceries", Dec & Jan & Feb become "Food & Groceries", AND rollover stays intact!
      const novEnsure = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2026-11' }),
      });
      assert.equal(novEnsure.status, 200);

      const renameRes = await jsonFetch(`${baseUrl}/api/envelopes/${groceries.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Food & Groceries' }),
      });
      assert.equal(renameRes.status, 200);

      const novAfterRename = await jsonFetch(`${baseUrl}/api/periods/${novEnsure.body.period.id}`);
      const janAfterRename = await jsonFetch(`${baseUrl}/api/periods/${janRes.body.period.id}`);
      const febAfterRename = await jsonFetch(`${baseUrl}/api/periods/${febRes.body.period.id}`);

      assert.ok(
        novAfterRename.body.envelopes.some((e: { name: string }) => e.name === 'Groceries'),
        'past period should retain old category name',
      );
      const janRenamed = janAfterRename.body.envelopes.find(
        (e: { name: string }) => e.name === 'Food & Groceries',
      );
      const febRenamed = febAfterRename.body.envelopes.find(
        (e: { name: string }) => e.name === 'Food & Groceries',
      );
      assert.ok(janRenamed, 'future Jan period should adopt renamed category');
      assert.ok(febRenamed, 'future Feb period should adopt renamed category');
      assert.equal(janRenamed.carryover_in, 41000, 'rollover must stay intact across rename (40000 + 1000 refund after tx-1 moved)');

      // Linked month-border editing: extend Dec end_date to 2026-12-28 -> Jan starts 2026-12-29 & tx-3 moves to Dec
      const extendDec = await jsonFetch(`${baseUrl}/api/periods/${decId}`, {
        method: 'PATCH',
        body: JSON.stringify({ end_date: '2026-12-28' }),
      });
      assert.equal(extendDec.status, 200);
      assert.equal(extendDec.body.adjustedNeighbors[0].start_date, '2026-12-29');

      const decAfterMove = await jsonFetch(`${baseUrl}/api/periods/${decId}`);
      const movedTx3 = decAfterMove.body.transactions.find((t: { id: string }) => t.id === 'tx-3');
      assert.ok(movedTx3);
      assert.equal(movedTx3.envelope_id, diningOut.id);
    },
  );
});
