import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  ActualAccountSummary,
  ActualCategorySummary,
  ActualTransactionRecord,
} from './actual.js';
import type {
  AccountRecord,
  CachedActualCategory,
  Envelope,
  Period,
  Transaction,
} from './db.js';

export interface EnvelopeWithStats extends Envelope {
  carryover_in: number; // integer cents rolled over from prior period
  spent_amount: number; // integer cents (expense: positive = net spent; income: 0)
  outflow_amount: number; // integer cents (sum of negative tx magnitudes)
  inflow_amount: number; // integer cents (sum of positive tx amounts)
  received_amount: number; // integer cents (income: positive = net received; expense: 0)
  remaining_amount: number; // integer cents (expense: carryover_in + assigned - spent; income: received)
  transaction_count: number;
}

export interface PeriodSummary {
  from_last_month: number; // cents (previous period's to_budget)
  categorized_income: number; // cents (transactions in is_income=1 categories)
  manual_income: number; // cents (period.allocated_income override/plan)
  allocated_income: number; // cents (categorized_income + manual_income)
  overspent_last_month: number; // cents (<= 0, negative balances from prior period)
  available_funds: number; // cents (from_last_month + allocated_income + overspent_last_month)
  total_assigned: number; // cents (sum of expense envelopes' assigned_amount)
  unallocated_income: number; // cents (available_funds - total_assigned = Actual's "To Budget")
  total_spent: number; // cents (sum of expense envelopes' spent_amount)
  total_remaining: number; // cents (sum of expense envelopes' remaining_amount)
  uncategorized_count: number;
  uncategorized_net: number; // cents (raw sum of uncategorized tx amounts)
  period_inflows: number; // cents (sum of positive tx amounts in this period)
}

export interface AccountInfo {
  name: string | null;
  balance: number; // cents, sum of all synced transactions
  opening_balance: number; // cents, balance before the period start
  last_synced_at: string | null;
}

export interface AccountSummary {
  id: string;
  name: string;
  offbudget: boolean;
  closed: boolean;
  is_manual: boolean;
  balance: number;
  opening_balance: number;
}

export interface CreateAccountInput {
  name: string;
  starting_balance?: number; // integer cents (positive, negative, or 0)
  starting_date?: string; // ISO YYYY-MM-DD
}

export interface UpdateAccountInput {
  name?: string;
}

export interface CreateTransactionInput {
  account_id: string;
  date: string; // ISO YYYY-MM-DD
  payee?: string;
  notes?: string;
  amount: number; // integer cents (negative = payment, positive = deposit; non-zero)
  envelope_id?: number | null;
  transfer_account_id?: string | null;
}

export interface UpdateTransactionInput {
  envelope_id?: number | null;
  transfer_account_id?: string | null;
  account_id?: string;
  date?: string;
  payee?: string;
  notes?: string;
  amount?: number;
}

export interface DayActivity {
  count: number;
  net: number; // cents
}

export interface PeriodDashboard {
  period: Period;
  month_key: string;
  summary: PeriodSummary;
  envelopes: EnvelopeWithStats[];
  transactions: Transaction[];
  daily_activity: Record<string, DayActivity>;
  cachedActualCategoryCount: number;
  account: AccountInfo;
  accounts: AccountSummary[];
}

export interface CreatePeriodInput {
  name: string;
  start_date: string;
  end_date: string;
  allocated_income: number;
  period_key?: string | null;
  copyFromPeriodId?: number | null;
  preloadFromActual?: boolean;
}

export interface UpdatePeriodInput {
  name?: string;
  start_date?: string;
  end_date?: string;
  allocated_income?: number;
  linkAdjacent?: boolean;
}

export interface CopyPreviousBudgetPreviewItem {
  envelope_id: number;
  current_amount: number;
  previous_amount: number;
  changed: boolean;
}

export interface CopyPreviousBudgetPreview {
  previous_period: {
    id: number;
    name: string;
    start_date: string;
    end_date: string;
  };
  items: CopyPreviousBudgetPreviewItem[];
  total_current: number;
  total_proposed: number;
  changed_count: number;
  matched_count: number;
}

export interface UpdatePeriodResult {
  period: Period;
  adjustedNeighbors: Period[];
}

export interface CreateEnvelopeInput {
  name: string;
  assigned_amount: number;
  group_name?: string;
  is_income?: boolean;
}

export interface UpdateEnvelopeInput {
  name?: string;
  assigned_amount?: number;
  group_name?: string;
}

export interface ImportFromActualResult {
  fetchedCount: number;
  importedCount: number;
  matchedToPeriodCount: number;
  categoriesCachedCount: number;
  envelopesCreatedCount: number;
  autoCategorizedCount: number;
}

export class ValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DEFAULT_PAYDAY = 25;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function paycheckMonthKeyForDate(isoDate: string, payday = DEFAULT_PAYDAY): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const baseKey = `${y}-${String(m).padStart(2, '0')}`;
  return d >= payday ? shiftMonthKey(baseKey, 1) : baseKey;
}

export function defaultPeriodForMonthKey(
  monthKey: string,
  payday = DEFAULT_PAYDAY,
): { period_key: string; name: string; start_date: string; end_date: string } {
  if (!MONTH_KEY_RE.test(monthKey)) {
    throw new ValidationError('monthKey must be in YYYY-MM format.');
  }
  const [y, m] = monthKey.split('-').map(Number);
  const prevKey = shiftMonthKey(monthKey, -1);
  const [py, pm] = prevKey.split('-').map(Number);

  const prevMonthDays = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const startDay = Math.min(payday, prevMonthDays);
  const endDay = Math.max(1, payday - 1);

  return {
    period_key: monthKey,
    name: `${MONTH_NAMES[m - 1]} ${y}`,
    start_date: `${py}-${String(pm).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`,
    end_date: `${y}-${String(m).padStart(2, '0')}-${String(endDay).padStart(2, '0')}`,
  };
}

function assertIsoDate(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    throw new ValidationError(`${fieldName} must be an ISO date in YYYY-MM-DD format.`);
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new ValidationError(`${fieldName} is not a valid calendar date.`);
  }
  return value;
}

function assertNonEmptyName(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError(`${fieldName} must be a non-empty string.`);
  }
  return value.trim();
}

function assertNonNegativeCents(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ValidationError(`${fieldName} must be a non-negative integer (cents).`);
  }
  return value;
}

function assertIntegerCents(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ValidationError(`${fieldName} must be an integer (cents).`);
  }
  return value;
}

function assertNonZeroCents(value: unknown, fieldName: string): number {
  const cents = assertIntegerCents(value, fieldName);
  if (cents === 0) {
    throw new ValidationError(`${fieldName} must be non-zero.`);
  }
  return cents;
}

export function formatIsoDateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export class BudgetService {
  constructor(private readonly db: Database.Database) {}

  getCachedActualCategoryCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM actual_categories').get() as {
      count: number;
    };
    return row.count;
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as
      | { value: string | null }
      | undefined;
    return row?.value ?? null;
  }

  setMeta(key: string, value: string | null): void {
    this.db
      .prepare(
        'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  getAccountsSummary(periodStartDate?: string): AccountSummary[] {
    const accounts = this.db
      .prepare(
        'SELECT id, name, offbudget, closed, sort_order, is_manual FROM accounts WHERE closed = 0 ORDER BY is_manual ASC, sort_order ASC, name ASC',
      )
      .all() as AccountRecord[];

    const balancesByAcct = new Map<string, number>();
    const balRows = this.db
      .prepare('SELECT account_id, COALESCE(SUM(amount), 0) AS total FROM transactions GROUP BY account_id')
      .all() as Array<{ account_id: string | null; total: number }>;
    for (const r of balRows) {
      if (r.account_id) balancesByAcct.set(r.account_id, r.total);
    }

    const openingByAcct = new Map<string, number>();
    if (periodStartDate) {
      const openRows = this.db
        .prepare(
          'SELECT account_id, COALESCE(SUM(amount), 0) AS total FROM transactions WHERE date < ? GROUP BY account_id',
        )
        .all(periodStartDate) as Array<{ account_id: string | null; total: number }>;
      for (const r of openRows) {
        if (r.account_id) openingByAcct.set(r.account_id, r.total);
      }
    }

    if (accounts.length > 0) {
      return accounts.map((acc) => ({
        id: acc.id,
        name: acc.name,
        offbudget: Boolean(acc.offbudget),
        closed: Boolean(acc.closed),
        is_manual: Boolean(acc.is_manual),
        balance: balancesByAcct.get(acc.id) ?? 0,
        opening_balance: openingByAcct.get(acc.id) ?? 0,
      }));
    }

    // Fallback single-account summary if accounts table has not been populated yet
    const info = this.getAccountInfo(periodStartDate);
    if (!info.name && info.balance === 0) return [];
    return [
      {
        id: '__default__',
        name: info.name || 'Bank account',
        offbudget: false,
        closed: false,
        is_manual: false,
        balance: info.balance,
        opening_balance: info.opening_balance,
      },
    ];
  }

  private getOpenAccountInternal(accountId: string): AccountRecord {
    if (typeof accountId !== 'string' || !accountId.trim()) {
      throw new ValidationError('account_id is required.');
    }
    const acc = this.db
      .prepare(
        'SELECT id, name, offbudget, closed, sort_order, is_manual FROM accounts WHERE id = ? AND closed = 0',
      )
      .get(accountId.trim()) as AccountRecord | undefined;
    if (!acc) {
      throw new NotFoundError(`Account "${accountId}" not found.`);
    }
    return acc;
  }

  private getTransactionByIdInternal(transactionId: string): Transaction | undefined {
    return this.db
      .prepare(
        `
        SELECT id, imported_id, period_id, envelope_id, account_id, account_name, date, payee, notes, amount, actual_category, is_manual, transfer_id, transfer_account_id
        FROM transactions
        WHERE id = ?
        `,
      )
      .get(transactionId) as Transaction | undefined;
  }

  private ensurePeriodIdForDateInternal(isoDate: string): number {
    const existing = this.db
      .prepare(
        `
        SELECT id FROM periods
        WHERE start_date <= ? AND ? <= end_date
        ORDER BY start_date DESC, id DESC
        LIMIT 1
        `,
      )
      .get(isoDate, isoDate) as { id: number } | undefined;
    if (existing) return existing.id;

    const period = this.ensurePeriodForMonth(paycheckMonthKeyForDate(isoDate));
    return period.id;
  }

  createAccount(input: CreateAccountInput): {
    account: AccountSummary;
    startingTransaction: Transaction | null;
  } {
    const name = assertNonEmptyName(input.name, 'name');
    const startingBalance =
      input.starting_balance !== undefined
        ? assertIntegerCents(input.starting_balance, 'starting_balance')
        : 0;
    const startingDate =
      input.starting_date !== undefined && input.starting_date !== ''
        ? assertIsoDate(input.starting_date, 'starting_date')
        : formatIsoDateLocal(new Date());

    const duplicate = this.db
      .prepare('SELECT id FROM accounts WHERE closed = 0 AND LOWER(TRIM(name)) = LOWER(TRIM(?))')
      .get(name) as { id: string } | undefined;
    if (duplicate) {
      throw new ValidationError(`An account named "${name}" already exists.`);
    }

    const accountId = `manual-acct-${crypto.randomUUID()}`;

    const startingTxId = this.db.transaction(() => {
      const maxSort = this.db
        .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM accounts')
        .get() as { max_sort: number };

      this.db
        .prepare(
          'INSERT INTO accounts (id, name, offbudget, closed, sort_order, is_manual) VALUES (?, ?, 0, 0, ?, 1)',
        )
        .run(accountId, name, maxSort.max_sort + 1);

      if (startingBalance === 0) return null;

      const periodId = this.ensurePeriodIdForDateInternal(startingDate);
      const startEnv = this.db
        .prepare(
          `
          SELECT id FROM envelopes
          WHERE period_id = ? AND is_income = 1
            AND (category_key = 'starting balances' OR LOWER(TRIM(name)) = 'starting balances')
          LIMIT 1
          `,
        )
        .get(periodId) as { id: number } | undefined;

      const txId = `manual-tx-${crypto.randomUUID()}`;
      this.db
        .prepare(
          `
          INSERT INTO transactions (
            id, imported_id, period_id, envelope_id, account_id, account_name,
            date, payee, notes, amount, actual_category, is_manual, transfer_id, transfer_account_id
          )
          VALUES (?, NULL, ?, ?, ?, ?, ?, 'Starting Balance', '', ?, 'Starting Balances', 1, NULL, NULL)
          `,
        )
        .run(txId, periodId, startEnv?.id ?? null, accountId, name, startingDate, startingBalance);

      return txId;
    })();

    const account = this.getAccountsSummary().find((a) => a.id === accountId)!;
    const startingTransaction = startingTxId
      ? (this.getTransactionByIdInternal(startingTxId) ?? null)
      : null;

    return { account, startingTransaction };
  }

  updateAccount(accountId: string, input: UpdateAccountInput): AccountSummary {
    const existing = this.getOpenAccountInternal(accountId);
    if (!existing.is_manual) {
      throw new ValidationError('Only manual accounts can be renamed here.');
    }

    const name = input.name !== undefined ? assertNonEmptyName(input.name, 'name') : existing.name;
    const duplicate = this.db
      .prepare(
        'SELECT id FROM accounts WHERE closed = 0 AND id <> ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))',
      )
      .get(existing.id, name) as { id: string } | undefined;
    if (duplicate) {
      throw new ValidationError(`An account named "${name}" already exists.`);
    }

    this.db.transaction(() => {
      this.db.prepare('UPDATE accounts SET name = ? WHERE id = ?').run(name, existing.id);
      this.db
        .prepare('UPDATE transactions SET account_name = ? WHERE account_id = ?')
        .run(name, existing.id);

      // Update auto-generated transfer payees pointing to this account
      if (name !== existing.name) {
        this.db
          .prepare(
            'UPDATE transactions SET payee = ? WHERE transfer_account_id = ? AND is_manual = 1 AND payee = ?',
          )
          .run(`Transfer to ${name}`, existing.id, `Transfer to ${existing.name}`);
        this.db
          .prepare(
            'UPDATE transactions SET payee = ? WHERE transfer_account_id = ? AND is_manual = 1 AND payee = ?',
          )
          .run(`Transfer from ${name}`, existing.id, `Transfer from ${existing.name}`);
      }
    })();

    return this.getAccountsSummary().find((a) => a.id === existing.id)!;
  }

  deleteAccount(accountId: string): void {
    const existing = this.getOpenAccountInternal(accountId);
    if (!existing.is_manual) {
      throw new ValidationError('Only manual accounts can be deleted.');
    }

    this.db.transaction(() => {
      const acctTxs = this.db
        .prepare('SELECT id, transfer_id FROM transactions WHERE account_id = ?')
        .all(existing.id) as Array<{ id: string; transfer_id: string | null }>;

      const unlinkStmt = this.db.prepare(
        'UPDATE transactions SET transfer_id = NULL, transfer_account_id = NULL WHERE id = ?',
      );
      const deleteTxStmt = this.db.prepare('DELETE FROM transactions WHERE id = ?');

      for (const tx of acctTxs) {
        if (!tx.transfer_id) continue;
        const other = this.getTransactionByIdInternal(tx.transfer_id);
        if (!other || other.account_id === existing.id) continue;
        if (other.is_manual) {
          deleteTxStmt.run(other.id);
        } else {
          unlinkStmt.run(other.id);
        }
      }

      this.db.prepare('DELETE FROM transactions WHERE account_id = ?').run(existing.id);
      this.db
        .prepare(
          'UPDATE transactions SET transfer_id = NULL, transfer_account_id = NULL WHERE transfer_account_id = ?',
        )
        .run(existing.id);
      this.db.prepare('DELETE FROM accounts WHERE id = ?').run(existing.id);
    })();
  }

  getAccountInfo(periodStartDate?: string): AccountInfo {
    const total = this.db
      .prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM transactions')
      .get() as { total: number };

    let opening = 0;
    if (periodStartDate) {
      const row = this.db
        .prepare('SELECT COALESCE(SUM(amount), 0) AS total FROM transactions WHERE date < ?')
        .get(periodStartDate) as { total: number };
      opening = row.total;
    }

    return {
      name: this.getMeta('account_name'),
      balance: total.total,
      opening_balance: opening,
      last_synced_at: this.getMeta('last_synced_at'),
    };
  }

  listPeriods(): { periods: Period[]; activePeriodId: number | null; currentMonthKey: string } {
    const periods = this.db
      .prepare(
        'SELECT id, name, period_key, start_date, end_date, allocated_income FROM periods ORDER BY start_date DESC, id DESC',
      )
      .all() as Period[];

    const today = formatIsoDateLocal(new Date());
    const currentMonthKey = paycheckMonthKeyForDate(today);
    const current =
      periods.find((p) => p.start_date <= today && today <= p.end_date) ??
      periods.find((p) => p.period_key === currentMonthKey);
    const activePeriodId = current?.id ?? periods[0]?.id ?? null;

    return { periods, activePeriodId, currentMonthKey };
  }

  getPeriod(id: number): Period {
    const period = this.db
      .prepare(
        'SELECT id, name, period_key, start_date, end_date, allocated_income FROM periods WHERE id = ?',
      )
      .get(id) as Period | undefined;

    if (!period) {
      throw new NotFoundError(`Period ${id} not found.`);
    }
    return period;
  }

  ensurePeriodForMonth(monthKey: string): Period {
    if (!MONTH_KEY_RE.test(monthKey)) {
      throw new ValidationError('monthKey must be in YYYY-MM format.');
    }

    const byKey = this.db
      .prepare(
        'SELECT id, name, period_key, start_date, end_date, allocated_income FROM periods WHERE period_key = ?',
      )
      .get(monthKey) as Period | undefined;
    if (byKey) return byKey;

    const defaults = this.computeLinkedDefaultsForMonthKeyInternal(monthKey);
    const midpoint = `${monthKey}-10`;
    const byDate = this.db
      .prepare(
        `
        SELECT id, name, period_key, start_date, end_date, allocated_income
        FROM periods
        WHERE start_date <= ? AND ? <= end_date
        ORDER BY start_date DESC, id DESC
        LIMIT 1
        `,
      )
      .get(midpoint, midpoint) as Period | undefined;

    if (byDate) {
      if (!byDate.period_key) {
        this.db.prepare('UPDATE periods SET period_key = ? WHERE id = ?').run(monthKey, byDate.id);
        return { ...byDate, period_key: monthKey };
      }
      return byDate;
    }

    const createdId = this.db.transaction(() => {
      const result = this.db
        .prepare(
          'INSERT INTO periods (name, period_key, start_date, end_date, allocated_income) VALUES (?, ?, ?, ?, 0)',
        )
        .run(defaults.name, defaults.period_key, defaults.start_date, defaults.end_date);

      const newPeriodId = Number(result.lastInsertRowid);

      // Copy category structure with assigned_amount = 0 (like Actual Budget: new months start at 0 budgeted while positive balances roll over)
      const nearest = this.db
        .prepare(
          `
          SELECT id
          FROM periods
          WHERE id <> ?
          ORDER BY ABS(julianday(start_date) - julianday(?)) ASC, start_date DESC
          LIMIT 1
          `,
        )
        .get(newPeriodId, defaults.start_date) as { id: number } | undefined;

      let seeded = 0;
      if (nearest) {
        const sourceEnvelopes = this.db
          .prepare(
            'SELECT name, category_key, group_name, sort_order, is_income FROM envelopes WHERE period_id = ? ORDER BY sort_order ASC, id ASC',
          )
          .all(nearest.id) as Array<{
          name: string;
          category_key: string;
          group_name: string;
          sort_order: number;
          is_income: number;
        }>;
        const insertEnv = this.db.prepare(
          'INSERT INTO envelopes (period_id, name, category_key, group_name, sort_order, is_income, assigned_amount) VALUES (?, ?, ?, ?, ?, ?, 0)',
        );
        for (const env of sourceEnvelopes) {
          insertEnv.run(
            newPeriodId,
            env.name,
            env.category_key || normalizeNameKey(env.name),
            env.group_name,
            env.sort_order,
            env.is_income,
          );
          seeded += 1;
        }
      }

      if (seeded === 0) {
        this.seedMissingEnvelopesFromActualInternal(newPeriodId, false);
      }

      this.reconcileTransactionPeriodsInternal();
      this.autoCategorizePeriodTransactionsInternal(newPeriodId);

      return newPeriodId;
    })();

    return this.getPeriod(createdId);
  }

  ensurePeriodsForAllTransactions(): Period[] {
    const unmatchedDates = this.db
      .prepare('SELECT DISTINCT date FROM transactions WHERE period_id IS NULL ORDER BY date ASC')
      .all() as Array<{ date: string }>;

    const keys = new Set<string>();
    for (const row of unmatchedDates) {
      if (ISO_DATE_RE.test(row.date)) {
        keys.add(paycheckMonthKeyForDate(row.date));
      }
    }

    const created: Period[] = [];
    for (const key of [...keys].sort()) {
      created.push(this.ensurePeriodForMonth(key));
    }
    return created;
  }

  previewCopyPreviousPeriodBudget(periodId: number): CopyPreviousBudgetPreview {
    const target = this.getPeriod(periodId);
    const prev = this.findAdjacentPeriodInternal(target, 'prev');
    if (!prev) {
      throw new NotFoundError('No previous period found to copy budgeted amounts from.');
    }

    const prevEnvs = this.db
      .prepare(
        'SELECT name, category_key, assigned_amount FROM envelopes WHERE period_id = ? AND is_income = 0',
      )
      .all(prev.id) as Array<{ name: string; category_key: string; assigned_amount: number }>;
    const prevMap = new Map(
      prevEnvs.map((e) => [e.category_key || normalizeNameKey(e.name), e.assigned_amount]),
    );

    const targetEnvs = this.db
      .prepare(
        'SELECT id, name, category_key, assigned_amount FROM envelopes WHERE period_id = ? AND is_income = 0',
      )
      .all(periodId) as Array<{
      id: number;
      name: string;
      category_key: string;
      assigned_amount: number;
    }>;

    const items: CopyPreviousBudgetPreviewItem[] = [];
    let totalCurrent = 0;
    let totalProposed = 0;
    let changedCount = 0;

    for (const env of targetEnvs) {
      totalCurrent += env.assigned_amount;
      const key = env.category_key || normalizeNameKey(env.name);
      const prevAmt = prevMap.get(key);
      if (prevAmt !== undefined) {
        const changed = prevAmt !== env.assigned_amount;
        if (changed) changedCount += 1;
        totalProposed += prevAmt;
        items.push({
          envelope_id: env.id,
          current_amount: env.assigned_amount,
          previous_amount: prevAmt,
          changed,
        });
      } else {
        totalProposed += env.assigned_amount;
      }
    }

    return {
      previous_period: {
        id: prev.id,
        name: prev.name,
        start_date: prev.start_date,
        end_date: prev.end_date,
      },
      items,
      total_current: totalCurrent,
      total_proposed: totalProposed,
      changed_count: changedCount,
      matched_count: items.length,
    };
  }

  copyPreviousPeriodBudget(periodId: number): { updatedCount: number } {
    const target = this.getPeriod(periodId);
    const prev = this.findAdjacentPeriodInternal(target, 'prev');
    if (!prev) {
      throw new NotFoundError('No previous period found to copy budgeted amounts from.');
    }

    return this.db.transaction(() => {
      const prevEnvs = this.db
        .prepare(
          'SELECT name, category_key, assigned_amount FROM envelopes WHERE period_id = ? AND is_income = 0',
        )
        .all(prev.id) as Array<{ name: string; category_key: string; assigned_amount: number }>;
      const prevMap = new Map(
        prevEnvs.map((e) => [e.category_key || normalizeNameKey(e.name), e.assigned_amount]),
      );

      const targetEnvs = this.db
        .prepare('SELECT id, name, category_key FROM envelopes WHERE period_id = ? AND is_income = 0')
        .all(periodId) as Array<{ id: number; name: string; category_key: string }>;

      const updateStmt = this.db.prepare('UPDATE envelopes SET assigned_amount = ? WHERE id = ?');
      let updatedCount = 0;

      for (const env of targetEnvs) {
        const key = env.category_key || normalizeNameKey(env.name);
        const amt = prevMap.get(key);
        if (amt !== undefined) {
          updateStmt.run(amt, env.id);
          updatedCount += 1;
        }
      }

      return { updatedCount };
    })();
  }

  getPeriodDashboard(periodId: number): PeriodDashboard {
    const targetPeriod = this.getPeriod(periodId);

    // Walk all periods chronologically up to targetPeriod to compute exact Actual-style envelope rollover
    const allPeriods = this.db
      .prepare(
        'SELECT id, name, period_key, start_date, end_date, allocated_income FROM periods ORDER BY start_date ASC, id ASC',
      )
      .all() as Period[];

    const envAggRows = this.db
      .prepare(
        `
        SELECT
          e.id,
          e.period_id,
          e.name,
          e.category_key,
          e.group_name,
          e.sort_order,
          e.is_income,
          e.assigned_amount,
          COALESCE(SUM(t.amount), 0) AS tx_sum,
          COALESCE(SUM(CASE WHEN t.amount < 0 THEN -t.amount ELSE 0 END), 0) AS outflow_amount,
          COALESCE(SUM(CASE WHEN t.amount > 0 THEN t.amount ELSE 0 END), 0) AS inflow_amount,
          COUNT(t.id) AS transaction_count
        FROM envelopes e
        LEFT JOIN transactions t
          ON t.envelope_id = e.id AND t.period_id = e.period_id
        GROUP BY e.id
        ORDER BY e.is_income ASC, e.sort_order ASC, e.id ASC
        `,
      )
      .all() as Array<
      Envelope & {
        tx_sum: number;
        outflow_amount: number;
        inflow_amount: number;
        transaction_count: number;
      }
    >;

    const envsByPeriod = new Map<number, typeof envAggRows>();
    for (const row of envAggRows) {
      const list = envsByPeriod.get(row.period_id);
      if (list) list.push(row);
      else envsByPeriod.set(row.period_id, [row]);
    }

    let prevToBudget = 0;
    let prevOverspentTotal = 0;
    let prevCategoryBalances = new Map<string, number>();

    let targetEnvelopes: EnvelopeWithStats[] = [];
    let targetSummary: PeriodSummary | null = null;

    for (const p of allPeriods) {
      const pEnvs = envsByPeriod.get(p.id) ?? [];
      const fromLastMonth = prevToBudget;
      const overspentLastMonth = prevOverspentTotal;

      let totalAssigned = 0;
      let totalSpent = 0;
      let totalRemaining = 0;
      let categorizedIncome = 0;
      let nextOverspentTotal = 0;

      // Carry forward positive balances for any category not explicitly present in period p
      const nextCategoryBalances = new Map<string, number>();
      for (const [k, v] of prevCategoryBalances.entries()) {
        if (v > 0) nextCategoryBalances.set(k, v);
      }

      const computedEnvs: EnvelopeWithStats[] = [];

      for (const env of pEnvs) {
        if (env.is_income) {
          const receivedAmount = env.tx_sum;
          categorizedIncome += receivedAmount;
          computedEnvs.push({
            id: env.id,
            period_id: env.period_id,
            name: env.name,
            category_key: env.category_key || normalizeNameKey(env.name),
            group_name: env.group_name || 'Income',
            sort_order: env.sort_order,
            is_income: 1,
            assigned_amount: 0,
            carryover_in: 0,
            spent_amount: 0,
            outflow_amount: env.outflow_amount,
            inflow_amount: env.inflow_amount,
            received_amount: receivedAmount,
            remaining_amount: receivedAmount,
            transaction_count: env.transaction_count,
          });
        } else {
          const key = env.category_key || normalizeNameKey(env.name);
          const carryoverIn = Math.max(0, prevCategoryBalances.get(key) ?? 0);
          const spentAmount = -env.tx_sum;
          const remainingAmount = carryoverIn + env.assigned_amount - spentAmount;

          totalAssigned += env.assigned_amount;
          totalSpent += spentAmount;
          totalRemaining += remainingAmount;

          if (remainingAmount < 0) {
            nextOverspentTotal += remainingAmount;
            nextCategoryBalances.set(key, 0);
          } else {
            nextCategoryBalances.set(key, remainingAmount);
          }

          computedEnvs.push({
            id: env.id,
            period_id: env.period_id,
            name: env.name,
            category_key: key,
            group_name: env.group_name,
            sort_order: env.sort_order,
            is_income: 0,
            assigned_amount: env.assigned_amount,
            carryover_in: carryoverIn,
            spent_amount: spentAmount,
            outflow_amount: env.outflow_amount,
            inflow_amount: env.inflow_amount,
            received_amount: 0,
            remaining_amount: remainingAmount,
            transaction_count: env.transaction_count,
          });
        }
      }

      const manualIncome = p.allocated_income;
      const periodIncome = categorizedIncome + manualIncome;
      const availableFunds = fromLastMonth + periodIncome + overspentLastMonth;
      const toBudget = availableFunds - totalAssigned;

      if (p.id === targetPeriod.id) {
        targetEnvelopes = computedEnvs;
        targetSummary = {
          from_last_month: fromLastMonth,
          categorized_income: categorizedIncome,
          manual_income: manualIncome,
          allocated_income: periodIncome,
          overspent_last_month: overspentLastMonth,
          available_funds: availableFunds,
          total_assigned: totalAssigned,
          unallocated_income: toBudget,
          total_spent: totalSpent,
          total_remaining: totalRemaining,
          uncategorized_count: 0,
          uncategorized_net: 0,
          period_inflows: 0,
        };
        break;
      }

      prevToBudget = toBudget;
      prevOverspentTotal = nextOverspentTotal;
      prevCategoryBalances = nextCategoryBalances;
    }

    const transactions = this.db
      .prepare(
        `
        SELECT id, imported_id, period_id, envelope_id, account_id, account_name, date, payee, notes, amount, actual_category, is_manual, transfer_id, transfer_account_id
        FROM transactions
        WHERE period_id = ?
        ORDER BY date DESC, id DESC
        `,
      )
      .all(periodId) as Transaction[];

    let uncategorizedCount = 0;
    let uncategorizedNet = 0;
    let periodInflows = 0;
    const dailyActivity: Record<string, DayActivity> = {};
    for (const tx of transactions) {
      const isTransfer = tx.transfer_id !== null || tx.transfer_account_id !== null;
      if (tx.amount > 0 && !isTransfer) {
        periodInflows += tx.amount;
      }
      if (tx.envelope_id === null && !isTransfer) {
        uncategorizedCount += 1;
        uncategorizedNet += tx.amount;
      }
      const existingDay = dailyActivity[tx.date];
      if (existingDay) {
        existingDay.count += 1;
        existingDay.net += tx.amount;
      } else {
        dailyActivity[tx.date] = { count: 1, net: tx.amount };
      }
    }

    const summary: PeriodSummary = {
      ...(targetSummary ?? {
        from_last_month: 0,
        categorized_income: 0,
        manual_income: targetPeriod.allocated_income,
        allocated_income: targetPeriod.allocated_income,
        overspent_last_month: 0,
        available_funds: targetPeriod.allocated_income,
        total_assigned: 0,
        unallocated_income: targetPeriod.allocated_income,
        total_spent: 0,
        total_remaining: 0,
        uncategorized_count: 0,
        uncategorized_net: 0,
        period_inflows: 0,
      }),
      uncategorized_count: uncategorizedCount,
      uncategorized_net: uncategorizedNet,
      period_inflows: periodInflows,
    };

    const monthKey = targetPeriod.period_key ?? paycheckMonthKeyForDate(targetPeriod.end_date);

    return {
      period: targetPeriod,
      month_key: monthKey,
      summary,
      envelopes: targetEnvelopes,
      transactions,
      daily_activity: dailyActivity,
      cachedActualCategoryCount: this.getCachedActualCategoryCount(),
      account: this.getAccountInfo(targetPeriod.start_date),
      accounts: this.getAccountsSummary(targetPeriod.start_date),
    };
  }

  createPeriod(input: CreatePeriodInput): Period {
    const name = assertNonEmptyName(input.name, 'name');
    const startDate = assertIsoDate(input.start_date, 'start_date');
    const endDate = assertIsoDate(input.end_date, 'end_date');
    if (startDate > endDate) {
      throw new ValidationError('start_date must be on or before end_date.');
    }
    const allocatedIncome = assertNonNegativeCents(input.allocated_income, 'allocated_income');
    const periodKey =
      input.period_key && MONTH_KEY_RE.test(input.period_key) ? input.period_key : null;

    const createdId = this.db.transaction(() => {
      const result = this.db
        .prepare(
          'INSERT INTO periods (name, period_key, start_date, end_date, allocated_income) VALUES (?, ?, ?, ?, ?)',
        )
        .run(name, periodKey, startDate, endDate, allocatedIncome);

      const newPeriodId = Number(result.lastInsertRowid);

      if (input.copyFromPeriodId) {
        const sourceEnvelopes = this.db
          .prepare(
            'SELECT name, category_key, group_name, sort_order, is_income, assigned_amount FROM envelopes WHERE period_id = ? ORDER BY sort_order ASC, id ASC',
          )
          .all(input.copyFromPeriodId) as Array<{
          name: string;
          category_key: string;
          group_name: string;
          sort_order: number;
          is_income: number;
          assigned_amount: number;
        }>;

        const insertEnv = this.db.prepare(
          'INSERT INTO envelopes (period_id, name, category_key, group_name, sort_order, is_income, assigned_amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
        );
        for (const env of sourceEnvelopes) {
          insertEnv.run(
            newPeriodId,
            env.name,
            env.category_key || normalizeNameKey(env.name),
            env.group_name,
            env.sort_order,
            env.is_income,
            env.is_income ? 0 : env.assigned_amount,
          );
        }
      } else if (input.preloadFromActual !== false) {
        this.seedMissingEnvelopesFromActualInternal(newPeriodId, true);
      }

      this.reconcileTransactionPeriodsInternal();
      this.autoCategorizePeriodTransactionsInternal(newPeriodId);
      return newPeriodId;
    })();

    return this.getPeriod(createdId);
  }

  updatePeriod(id: number, input: UpdatePeriodInput): UpdatePeriodResult {
    const existing = this.getPeriod(id);

    const name = input.name !== undefined ? assertNonEmptyName(input.name, 'name') : existing.name;
    const startDate =
      input.start_date !== undefined ? assertIsoDate(input.start_date, 'start_date') : existing.start_date;
    const endDate =
      input.end_date !== undefined ? assertIsoDate(input.end_date, 'end_date') : existing.end_date;
    if (startDate > endDate) {
      throw new ValidationError('start_date must be on or before end_date.');
    }
    const allocatedIncome =
      input.allocated_income !== undefined
        ? assertNonNegativeCents(input.allocated_income, 'allocated_income')
        : existing.allocated_income;

    const startChanged = startDate !== existing.start_date;
    const endChanged = endDate !== existing.end_date;
    const datesChanged = startChanged || endChanged;
    const linkAdjacent = input.linkAdjacent !== false;

    const adjustedNeighborIds = this.db.transaction(() => {
      const touchedNeighborIds: number[] = [];

      if (linkAdjacent && endChanged) {
        const nextPeriod = this.findAdjacentPeriodInternal(existing, 'next');
        if (nextPeriod && nextPeriod.id !== id) {
          const nextStart = addDaysIso(endDate, 1);
          if (nextStart > nextPeriod.end_date) {
            throw new ValidationError(
              `End date (${endDate}) would push ${nextPeriod.name}'s start date past its end date (${nextPeriod.end_date}).`,
            );
          }
          if (nextStart !== nextPeriod.start_date) {
            this.db
              .prepare('UPDATE periods SET start_date = ? WHERE id = ?')
              .run(nextStart, nextPeriod.id);
            touchedNeighborIds.push(nextPeriod.id);
          }
        }
      }

      if (linkAdjacent && startChanged) {
        const prevPeriod = this.findAdjacentPeriodInternal(existing, 'prev');
        if (prevPeriod && prevPeriod.id !== id) {
          const prevEnd = addDaysIso(startDate, -1);
          if (prevEnd < prevPeriod.start_date) {
            throw new ValidationError(
              `Start date (${startDate}) would push ${prevPeriod.name}'s end date before its start date (${prevPeriod.start_date}).`,
            );
          }
          if (prevEnd !== prevPeriod.end_date) {
            this.db
              .prepare('UPDATE periods SET end_date = ? WHERE id = ?')
              .run(prevEnd, prevPeriod.id);
            touchedNeighborIds.push(prevPeriod.id);
          }
        }
      }

      this.db
        .prepare(
          'UPDATE periods SET name = ?, start_date = ?, end_date = ?, allocated_income = ? WHERE id = ?',
        )
        .run(name, startDate, endDate, allocatedIncome, id);

      if (datesChanged) {
        this.reconcileTransactionPeriodsInternal();
        this.autoCategorizePeriodTransactionsInternal(id);
        for (const nid of touchedNeighborIds) {
          this.autoCategorizePeriodTransactionsInternal(nid);
        }
      }

      return touchedNeighborIds;
    })();

    return {
      period: this.getPeriod(id),
      adjustedNeighbors: adjustedNeighborIds.map((nid) => this.getPeriod(nid)),
    };
  }

  deletePeriod(id: number): void {
    this.getPeriod(id);
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM periods WHERE id = ?').run(id);
      this.reconcileTransactionPeriodsInternal();
    })();
  }

  createEnvelope(periodId: number, input: CreateEnvelopeInput): Envelope {
    this.getPeriod(periodId);
    const name = assertNonEmptyName(input.name, 'name');
    const isIncome = input.is_income ? 1 : 0;
    const assignedAmount = isIncome ? 0 : assertNonNegativeCents(input.assigned_amount, 'assigned_amount');
    const groupName =
      typeof input.group_name === 'string' && input.group_name.trim()
        ? input.group_name.trim()
        : isIncome
          ? 'Income'
          : '';
    const categoryKey = normalizeNameKey(name);

    const maxSort = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM envelopes WHERE period_id = ?')
      .get(periodId) as { max_sort: number };

    const result = this.db
      .prepare(
        'INSERT INTO envelopes (period_id, name, category_key, group_name, sort_order, is_income, assigned_amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(periodId, name, categoryKey, groupName, maxSort.max_sort + 1, isIncome, assignedAmount);

    return this.db
      .prepare(
        'SELECT id, period_id, name, category_key, group_name, sort_order, is_income, assigned_amount FROM envelopes WHERE id = ?',
      )
      .get(Number(result.lastInsertRowid)) as Envelope;
  }

  updateEnvelope(envelopeId: number, input: UpdateEnvelopeInput): Envelope {
    const existing = this.db
      .prepare(
        'SELECT id, period_id, name, category_key, group_name, sort_order, is_income, assigned_amount FROM envelopes WHERE id = ?',
      )
      .get(envelopeId) as Envelope | undefined;

    if (!existing) {
      throw new NotFoundError(`Envelope ${envelopeId} not found.`);
    }

    const name = input.name !== undefined ? assertNonEmptyName(input.name, 'name') : existing.name;
    const assignedAmount = existing.is_income
      ? 0
      : input.assigned_amount !== undefined
        ? assertNonNegativeCents(input.assigned_amount, 'assigned_amount')
        : existing.assigned_amount;
    const groupName =
      input.group_name !== undefined
        ? (typeof input.group_name === 'string' ? input.group_name.trim() : '')
        : existing.group_name;

    const stableKey = existing.category_key || normalizeNameKey(existing.name);
    const metaChanged = name !== existing.name || groupName !== existing.group_name;

    this.db.transaction(() => {
      this.db
        .prepare(
          'UPDATE envelopes SET name = ?, category_key = ?, group_name = ?, assigned_amount = ? WHERE id = ?',
        )
        .run(name, stableKey, groupName, assignedAmount, envelopeId);

      // Propagate rename / group move forward to all future periods (leaving past periods untouched)
      if (metaChanged) {
        const currentPeriod = this.getPeriod(existing.period_id);
        this.db
          .prepare(
            `
            UPDATE envelopes
            SET name = ?, group_name = ?, category_key = ?
            WHERE period_id IN (
              SELECT id FROM periods WHERE start_date > ?
            )
            AND (
              category_key = ?
              OR LOWER(TRIM(name)) = LOWER(TRIM(?))
            )
            `,
          )
          .run(name, groupName, stableKey, currentPeriod.start_date, stableKey, existing.name);
      }
    })();

    return {
      ...existing,
      name,
      category_key: stableKey,
      group_name: groupName,
      assigned_amount: assignedAmount,
    };
  }

  deleteEnvelope(envelopeId: number): void {
    const existing = this.db
      .prepare('SELECT id FROM envelopes WHERE id = ?')
      .get(envelopeId) as { id: number } | undefined;

    if (!existing) {
      throw new NotFoundError(`Envelope ${envelopeId} not found.`);
    }

    this.db.prepare('DELETE FROM envelopes WHERE id = ?').run(envelopeId);
  }

  categorizeTransaction(transactionId: string, envelopeId: number | null): Transaction {
    return this.updateTransaction(transactionId, {
      envelope_id: envelopeId,
      transfer_account_id: null,
    }).transaction;
  }

  private resolveEnvelopeIdForPeriodInternal(
    envelopeId: number | null,
    targetPeriodId: number | null,
    allowCrossPeriodNameMatch = false,
  ): number | null {
    if (envelopeId === null) return null;
    if (!Number.isInteger(envelopeId)) {
      throw new ValidationError('envelope_id must be an integer or null.');
    }
    const env = this.db
      .prepare('SELECT id, period_id, name, category_key FROM envelopes WHERE id = ?')
      .get(envelopeId) as
      | { id: number; period_id: number; name: string; category_key: string }
      | undefined;

    if (!env) {
      throw new NotFoundError(`Envelope ${envelopeId} not found.`);
    }
    if (env.period_id === targetPeriodId) {
      return env.id;
    }
    if (allowCrossPeriodNameMatch && targetPeriodId !== null) {
      const matched = this.db
        .prepare(
          `
          SELECT id FROM envelopes
          WHERE period_id = ?
            AND (category_key = ? OR LOWER(TRIM(name)) = LOWER(TRIM(?)))
          LIMIT 1
          `,
        )
        .get(targetPeriodId, env.category_key || normalizeNameKey(env.name), env.name) as
        | { id: number }
        | undefined;
      if (matched) return matched.id;
    }
    throw new ValidationError("Envelope does not belong to the transaction's period.");
  }

  createTransaction(input: CreateTransactionInput): {
    transaction: Transaction;
    counterpart: Transaction | null;
  } {
    const sourceAccount = this.getOpenAccountInternal(input.account_id);
    const date = assertIsoDate(input.date, 'date');
    const amount = assertNonZeroCents(input.amount, 'amount');
    const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
    const rawTransferAcct =
      typeof input.transfer_account_id === 'string' && input.transfer_account_id.trim()
        ? input.transfer_account_id.trim()
        : null;

    if (rawTransferAcct) {
      const targetAccount = this.getOpenAccountInternal(rawTransferAcct);
      if (targetAccount.id === sourceAccount.id) {
        throw new ValidationError('Transfer destination must be a different account.');
      }

      const sourcePayee =
        typeof input.payee === 'string' && input.payee.trim()
          ? input.payee.trim()
          : amount < 0
            ? `Transfer to ${targetAccount.name}`
            : `Transfer from ${targetAccount.name}`;
      const targetPayee =
        amount < 0
          ? `Transfer from ${sourceAccount.name}`
          : `Transfer to ${sourceAccount.name}`;

      const tx1Id = `manual-tx-${crypto.randomUUID()}`;
      const tx2Id = `manual-tx-${crypto.randomUUID()}`;

      this.db.transaction(() => {
        const periodId = this.ensurePeriodIdForDateInternal(date);
        const insertStmt = this.db.prepare(
          `
          INSERT INTO transactions (
            id, imported_id, period_id, envelope_id, account_id, account_name,
            date, payee, notes, amount, actual_category, is_manual, transfer_id, transfer_account_id
          )
          VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)
          `,
        );

        insertStmt.run(
          tx1Id,
          periodId,
          sourceAccount.id,
          sourceAccount.name,
          date,
          sourcePayee,
          notes,
          amount,
          tx2Id,
          targetAccount.id,
        );
        insertStmt.run(
          tx2Id,
          periodId,
          targetAccount.id,
          targetAccount.name,
          date,
          targetPayee,
          notes,
          -amount,
          tx1Id,
          sourceAccount.id,
        );
      })();

      return {
        transaction: this.getTransactionByIdInternal(tx1Id)!,
        counterpart: this.getTransactionByIdInternal(tx2Id)!,
      };
    }

    const payee = assertNonEmptyName(input.payee, 'payee');
    const txId = `manual-tx-${crypto.randomUUID()}`;

    this.db.transaction(() => {
      const periodId = this.ensurePeriodIdForDateInternal(date);
      const envelopeId =
        input.envelope_id !== undefined && input.envelope_id !== null
          ? this.resolveEnvelopeIdForPeriodInternal(input.envelope_id, periodId, true)
          : null;

      this.db
        .prepare(
          `
          INSERT INTO transactions (
            id, imported_id, period_id, envelope_id, account_id, account_name,
            date, payee, notes, amount, actual_category, is_manual, transfer_id, transfer_account_id
          )
          VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, NULL, NULL)
          `,
        )
        .run(txId, periodId, envelopeId, sourceAccount.id, sourceAccount.name, date, payee, notes, amount);
    })();

    return {
      transaction: this.getTransactionByIdInternal(txId)!,
      counterpart: null,
    };
  }

  updateTransaction(
    transactionId: string,
    input: UpdateTransactionInput,
  ): { transaction: Transaction; counterpart: Transaction | null } {
    const tx = this.getTransactionByIdInternal(transactionId);
    if (!tx) {
      throw new NotFoundError(`Transaction "${transactionId}" not found.`);
    }

    const hasManualFieldEdit =
      input.account_id !== undefined ||
      input.date !== undefined ||
      input.payee !== undefined ||
      input.notes !== undefined ||
      input.amount !== undefined;

    if (!tx.is_manual && hasManualFieldEdit) {
      throw new ValidationError(
        'Synced bank transactions cannot have their account, date, payee, notes, or amount edited.',
      );
    }

    const hasTransferKey = 'transfer_account_id' in input;
    const hasEnvelopeKey = 'envelope_id' in input;

    const requestedTransferAcct =
      typeof input.transfer_account_id === 'string' && input.transfer_account_id.trim()
        ? input.transfer_account_id.trim()
        : null;

    if (requestedTransferAcct && hasEnvelopeKey && input.envelope_id !== null) {
      throw new ValidationError('A transfer transaction cannot also have a budget category.');
    }

    const existingOther = tx.transfer_id
      ? (this.getTransactionByIdInternal(tx.transfer_id) ?? null)
      : null;

    // If this is a manual mirror of a synced transfer, disallow changing date/amount/account directly so both legs stay in sync
    if (
      tx.is_manual &&
      existingOther &&
      !existingOther.is_manual &&
      (input.date !== undefined || input.amount !== undefined || input.account_id !== undefined)
    ) {
      const dateDiff = input.date !== undefined && input.date !== tx.date;
      const amtDiff = input.amount !== undefined && input.amount !== tx.amount;
      const acctDiff = input.account_id !== undefined && input.account_id !== tx.account_id;
      if (dateDiff || amtDiff || acctDiff) {
        throw new ValidationError(
          'This transfer leg is linked to a synced bank transaction. Delete it to unlink instead of changing its amount, date, or account.',
        );
      }
    }

    let finalCounterpartId: string | null = tx.transfer_id;

    this.db.transaction(() => {
      const nextAccount =
        input.account_id !== undefined && input.account_id !== tx.account_id
          ? this.getOpenAccountInternal(input.account_id)
          : tx.account_id
            ? this.getOpenAccountInternal(tx.account_id)
            : null;
      const nextAccountId = nextAccount?.id ?? tx.account_id;
      const nextAccountName = nextAccount?.name ?? tx.account_name;

      const nextDate = input.date !== undefined ? assertIsoDate(input.date, 'date') : tx.date;
      const dateChanged = nextDate !== tx.date;
      const nextPeriodId =
        dateChanged || tx.period_id === null
          ? this.ensurePeriodIdForDateInternal(nextDate)
          : tx.period_id;

      const nextAmount =
        input.amount !== undefined ? assertNonZeroCents(input.amount, 'amount') : tx.amount;
      const nextNotes =
        input.notes !== undefined
          ? typeof input.notes === 'string'
            ? input.notes.trim()
            : ''
          : tx.notes;
      const nextPayee =
        input.payee !== undefined ? assertNonEmptyName(input.payee, 'payee') : tx.payee;

      // Determine final transfer state
      const turningIntoTransfer = requestedTransferAcct !== null;
      const clearingTransfer =
        (hasTransferKey && requestedTransferAcct === null) ||
        (!hasTransferKey && hasEnvelopeKey && tx.transfer_id !== null);

      if (turningIntoTransfer) {
        const targetAccount = this.getOpenAccountInternal(requestedTransferAcct);
        if (!nextAccountId) {
          throw new ValidationError('Transaction must belong to an account to make a transfer.');
        }
        if (targetAccount.id === nextAccountId) {
          throw new ValidationError('Transfer destination must be a different account.');
        }

        const sourceName = nextAccountName || 'Account';
        const targetPayee =
          nextAmount < 0 ? `Transfer from ${sourceName}` : `Transfer to ${sourceName}`;

        if (existingOther && existingOther.is_manual) {
          // Move/update existing manual counterpart to targetAccount
          this.db
            .prepare(
              `
              UPDATE transactions
              SET period_id = ?, envelope_id = NULL, account_id = ?, account_name = ?,
                  date = ?, payee = ?, notes = ?, amount = ?, transfer_id = ?, transfer_account_id = ?
              WHERE id = ?
              `,
            )
            .run(
              nextPeriodId,
              targetAccount.id,
              targetAccount.name,
              nextDate,
              targetPayee,
              nextNotes,
              -nextAmount,
              tx.id,
              nextAccountId,
              existingOther.id,
            );
          finalCounterpartId = existingOther.id;
        } else {
          // If linked to a synced tx previously, unlink it first (never delete a synced tx)
          if (existingOther && !existingOther.is_manual) {
            this.db
              .prepare(
                'UPDATE transactions SET transfer_id = NULL, transfer_account_id = NULL WHERE id = ?',
              )
              .run(existingOther.id);
          }

          const newCounterpartId = `manual-tx-${crypto.randomUUID()}`;
          this.db
            .prepare(
              `
              INSERT INTO transactions (
                id, imported_id, period_id, envelope_id, account_id, account_name,
                date, payee, notes, amount, actual_category, is_manual, transfer_id, transfer_account_id
              )
              VALUES (?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)
              `,
            )
            .run(
              newCounterpartId,
              nextPeriodId,
              targetAccount.id,
              targetAccount.name,
              nextDate,
              targetPayee,
              nextNotes,
              -nextAmount,
              tx.id,
              nextAccountId,
            );
          finalCounterpartId = newCounterpartId;
        }

        this.db
          .prepare(
            `
            UPDATE transactions
            SET period_id = ?, envelope_id = NULL, account_id = ?, account_name = ?,
                date = ?, payee = ?, notes = ?, amount = ?, transfer_id = ?, transfer_account_id = ?
            WHERE id = ?
            `,
          )
          .run(
            nextPeriodId,
            nextAccountId,
            nextAccountName,
            nextDate,
            nextPayee,
            nextNotes,
            nextAmount,
            finalCounterpartId,
            targetAccount.id,
            tx.id,
          );
        return;
      }

      if (clearingTransfer) {
        if (existingOther) {
          if (existingOther.is_manual) {
            this.db.prepare('DELETE FROM transactions WHERE id = ?').run(existingOther.id);
          } else {
            this.db
              .prepare(
                'UPDATE transactions SET transfer_id = NULL, transfer_account_id = NULL WHERE id = ?',
              )
              .run(existingOther.id);
          }
        }
        finalCounterpartId = null;

        const nextEnvelopeId = hasEnvelopeKey
          ? this.resolveEnvelopeIdForPeriodInternal(input.envelope_id ?? null, nextPeriodId, dateChanged)
          : null;

        this.db
          .prepare(
            `
            UPDATE transactions
            SET period_id = ?, envelope_id = ?, account_id = ?, account_name = ?,
                date = ?, payee = ?, notes = ?, amount = ?, transfer_id = NULL, transfer_account_id = NULL
            WHERE id = ?
            `,
          )
          .run(
            nextPeriodId,
            nextEnvelopeId,
            nextAccountId,
            nextAccountName,
            nextDate,
            nextPayee,
            nextNotes,
            nextAmount,
            tx.id,
          );
        return;
      }

      // Neither setting nor clearing transfer
      if (tx.transfer_id && existingOther) {
        // Updating manual fields on an existing transfer
        if (existingOther.is_manual) {
          if (nextAccountId === existingOther.account_id) {
            throw new ValidationError('Transfer source and destination must be different accounts.');
          }
          const sourceName = nextAccountName || 'Account';
          const targetPayee =
            nextAmount < 0 ? `Transfer from ${sourceName}` : `Transfer to ${sourceName}`;
          this.db
            .prepare(
              `
              UPDATE transactions
              SET period_id = ?, date = ?, payee = ?, notes = ?, amount = ?, transfer_account_id = ?
              WHERE id = ?
              `,
            )
            .run(nextPeriodId, nextDate, targetPayee, nextNotes, -nextAmount, nextAccountId, existingOther.id);
        }

        this.db
          .prepare(
            `
            UPDATE transactions
            SET period_id = ?, envelope_id = NULL, account_id = ?, account_name = ?,
                date = ?, payee = ?, notes = ?, amount = ?
            WHERE id = ?
            `,
          )
          .run(
            nextPeriodId,
            nextAccountId,
            nextAccountName,
            nextDate,
            nextPayee,
            nextNotes,
            nextAmount,
            tx.id,
          );
        return;
      }

      // Standard non-transfer update
      let nextEnvelopeId: number | null;
      if (hasEnvelopeKey) {
        nextEnvelopeId = this.resolveEnvelopeIdForPeriodInternal(
          input.envelope_id ?? null,
          nextPeriodId,
          dateChanged,
        );
      } else if (dateChanged && tx.envelope_id !== null) {
        try {
          nextEnvelopeId = this.resolveEnvelopeIdForPeriodInternal(tx.envelope_id, nextPeriodId, true);
        } catch {
          nextEnvelopeId = null;
        }
      } else {
        nextEnvelopeId = tx.envelope_id;
      }

      this.db
        .prepare(
          `
          UPDATE transactions
          SET period_id = ?, envelope_id = ?, account_id = ?, account_name = ?,
              date = ?, payee = ?, notes = ?, amount = ?
          WHERE id = ?
          `,
        )
        .run(
          nextPeriodId,
          nextEnvelopeId,
          nextAccountId,
          nextAccountName,
          nextDate,
          nextPayee,
          nextNotes,
          nextAmount,
          tx.id,
        );
    })();

    return {
      transaction: this.getTransactionByIdInternal(tx.id)!,
      counterpart: finalCounterpartId ? (this.getTransactionByIdInternal(finalCounterpartId) ?? null) : null,
    };
  }

  deleteTransaction(transactionId: string): { deletedIds: string[]; unlinkedId: string | null } {
    const tx = this.getTransactionByIdInternal(transactionId);
    if (!tx) {
      throw new NotFoundError(`Transaction "${transactionId}" not found.`);
    }
    if (!tx.is_manual) {
      throw new ValidationError('Synced bank transactions cannot be deleted.');
    }

    const deletedIds: string[] = [tx.id];
    let unlinkedId: string | null = null;

    this.db.transaction(() => {
      if (tx.transfer_id) {
        const other = this.getTransactionByIdInternal(tx.transfer_id);
        if (other && other.id !== tx.id) {
          if (other.is_manual) {
            this.db.prepare('DELETE FROM transactions WHERE id = ?').run(other.id);
            deletedIds.push(other.id);
          } else {
            this.db
              .prepare(
                'UPDATE transactions SET transfer_id = NULL, transfer_account_id = NULL WHERE id = ?',
              )
              .run(other.id);
            unlinkedId = other.id;
          }
        }
      }

      this.db.prepare('DELETE FROM transactions WHERE id = ?').run(tx.id);
    })();

    return { deletedIds, unlinkedId };
  }

  getSyncDateRange(): { startDate: string; endDate: string } {
    const today = formatIsoDateLocal(new Date());

    const bounds = this.db
      .prepare('SELECT MAX(end_date) AS max_end FROM periods')
      .get() as { max_end: string | null };

    const startDate = '2000-01-01';
    const endDate = bounds.max_end && bounds.max_end > today ? bounds.max_end : today;

    return { startDate, endDate };
  }

  importFromActual(
    categories: ActualCategorySummary[],
    records: ActualTransactionRecord[],
    syncedAccounts?: ActualAccountSummary[],
  ): ImportFromActualResult {
    return this.db.transaction(() => {
      // 0. Refresh synced accounts (preserves manual accounts)
      if (syncedAccounts && syncedAccounts.length > 0) {
        const upsertAcct = this.db.prepare(
          `
          INSERT INTO accounts (id, name, offbudget, closed, sort_order, is_manual)
          VALUES (?, ?, ?, ?, ?, 0)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            offbudget = excluded.offbudget,
            closed = excluded.closed,
            sort_order = excluded.sort_order
          `,
        );
        syncedAccounts.forEach((acc, idx) => {
          upsertAcct.run(acc.id, acc.name, acc.offbudget ? 1 : 0, acc.closed ? 1 : 0, idx);
        });
      }

      // 1. Refresh cached Actual categories (including Income categories!)
      if (categories.length > 0) {
        this.db.prepare('DELETE FROM actual_categories').run();
        const insertCat = this.db.prepare(
          `
          INSERT INTO actual_categories (id, name, group_name, is_income, default_assigned, sort_order)
          VALUES (?, ?, ?, ?, ?, ?)
          `,
        );
        for (const cat of categories) {
          insertCat.run(
            cat.id,
            cat.name,
            cat.groupName,
            cat.isIncome ? 1 : 0,
            cat.isIncome ? 0 : cat.budgeted,
            cat.sortOrder,
          );
        }
      }

      // 2. Match & insert/deduplicate transactions
      const periods = this.db
        .prepare('SELECT id, start_date, end_date FROM periods ORDER BY start_date DESC, id DESC')
        .all() as Array<{ id: number; start_date: string; end_date: string }>;

      const matchPeriodId = (date: string): number | null => {
        for (const p of periods) {
          if (p.start_date <= date && date <= p.end_date) {
            return p.id;
          }
        }
        return null;
      };

      const findById = this.db.prepare(
        'SELECT id, period_id, actual_category, account_id FROM transactions WHERE id = ?',
      );
      const findByImportedId = this.db.prepare(
        'SELECT id, period_id, actual_category, account_id FROM transactions WHERE imported_id = ?',
      );
      const updateExistingMeta = this.db.prepare(
        `
        UPDATE transactions
        SET period_id = COALESCE(period_id, ?),
            actual_category = COALESCE(actual_category, ?),
            account_id = COALESCE(account_id, ?),
            account_name = COALESCE(account_name, ?)
        WHERE id = ?
        `,
      );
      const insertTx = this.db.prepare(
        `
        INSERT INTO transactions (id, imported_id, period_id, envelope_id, account_id, account_name, date, payee, notes, amount, actual_category)
        VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)
        `,
      );

      let importedCount = 0;
      let matchedToPeriodCount = 0;

      for (const rec of records) {
        const existingById = findById.get(rec.id) as
          | {
              id: string;
              period_id: number | null;
              actual_category: string | null;
              account_id: string | null;
            }
          | undefined;
        const existing =
          existingById ??
          (rec.imported_id
            ? (findByImportedId.get(rec.imported_id) as
                | {
                    id: string;
                    period_id: number | null;
                    actual_category: string | null;
                    account_id: string | null;
                  }
                | undefined)
            : undefined);

        const periodId = matchPeriodId(rec.date);
        const actualCat = rec.category_name ?? null;

        if (existing) {
          if (
            (existing.period_id === null && periodId !== null) ||
            (existing.actual_category === null && actualCat !== null) ||
            (existing.account_id === null && rec.account_id !== null)
          ) {
            updateExistingMeta.run(periodId, actualCat, rec.account_id, rec.account_name, existing.id);
          }
          continue;
        }

        insertTx.run(
          rec.id,
          rec.imported_id,
          periodId,
          rec.account_id,
          rec.account_name,
          rec.date,
          rec.payee,
          rec.notes,
          rec.amount,
          actualCat,
        );

        importedCount += 1;
        if (periodId !== null) {
          matchedToPeriodCount += 1;
        }
      }

      // 3. Ensure 25th->24th paycheck periods exist for any unmatched transactions
      const unmatchedDates = this.db
        .prepare('SELECT DISTINCT date FROM transactions WHERE period_id IS NULL ORDER BY date ASC')
        .all() as Array<{ date: string }>;

      const missingKeys = new Set<string>();
      for (const row of unmatchedDates) {
        if (ISO_DATE_RE.test(row.date)) {
          missingKeys.add(paycheckMonthKeyForDate(row.date));
        }
      }

      const newlyCreatedPeriodIds: number[] = [];
      for (const key of [...missingKeys].sort()) {
        const existingKey = this.db
          .prepare('SELECT id FROM periods WHERE period_key = ?')
          .get(key) as { id: number } | undefined;
        if (existingKey) continue;

        const defaults = this.computeLinkedDefaultsForMonthKeyInternal(key);
        const res = this.db
          .prepare(
            'INSERT INTO periods (name, period_key, start_date, end_date, allocated_income) VALUES (?, ?, ?, ?, 0)',
          )
          .run(defaults.name, defaults.period_key, defaults.start_date, defaults.end_date);
        newlyCreatedPeriodIds.push(Number(res.lastInsertRowid));
      }

      if (newlyCreatedPeriodIds.length > 0) {
        this.reconcileTransactionPeriodsInternal();
        matchedToPeriodCount = records.filter((rec) => {
          const row = this.db
            .prepare('SELECT period_id FROM transactions WHERE id = ?')
            .get(rec.id) as { period_id: number | null } | undefined;
          return Boolean(row?.period_id);
        }).length;
      }

      // 4. Seed envelopes from Actual for empty periods (and ensure Income categories exist in all periods!), then auto-categorize
      const allPeriods = this.db
        .prepare('SELECT id FROM periods ORDER BY start_date ASC, id ASC')
        .all() as Array<{ id: number }>;

      let envelopesCreatedCount = 0;
      let autoCategorizedCount = 0;
      const countEnvelopes = this.db.prepare(
        'SELECT COUNT(*) AS count FROM envelopes WHERE period_id = ?',
      );

      for (const p of allPeriods) {
        const { count } = countEnvelopes.get(p.id) as { count: number };
        if (count === 0) {
          // Newly auto-created period gets 0 assigned_amount (only first period gets Actual's default_assigned if single-period)
          const useDefaults = allPeriods.length === 1;
          envelopesCreatedCount += this.seedMissingEnvelopesFromActualInternal(p.id, useDefaults);
        } else {
          // Always ensure income categories exist in existing periods so Salary / Starting Balances categorize cleanly
          envelopesCreatedCount += this.seedMissingIncomeCategoriesInternal(p.id);
        }
        autoCategorizedCount += this.autoCategorizePeriodTransactionsInternal(p.id);
      }

      return {
        fetchedCount: records.length,
        importedCount,
        matchedToPeriodCount,
        categoriesCachedCount: categories.length,
        envelopesCreatedCount,
        autoCategorizedCount,
      };
    })();
  }

  private seedMissingIncomeCategoriesInternal(periodId: number): number {
    const cached = this.db
      .prepare(
        'SELECT id, name, group_name, is_income, default_assigned, sort_order FROM actual_categories WHERE is_income = 1 ORDER BY sort_order ASC',
      )
      .all() as CachedActualCategory[];

    if (cached.length === 0) return 0;

    const existing = this.db
      .prepare('SELECT id, name, category_key, is_income FROM envelopes WHERE period_id = ?')
      .all(periodId) as Array<{ id: number; name: string; category_key: string; is_income: number }>;

    const existingKeys = new Set<string>();
    for (const e of existing) {
      existingKeys.add(normalizeNameKey(e.name));
      if (e.category_key) existingKeys.add(e.category_key);
    }

    const insertEnv = this.db.prepare(
      'INSERT INTO envelopes (period_id, name, category_key, group_name, sort_order, is_income, assigned_amount) VALUES (?, ?, ?, ?, ?, 1, 0)',
    );

    let created = 0;
    for (const cat of cached) {
      const key = normalizeNameKey(cat.name);
      if (!key || existingKeys.has(key)) continue;
      insertEnv.run(periodId, cat.name, key, cat.group_name || 'Income', cat.sort_order);
      created += 1;
    }
    return created;
  }

  private seedMissingEnvelopesFromActualInternal(
    periodId: number,
    useDefaultAssigned = false,
  ): number {
    const cached = this.db
      .prepare(
        'SELECT id, name, group_name, is_income, default_assigned, sort_order FROM actual_categories ORDER BY is_income ASC, sort_order ASC',
      )
      .all() as CachedActualCategory[];

    if (cached.length === 0) return 0;

    const existing = this.db
      .prepare('SELECT id, name, category_key, group_name, is_income FROM envelopes WHERE period_id = ?')
      .all(periodId) as Array<{
      id: number;
      name: string;
      category_key: string;
      group_name: string;
      is_income: number;
    }>;

    const existingByKey = new Map<string, (typeof existing)[number]>();
    for (const e of existing) {
      existingByKey.set(normalizeNameKey(e.name), e);
      if (e.category_key) existingByKey.set(e.category_key, e);
    }

    const insertEnv = this.db.prepare(
      'INSERT INTO envelopes (period_id, name, category_key, group_name, sort_order, is_income, assigned_amount) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    const backfillGroup = this.db.prepare(
      'UPDATE envelopes SET group_name = ?, sort_order = ?, is_income = ? WHERE id = ?',
    );

    let created = 0;
    for (const cat of cached) {
      const key = normalizeNameKey(cat.name);
      if (!key) continue;

      const match = existingByKey.get(key);
      if (match) {
        if ((!match.group_name && cat.group_name) || match.is_income !== cat.is_income) {
          backfillGroup.run(cat.group_name, cat.sort_order, cat.is_income, match.id);
        }
        continue;
      }

      const assigned =
        !cat.is_income && useDefaultAssigned ? Math.max(0, Math.round(cat.default_assigned)) : 0;

      insertEnv.run(
        periodId,
        cat.name,
        key,
        cat.group_name || (cat.is_income ? 'Income' : ''),
        cat.sort_order,
        cat.is_income,
        assigned,
      );
      existingByKey.set(key, {
        id: -1,
        name: cat.name,
        category_key: key,
        group_name: cat.group_name,
        is_income: cat.is_income,
      });
      created += 1;
    }

    return created;
  }

  private autoCategorizePeriodTransactionsInternal(periodId: number): number {
    const envelopes = this.db
      .prepare('SELECT id, name, category_key FROM envelopes WHERE period_id = ? ORDER BY id ASC')
      .all(periodId) as Array<{ id: number; name: string; category_key: string }>;

    if (envelopes.length === 0) return 0;

    const envByKey = new Map<string, number>();
    for (const env of envelopes) {
      const nameKey = normalizeNameKey(env.name);
      if (!envByKey.has(nameKey)) envByKey.set(nameKey, env.id);
      if (env.category_key && !envByKey.has(env.category_key)) {
        envByKey.set(env.category_key, env.id);
      }
    }

    const uncategorized = this.db
      .prepare(
        `
        SELECT id, actual_category
        FROM transactions
        WHERE period_id = ?
          AND envelope_id IS NULL
          AND actual_category IS NOT NULL
          AND transfer_id IS NULL
          AND transfer_account_id IS NULL
        `,
      )
      .all(periodId) as Array<{ id: string; actual_category: string }>;

    const updateStmt = this.db.prepare('UPDATE transactions SET envelope_id = ? WHERE id = ?');
    let matched = 0;

    for (const tx of uncategorized) {
      const envId = envByKey.get(normalizeNameKey(tx.actual_category));
      if (envId !== undefined) {
        updateStmt.run(envId, tx.id);
        matched += 1;
      }
    }

    return matched;
  }

  private computeLinkedDefaultsForMonthKeyInternal(monthKey: string): {
    period_key: string;
    name: string;
    start_date: string;
    end_date: string;
  } {
    const defaults = defaultPeriodForMonthKey(monthKey);
    let { start_date, end_date } = defaults;

    const prevKey = shiftMonthKey(monthKey, -1);
    const prev = this.db
      .prepare('SELECT end_date FROM periods WHERE period_key = ?')
      .get(prevKey) as { end_date: string } | undefined;
    if (prev) {
      const linkedStart = addDaysIso(prev.end_date, 1);
      if (linkedStart <= end_date) {
        start_date = linkedStart;
      }
    }

    const nextKey = shiftMonthKey(monthKey, 1);
    const next = this.db
      .prepare('SELECT start_date FROM periods WHERE period_key = ?')
      .get(nextKey) as { start_date: string } | undefined;
    if (next) {
      const linkedEnd = addDaysIso(next.start_date, -1);
      if (linkedEnd >= start_date) {
        end_date = linkedEnd;
      }
    }

    return {
      period_key: defaults.period_key,
      name: defaults.name,
      start_date,
      end_date,
    };
  }

  private findAdjacentPeriodInternal(
    period: Period,
    direction: 'prev' | 'next',
  ): Period | undefined {
    if (period.period_key) {
      const neighborKey = shiftMonthKey(period.period_key, direction === 'next' ? 1 : -1);
      const byKey = this.db
        .prepare(
          'SELECT id, name, period_key, start_date, end_date, allocated_income FROM periods WHERE period_key = ?',
        )
        .get(neighborKey) as Period | undefined;
      if (byKey) return byKey;
    }

    if (direction === 'next') {
      const expectedStart = addDaysIso(period.end_date, 1);
      return this.db
        .prepare(
          'SELECT id, name, period_key, start_date, end_date, allocated_income FROM periods WHERE start_date = ? AND id <> ? LIMIT 1',
        )
        .get(expectedStart, period.id) as Period | undefined;
    }

    const expectedEnd = addDaysIso(period.start_date, -1);
    return this.db
      .prepare(
        'SELECT id, name, period_key, start_date, end_date, allocated_income FROM periods WHERE end_date = ? AND id <> ? LIMIT 1',
      )
      .get(expectedEnd, period.id) as Period | undefined;
  }

  private reconcileTransactionPeriodsInternal(): void {
    const periods = this.db
      .prepare('SELECT id, start_date, end_date FROM periods ORDER BY start_date DESC, id DESC')
      .all() as Array<{ id: number; start_date: string; end_date: string }>;

    const matchPeriodId = (date: string): number | null => {
      for (const p of periods) {
        if (p.start_date <= date && date <= p.end_date) {
          return p.id;
        }
      }
      return null;
    };

    const transactions = this.db
      .prepare(
        `
        SELECT t.id, t.date, t.period_id, t.envelope_id, e.name AS envelope_name, e.category_key AS envelope_key
        FROM transactions t
        LEFT JOIN envelopes e ON e.id = t.envelope_id
        `,
      )
      .all() as Array<{
      id: string;
      date: string;
      period_id: number | null;
      envelope_id: number | null;
      envelope_name: string | null;
      envelope_key: string | null;
    }>;

    const findMatchingEnvelope = this.db.prepare(
      `
      SELECT id FROM envelopes
      WHERE period_id = ?
        AND (category_key = ? OR LOWER(TRIM(name)) = LOWER(TRIM(?)))
      LIMIT 1
      `,
    );
    const updateStmt = this.db.prepare(
      'UPDATE transactions SET period_id = ?, envelope_id = ? WHERE id = ?',
    );

    for (const tx of transactions) {
      const nextPeriodId = matchPeriodId(tx.date);
      if (nextPeriodId !== tx.period_id) {
        let nextEnvelopeId: number | null = null;
        if (nextPeriodId !== null && (tx.envelope_key || tx.envelope_name)) {
          const matched = findMatchingEnvelope.get(
            nextPeriodId,
            tx.envelope_key ?? '',
            tx.envelope_name ?? '',
          ) as { id: number } | undefined;
          nextEnvelopeId = matched?.id ?? null;
        }
        updateStmt.run(nextPeriodId, nextEnvelopeId, tx.id);
      }
    }
  }
}
