import fs from 'node:fs';
import * as api from '@actual-app/api';
import { AppConfig, assertActualConfig } from './config.js';

export interface ActualAccountSummary {
  id: string;
  name: string;
  offbudget: boolean;
  closed: boolean;
}

export interface ActualCategorySummary {
  id: string;
  name: string;
  groupName: string;
  budgeted: number; // integer cents
  sortOrder: number;
}

export interface ActualTransactionRecord {
  id: string;
  imported_id: string | null;
  date: string;
  payee: string;
  notes: string;
  amount: number; // integer cents
  category_name: string | null;
}

interface RawActualTransaction {
  id: string;
  imported_id?: string | null;
  date: string;
  amount: number;
  payee?: string | null;
  imported_payee?: string | null;
  category?: string | null;
  notes?: string | null;
  tombstone?: boolean;
  is_parent?: boolean;
  subtransactions?: RawActualTransaction[];
}

interface RawActualCategory {
  id: string;
  name: string;
  group_id?: string;
  is_income?: boolean;
  hidden?: boolean;
  tombstone?: boolean;
  sort_order?: number;
}

interface RawActualCategoryGroup {
  id: string;
  name: string;
  is_income?: boolean;
  hidden?: boolean;
  tombstone?: boolean;
  sort_order?: number;
  categories?: RawActualCategory[];
}

interface RawBudgetMonth {
  categoryGroups?: Array<{
    categories?: Array<{
      id?: string;
      category?: string;
      budgeted?: number;
    }>;
  }>;
}

interface RawActualPayee {
  id: string;
  name: string;
}

interface RawActualAccount {
  id: string;
  name: string;
  offbudget?: boolean;
  closed?: boolean;
}

let activeSyncPromise: Promise<unknown> | null = null;

async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  if (activeSyncPromise) {
    throw new Error('An Actual Budget sync is already in progress. Please wait for it to finish.');
  }
  const promise = fn();
  activeSyncPromise = promise;
  try {
    return await promise;
  } finally {
    activeSyncPromise = null;
  }
}

export async function withActualSession<T>(
  config: AppConfig,
  fn: () => Promise<T>,
  options: { requireAccountId?: boolean } = {},
): Promise<T> {
  assertActualConfig(config, options);

  return withLock(async () => {
    fs.mkdirSync(config.actualCacheDir, { recursive: true });

    await api.init({
      dataDir: config.actualCacheDir,
      serverURL: config.actualServerUrl,
      password: config.actualPassword,
    });

    try {
      await api.downloadBudget(
        config.actualSyncId,
        config.actualEncryptionPassword
          ? { password: config.actualEncryptionPassword }
          : undefined,
      );

      return await fn();
    } finally {
      try {
        await api.shutdown();
      } catch {
        // Ignore shutdown errors so original errors are preserved
      }
    }
  });
}

function normalizeTransactions(
  rawTransactions: RawActualTransaction[],
  payeeMap: Map<string, string>,
  categoryNameMap: Map<string, string>,
): ActualTransactionRecord[] {
  const results: ActualTransactionRecord[] = [];

  for (const tx of rawTransactions) {
    if (tx.tombstone) continue;

    if (tx.is_parent && Array.isArray(tx.subtransactions) && tx.subtransactions.length > 0) {
      for (const sub of tx.subtransactions) {
        if (sub.tombstone) continue;
        const payeeId = sub.payee ?? tx.payee ?? null;
        const payee =
          (payeeId ? payeeMap.get(payeeId) : undefined) ??
          sub.imported_payee ??
          tx.imported_payee ??
          'Unknown';
        const catId = sub.category ?? tx.category ?? null;
        const categoryName = catId ? (categoryNameMap.get(catId) ?? null) : null;

        results.push({
          id: sub.id,
          imported_id: sub.imported_id ?? null,
          date: sub.date ?? tx.date,
          payee,
          notes: sub.notes ?? tx.notes ?? '',
          amount: Math.round(sub.amount),
          category_name: categoryName,
        });
      }
      continue;
    }

    const payee =
      (tx.payee ? payeeMap.get(tx.payee) : undefined) ??
      tx.imported_payee ??
      'Unknown';
    const categoryName = tx.category ? (categoryNameMap.get(tx.category) ?? null) : null;

    results.push({
      id: tx.id,
      imported_id: tx.imported_id ?? null,
      date: tx.date,
      payee,
      notes: tx.notes ?? '',
      amount: Math.round(tx.amount),
      category_name: categoryName,
    });
  }

  return results;
}

export interface SyncAccountOptions {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  runBankSync?: boolean;
}

export interface SyncAccountResult {
  accounts: ActualAccountSummary[];
  account: ActualAccountSummary | null;
  bankSyncAttempted: boolean;
  bankSyncError: string | null;
  categories: ActualCategorySummary[];
  transactions: ActualTransactionRecord[];
}

async function fetchCategoriesAndBudget(): Promise<{
  categories: ActualCategorySummary[];
  categoryNameMap: Map<string, string>;
}> {
  const categoryNameMap = new Map<string, string>();
  const categories: ActualCategorySummary[] = [];

  const budgetedByCatId = new Map<string, number>();
  try {
    const now = new Date();
    const monthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const budgetMonth = (await api.getBudgetMonth(monthStr)) as RawBudgetMonth | null;
    for (const grp of budgetMonth?.categoryGroups ?? []) {
      for (const cat of grp.categories ?? []) {
        const id = cat.id ?? cat.category;
        if (id && typeof cat.budgeted === 'number' && Number.isFinite(cat.budgeted)) {
          budgetedByCatId.set(id, Math.max(0, Math.round(cat.budgeted)));
        }
      }
    }
  } catch {
    // Non-fatal: budget month amounts are optional defaults
  }

  let sortIdx = 0;
  try {
    const rawGroups = (await api.getCategoryGroups()) as RawActualCategoryGroup[];
    const sortedGroups = [...rawGroups].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

    for (const group of sortedGroups) {
      if (group.tombstone || group.is_income) continue;
      const groupCats = [...(group.categories ?? [])].sort(
        (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
      );

      for (const cat of groupCats) {
        if (cat.tombstone || cat.is_income) continue;
        categoryNameMap.set(cat.id, cat.name);
        if (!group.hidden && !cat.hidden) {
          categories.push({
            id: cat.id,
            name: cat.name,
            groupName: group.name,
            budgeted: budgetedByCatId.get(cat.id) ?? 0,
            sortOrder: sortIdx++,
          });
        }
      }
    }
  } catch {
    // Fallback to flat getCategories()
    const rawCats = (await api.getCategories()) as RawActualCategory[];
    for (const cat of rawCats) {
      if (cat.tombstone || cat.is_income) continue;
      categoryNameMap.set(cat.id, cat.name);
      if (!cat.hidden) {
        categories.push({
          id: cat.id,
          name: cat.name,
          groupName: '',
          budgeted: budgetedByCatId.get(cat.id) ?? 0,
          sortOrder: sortIdx++,
        });
      }
    }
  }

  return { categories, categoryNameMap };
}

export async function syncAndFetchAccountTransactions(
  config: AppConfig,
  options: SyncAccountOptions,
): Promise<SyncAccountResult> {
  const shouldRunBankSync = options.runBankSync ?? true;

  return withActualSession(
    config,
    async () => {
      const rawAccounts = (await api.getAccounts()) as RawActualAccount[];
      const accounts: ActualAccountSummary[] = rawAccounts.map((acc) => ({
        id: acc.id,
        name: acc.name,
        offbudget: Boolean(acc.offbudget),
        closed: Boolean(acc.closed),
      }));

      if (!config.actualAccountId) {
        return {
          accounts,
          account: null,
          bankSyncAttempted: false,
          bankSyncError: null,
          categories: [],
          transactions: [],
        };
      }

      const targetAccount = accounts.find((acc) => acc.id === config.actualAccountId) ?? null;
      if (!targetAccount) {
        throw new Error(
          `ACTUAL_ACCOUNT_ID "${config.actualAccountId}" was not found in this budget. Available account IDs:\n` +
            accounts.map((a) => `  - ${a.name}: ${a.id}`).join('\n'),
        );
      }

      let bankSyncAttempted = false;
      let bankSyncError: string | null = null;

      if (shouldRunBankSync) {
        bankSyncAttempted = true;
        try {
          await api.runBankSync({ accountId: targetAccount.id });
        } catch (err) {
          bankSyncError = err instanceof Error ? err.message : String(err);
        }
      }

      const [rawPayees, { categories, categoryNameMap }, rawTransactions] = await Promise.all([
        api.getPayees() as Promise<RawActualPayee[]>,
        fetchCategoriesAndBudget(),
        api.getTransactions(
          targetAccount.id,
          options.startDate,
          options.endDate,
        ) as Promise<RawActualTransaction[]>,
      ]);

      const payeeMap = new Map<string, string>(rawPayees.map((p) => [p.id, p.name]));
      const transactions = normalizeTransactions(rawTransactions, payeeMap, categoryNameMap);

      return {
        accounts,
        account: targetAccount,
        bankSyncAttempted,
        bankSyncError,
        categories,
        transactions,
      };
    },
    { requireAccountId: false },
  );
}
