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

      // Preview copy previous budget (Dec -> Jan) without modifying Jan yet
      const previewRes = await jsonFetch(
        `${baseUrl}/api/periods/${janRes.body.period.id}/copy-previous-budget/preview`,
      );
      assert.equal(previewRes.status, 200);
      assert.equal(previewRes.body.previous_period.id, decId);
      assert.equal(previewRes.body.matched_count, 3);
      assert.equal(previewRes.body.changed_count, 2);
      assert.equal(previewRes.body.total_current, 0);
      assert.equal(previewRes.body.total_proposed, 160000);

      // Verify preview did not mutate Jan budgeted amounts
      const janBeforeCopy = await jsonFetch(`${baseUrl}/api/periods/${janRes.body.period.id}`);
      assert.equal(janBeforeCopy.body.summary.total_assigned, 0);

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

test('manual accounts, manual transactions (add/edit/delete), and budget-neutral account transfers', async () => {
  const mockAccounts: ActualAccountSummary[] = [
    { id: 'acc-asn', name: 'ASN Current Account', offbudget: false, closed: false },
  ];

  const actualCategories: ActualCategorySummary[] = [
    { id: 'cat-groc', name: 'Groceries', groupName: 'Essentials', isIncome: false, budgeted: 40000, sortOrder: 0 },
    { id: 'cat-sal', name: 'Salary', groupName: 'Income', isIncome: true, budgeted: 0, sortOrder: 1 },
    { id: 'cat-start', name: 'Starting Balances', groupName: 'Income', isIncome: true, budgeted: 0, sortOrder: 2 },
  ];

  const actualRows: ActualTransactionRecord[] = [
    {
      id: 'tx-sal',
      imported_id: 'imp-sal',
      account_id: 'acc-asn',
      account_name: 'ASN Current Account',
      date: '2026-11-25',
      payee: 'Employer',
      notes: '',
      amount: 100000,
      category_name: 'Salary',
    },
    {
      id: 'tx-rev-out',
      imported_id: 'imp-rev-out',
      account_id: 'acc-asn',
      account_name: 'ASN Current Account',
      date: '2026-12-01',
      payee: 'Revolut Bank UAB',
      notes: 'Top up',
      amount: -3000,
      category_name: null,
    },
  ];

  await withServer(
    () => ({ accounts: mockAccounts, categories: actualCategories, transactions: actualRows }),
    async (baseUrl) => {
      // Initial sync imports ASN Current Account with €1000 salary and €30 uncategorized outflow to Revolut
      const sync1 = await jsonFetch(`${baseUrl}/api/sync`, { method: 'POST' });
      assert.equal(sync1.status, 200);

      const decRes = await jsonFetch(`${baseUrl}/api/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ monthKey: '2026-12' }),
      });
      const decId = decRes.body.period.id;
      const groceries = decRes.body.dashboard.envelopes.find(
        (e: { name: string }) => e.name === 'Groceries',
      );
      assert.equal(decRes.body.dashboard.summary.uncategorized_count, 1);

      // 1. Create manual Revolut account with €0 starting balance
      const createAcct = await jsonFetch(`${baseUrl}/api/accounts`, {
        method: 'POST',
        body: JSON.stringify({ name: 'Revolut', starting_balance: 0 }),
      });
      assert.equal(createAcct.status, 201);
      const revolutId = createAcct.body.account.id;
      assert.equal(createAcct.body.account.is_manual, true);
      assert.equal(createAcct.body.account.balance, 0);
      assert.equal(createAcct.body.startingTransaction, null);

      // Cannot delete synced account
      const delSynced = await jsonFetch(`${baseUrl}/api/accounts/acc-asn`, { method: 'DELETE' });
      assert.equal(delSynced.status, 400);

      // 2. Mark synced ASN -€30.00 transaction as a Transfer to Revolut
      const makeTransfer = await jsonFetch(`${baseUrl}/api/transactions/tx-rev-out`, {
        method: 'PATCH',
        body: JSON.stringify({ transfer_account_id: revolutId }),
      });
      assert.equal(makeTransfer.status, 200);
      assert.equal(makeTransfer.body.transaction.transfer_account_id, revolutId);
      assert.ok(makeTransfer.body.counterpart);
      assert.equal(makeTransfer.body.counterpart.account_id, revolutId);
      assert.equal(makeTransfer.body.counterpart.amount, 3000);
      assert.equal(makeTransfer.body.counterpart.is_manual, 1);
      const revCounterpartId = makeTransfer.body.counterpart.id;

      // Verify balances & budget math: ASN = 970.00, Revolut = 30.00, All = 1000.00, Uncategorized = 0, Spent = 0
      const dashAfterTransfer = await jsonFetch(`${baseUrl}/api/periods/${decId}`);
      assert.equal(dashAfterTransfer.body.account.balance, 100000);
      assert.equal(dashAfterTransfer.body.summary.uncategorized_count, 0);
      assert.equal(dashAfterTransfer.body.summary.total_spent, 0);
      assert.equal(dashAfterTransfer.body.summary.categorized_income, 100000);
      const asnSummary = dashAfterTransfer.body.accounts.find((a: { id: string }) => a.id === 'acc-asn');
      const revSummary = dashAfterTransfer.body.accounts.find((a: { id: string }) => a.id === revolutId);
      assert.equal(asnSummary.balance, 97000);
      assert.equal(revSummary.balance, 3000);

      // Subsequent bank sync preserves manual Revolut account and the transfer link
      const sync2 = await jsonFetch(`${baseUrl}/api/sync`, { method: 'POST' });
      assert.equal(sync2.status, 200);
      const dashAfterResync = await jsonFetch(`${baseUrl}/api/periods/${decId}`);
      assert.equal(dashAfterResync.body.accounts.length, 2);
      assert.equal(dashAfterResync.body.summary.uncategorized_count, 0);

      // 3. Manually add a €12.50 expense in Revolut under Groceries
      const addManualTx = await jsonFetch(`${baseUrl}/api/transactions`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: revolutId,
          date: '2026-12-02',
          payee: 'Albert Heijn',
          notes: 'Lunch',
          amount: -1250,
          envelope_id: groceries.id,
        }),
      });
      assert.equal(addManualTx.status, 201);
      const manualTxId = addManualTx.body.transaction.id;
      assert.equal(addManualTx.body.transaction.is_manual, 1);

      const dashAfterSpend = await jsonFetch(`${baseUrl}/api/periods/${decId}`);
      const revAfterSpend = dashAfterSpend.body.accounts.find((a: { id: string }) => a.id === revolutId);
      assert.equal(revAfterSpend.balance, 1750); // 30.00 - 12.50
      assert.equal(dashAfterSpend.body.account.balance, 98750); // 1000.00 - 12.50
      const grocAfterSpend = dashAfterSpend.body.envelopes.find(
        (e: { id: number }) => e.id === groceries.id,
      );
      assert.equal(grocAfterSpend.spent_amount, 1250);

      // Edit the manual expense to €15.00
      const editManualTx = await jsonFetch(`${baseUrl}/api/transactions/${manualTxId}`, {
        method: 'PATCH',
        body: JSON.stringify({ amount: -1500, notes: 'Lunch + drink' }),
      });
      assert.equal(editManualTx.status, 200);
      assert.equal(editManualTx.body.transaction.amount, -1500);

      // Cannot edit amount/payee or delete a synced bank transaction
      const editSyncedFail = await jsonFetch(`${baseUrl}/api/transactions/tx-sal`, {
        method: 'PATCH',
        body: JSON.stringify({ amount: 99999 }),
      });
      assert.equal(editSyncedFail.status, 400);
      const delSyncedTxFail = await jsonFetch(`${baseUrl}/api/transactions/tx-sal`, {
        method: 'DELETE',
      });
      assert.equal(delSyncedTxFail.status, 400);

      // Delete the manual expense -> Revolut returns to €30.00 and Groceries spent returns to 0
      const delManualTx = await jsonFetch(`${baseUrl}/api/transactions/${manualTxId}`, {
        method: 'DELETE',
      });
      assert.equal(delManualTx.status, 200);
      assert.deepEqual(delManualTx.body.deletedIds, [manualTxId]);

      // 4. Deleting the manual transfer counterpart in Revolut unlinks synced tx-rev-out cleanly
      const delCounterpart = await jsonFetch(`${baseUrl}/api/transactions/${revCounterpartId}`, {
        method: 'DELETE',
      });
      assert.equal(delCounterpart.status, 200);
      assert.equal(delCounterpart.body.unlinkedId, 'tx-rev-out');

      const dashAfterUnlink = await jsonFetch(`${baseUrl}/api/periods/${decId}`);
      assert.equal(dashAfterUnlink.body.summary.uncategorized_count, 1);
      const revAfterUnlink = dashAfterUnlink.body.accounts.find((a: { id: string }) => a.id === revolutId);
      assert.equal(revAfterUnlink.balance, 0);

      // 5. Add a manual transfer directly via POST /api/transactions -> creates & deletes both legs cleanly
      const manualTransfer = await jsonFetch(`${baseUrl}/api/transactions`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: 'acc-asn',
          transfer_account_id: revolutId,
          date: '2026-12-03',
          amount: -5000,
          notes: 'Manual move',
        }),
      });
      assert.equal(manualTransfer.status, 201);
      assert.ok(manualTransfer.body.counterpart);
      assert.equal(manualTransfer.body.counterpart.amount, 5000);

      // Updating manual transfer amount updates both legs
      const updateManualTransfer = await jsonFetch(
        `${baseUrl}/api/transactions/${manualTransfer.body.transaction.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ amount: -6000 }),
        },
      );
      assert.equal(updateManualTransfer.status, 200);
      assert.equal(updateManualTransfer.body.counterpart.amount, 6000);

      // Deleting one side of a manual transfer deletes both sides
      const delManualTransfer = await jsonFetch(
        `${baseUrl}/api/transactions/${manualTransfer.body.transaction.id}`,
        { method: 'DELETE' },
      );
      assert.equal(delManualTransfer.status, 200);
      assert.equal(delManualTransfer.body.deletedIds.length, 2);

      // 6. Rename and delete manual account
      const renameAcct = await jsonFetch(`${baseUrl}/api/accounts/${revolutId}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Revolut Personal' }),
      });
      assert.equal(renameAcct.status, 200);
      assert.equal(renameAcct.body.account.name, 'Revolut Personal');

      // Re-link synced tx-rev-out, then delete manual account -> synced tx becomes unlinked, account removed
      await jsonFetch(`${baseUrl}/api/transactions/tx-rev-out`, {
        method: 'PATCH',
        body: JSON.stringify({ transfer_account_id: revolutId }),
      });
      const delAcct = await jsonFetch(`${baseUrl}/api/accounts/${revolutId}`, { method: 'DELETE' });
      assert.equal(delAcct.status, 204);

      const dashAfterDelAcct = await jsonFetch(`${baseUrl}/api/periods/${decId}`);
      assert.equal(dashAfterDelAcct.body.accounts.length, 1);
      assert.equal(dashAfterDelAcct.body.summary.uncategorized_count, 1);
    },
  );
});

test('built-in persistent cookie auth protects API, survives server restarts, and supports logout', async () => {
  const db = openDatabase(':memory:');
  const authConfig: AppConfig = {
    ...makeTestConfig(),
    authPassword: 'super-secret-password',
    sessionTtlDays: 180,
  };

  const startTestApp = async () => {
    const app = createApp({ config: authConfig, db });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as AddressInfo).port;
    return { server, baseUrl: `http://127.0.0.1:${port}` };
  };

  let srv = await startTestApp();
  try {
    // 1. Unauthenticated requests to API are rejected with 401
    const statusBefore = await jsonFetch(`${srv.baseUrl}/api/auth/status`);
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.body.enabled, true);
    assert.equal(statusBefore.body.authenticated, false);

    const unauthConfig = await jsonFetch(`${srv.baseUrl}/api/config`);
    assert.equal(unauthConfig.status, 401);

    // 2. Wrong password returns 401
    const badLogin = await jsonFetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badLogin.status, 401);

    // 3. Correct password sets persistent HttpOnly SameSite=Lax (+ Secure over HTTPS proxy) cookie
    const loginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({ password: 'super-secret-password' }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') ?? '';
    assert.match(setCookie, /ytbd_session=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Secure/);
    assert.match(setCookie, /Max-Age=15552000/); // 180 days
    const cookiePair = setCookie.split(';')[0];

    // 4. Authenticated request succeeds
    const authedConfig = await jsonFetch(`${srv.baseUrl}/api/config`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(authedConfig.status, 200);

    // 5. Simulate server restart (new Express app instance sharing the same SQLite DB) -> session persists!
    await new Promise<void>((resolve) => srv.server.close(() => resolve()));
    srv = await startTestApp();

    const afterRestart = await jsonFetch(`${srv.baseUrl}/api/config`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(afterRestart.status, 200);

    // 6. Logout revokes session in DB so old cookie is rejected
    const logoutRes = await fetch(`${srv.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair },
    });
    assert.equal(logoutRes.status, 200);
    assert.match(logoutRes.headers.get('set-cookie') ?? '', /Max-Age=0/);

    const afterLogout = await jsonFetch(`${srv.baseUrl}/api/config`, {
      headers: { Cookie: cookiePair },
    });
    assert.equal(afterLogout.status, 401);
  } finally {
    await new Promise<void>((resolve) => srv.server.close(() => resolve()));
    db.close();
  }
});
