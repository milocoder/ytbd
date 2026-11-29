import type Database from 'better-sqlite3';
import type { ActualCategorySummary, ActualTransactionRecord } from './actual.js';
import type { CachedActualCategory, Envelope, Period, Transaction } from './db.js';

export interface EnvelopeWithStats extends Envelope {
  spent_amount: number; // integer cents (positive = net spent, negative = net refund)
  remaining_amount: number; // integer cents (assigned_amount - spent_amount)
  transaction_count: number;
}

export interface PeriodSummary {
  allocated_income: number; // cents
  total_assigned: number; // cents
  unallocated_income: number; // cents (allocated_income - total_assigned)
  total_spent: number; // cents (sum of categorized net spending)
  total_remaining: number; // cents (total_assigned - total_spent)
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

export interface UpdatePeriodResult {
  period: Period;
  adjustedNeighbors: Period[];
}

export interface CreateEnvelopeInput {
  name: string;
  assigned_amount: number;
  group_name?: string;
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

export interface ImportPeriodCategoriesResult {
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

      // Copy envelopes from the nearest existing period, or fall back to cached Actual categories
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
            'SELECT name, group_name, sort_order, assigned_amount FROM envelopes WHERE period_id = ? ORDER BY sort_order ASC, id ASC',
          )
          .all(nearest.id) as Array<{
          name: string;
          group_name: string;
          sort_order: number;
          assigned_amount: number;
        }>;
        const insertEnv = this.db.prepare(
          'INSERT INTO envelopes (period_id, name, group_name, sort_order, assigned_amount) VALUES (?, ?, ?, ?, ?)',
        );
        for (const env of sourceEnvelopes) {
          insertEnv.run(newPeriodId, env.name, env.group_name, env.sort_order, env.assigned_amount);
          seeded += 1;
        }
      }

      if (seeded === 0) {
        this.seedMissingEnvelopesFromActualInternal(newPeriodId);
      }

      this.reconcileTransactionPeriodsInternal();
      this.autoCategorizePeriodTransactionsInternal(newPeriodId);

      // Auto-populate allocated_income from uncategorized positive bank inflows (salary / starting balance)
      const inflowRow = this.db
        .prepare(
          `
          SELECT COALESCE(SUM(amount), 0) AS total
          FROM transactions
          WHERE period_id = ? AND amount > 0 AND envelope_id IS NULL
          `,
        )
        .get(newPeriodId) as { total: number };

      if (inflowRow.total > 0) {
        this.db
          .prepare('UPDATE periods SET allocated_income = ? WHERE id = ?')
          .run(inflowRow.total, newPeriodId);
      }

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

  getPeriodDashboard(periodId: number): PeriodDashboard {
    const period = this.getPeriod(periodId);

    const envelopes = this.db
      .prepare(
        `
        SELECT
          e.id,
          e.period_id,
          e.name,
          e.group_name,
          e.sort_order,
          e.assigned_amount,
          COALESCE(-SUM(t.amount), 0) AS spent_amount,
          e.assigned_amount - COALESCE(-SUM(t.amount), 0) AS remaining_amount,
          COUNT(t.id) AS transaction_count
        FROM envelopes e
        LEFT JOIN transactions t
          ON t.envelope_id = e.id AND t.period_id = e.period_id
        WHERE e.period_id = ?
        GROUP BY e.id
        ORDER BY e.sort_order ASC, e.id ASC
        `,
      )
      .all(periodId) as EnvelopeWithStats[];

    const transactions = this.db
      .prepare(
        `
        SELECT id, imported_id, period_id, envelope_id, date, payee, notes, amount, actual_category
        FROM transactions
        WHERE period_id = ?
        ORDER BY date DESC, id DESC
        `,
      )
      .all(periodId) as Transaction[];

    let totalAssigned = 0;
    let totalSpent = 0;
    for (const env of envelopes) {
      totalAssigned += env.assigned_amount;
      totalSpent += env.spent_amount;
    }

    let uncategorizedCount = 0;
    let uncategorizedNet = 0;
    let periodInflows = 0;
    const dailyActivity: Record<string, DayActivity> = {};
    for (const tx of transactions) {
      if (tx.amount > 0) {
        periodInflows += tx.amount;
      }
      if (tx.envelope_id === null) {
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
      allocated_income: period.allocated_income,
      total_assigned: totalAssigned,
      unallocated_income: period.allocated_income - totalAssigned,
      total_spent: totalSpent,
      total_remaining: totalAssigned - totalSpent,
      uncategorized_count: uncategorizedCount,
      uncategorized_net: uncategorizedNet,
      period_inflows: periodInflows,
    };

    const monthKey = period.period_key ?? paycheckMonthKeyForDate(period.end_date);

    return {
      period,
      month_key: monthKey,
      summary,
      envelopes,
      transactions,
      daily_activity: dailyActivity,
      cachedActualCategoryCount: this.getCachedActualCategoryCount(),
      account: this.getAccountInfo(period.start_date),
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
            'SELECT name, group_name, sort_order, assigned_amount FROM envelopes WHERE period_id = ? ORDER BY sort_order ASC, id ASC',
          )
          .all(input.copyFromPeriodId) as Array<{
          name: string;
          group_name: string;
          sort_order: number;
          assigned_amount: number;
        }>;

        const insertEnv = this.db.prepare(
          'INSERT INTO envelopes (period_id, name, group_name, sort_order, assigned_amount) VALUES (?, ?, ?, ?, ?)',
        );
        for (const env of sourceEnvelopes) {
          insertEnv.run(newPeriodId, env.name, env.group_name, env.sort_order, env.assigned_amount);
        }
      } else if (input.preloadFromActual !== false) {
        this.seedMissingEnvelopesFromActualInternal(newPeriodId);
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
    const assignedAmount = assertNonNegativeCents(input.assigned_amount, 'assigned_amount');
    const groupName = typeof input.group_name === 'string' ? input.group_name.trim() : '';

    const maxSort = this.db
      .prepare('SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM envelopes WHERE period_id = ?')
      .get(periodId) as { max_sort: number };

    const result = this.db
      .prepare(
        'INSERT INTO envelopes (period_id, name, group_name, sort_order, assigned_amount) VALUES (?, ?, ?, ?, ?)',
      )
      .run(periodId, name, groupName, maxSort.max_sort + 1, assignedAmount);

    return this.db
      .prepare(
        'SELECT id, period_id, name, group_name, sort_order, assigned_amount FROM envelopes WHERE id = ?',
      )
      .get(Number(result.lastInsertRowid)) as Envelope;
  }

  updateEnvelope(envelopeId: number, input: UpdateEnvelopeInput): Envelope {
    const existing = this.db
      .prepare(
        'SELECT id, period_id, name, group_name, sort_order, assigned_amount FROM envelopes WHERE id = ?',
      )
      .get(envelopeId) as Envelope | undefined;

    if (!existing) {
      throw new NotFoundError(`Envelope ${envelopeId} not found.`);
    }

    const name = input.name !== undefined ? assertNonEmptyName(input.name, 'name') : existing.name;
    const assignedAmount =
      input.assigned_amount !== undefined
        ? assertNonNegativeCents(input.assigned_amount, 'assigned_amount')
        : existing.assigned_amount;
    const groupName =
      input.group_name !== undefined
        ? (typeof input.group_name === 'string' ? input.group_name.trim() : '')
        : existing.group_name;

    this.db
      .prepare('UPDATE envelopes SET name = ?, group_name = ?, assigned_amount = ? WHERE id = ?')
      .run(name, groupName, assignedAmount, envelopeId);

    return {
      ...existing,
      name,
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
    const tx = this.db
      .prepare(
        'SELECT id, imported_id, period_id, envelope_id, date, payee, notes, amount, actual_category FROM transactions WHERE id = ?',
      )
      .get(transactionId) as Transaction | undefined;

    if (!tx) {
      throw new NotFoundError(`Transaction "${transactionId}" not found.`);
    }

    if (envelopeId !== null) {
      if (!Number.isInteger(envelopeId)) {
        throw new ValidationError('envelope_id must be an integer or null.');
      }
      const env = this.db
        .prepare('SELECT id, period_id FROM envelopes WHERE id = ?')
        .get(envelopeId) as { id: number; period_id: number } | undefined;

      if (!env) {
        throw new NotFoundError(`Envelope ${envelopeId} not found.`);
      }
      if (tx.period_id !== env.period_id) {
        throw new ValidationError("Envelope does not belong to the transaction's period.");
      }
    }

    this.db
      .prepare('UPDATE transactions SET envelope_id = ? WHERE id = ?')
      .run(envelopeId, transactionId);

    return {
      ...tx,
      envelope_id: envelopeId,
    };
  }

  getSyncDateRange(): { startDate: string; endDate: string } {
    const today = formatIsoDateLocal(new Date());

    const bounds = this.db
      .prepare('SELECT MAX(end_date) AS max_end FROM periods')
      .get() as { max_end: string | null };

    // Fetch all historical transactions from Actual so any custom period dates are already populated
    const startDate = '2000-01-01';
    const endDate = bounds.max_end && bounds.max_end > today ? bounds.max_end : today;

    return { startDate, endDate };
  }

  importFromActual(
    categories: ActualCategorySummary[],
    records: ActualTransactionRecord[],
  ): ImportFromActualResult {
    return this.db.transaction(() => {
      // 1. Refresh cached Actual categories
      if (categories.length > 0) {
        this.db.prepare('DELETE FROM actual_categories').run();
        const insertCat = this.db.prepare(
          `
          INSERT INTO actual_categories (id, name, group_name, default_assigned, sort_order)
          VALUES (?, ?, ?, ?, ?)
          `,
        );
        for (const cat of categories) {
          insertCat.run(cat.id, cat.name, cat.groupName, cat.budgeted, cat.sortOrder);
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
        'SELECT id, period_id, actual_category FROM transactions WHERE id = ?',
      );
      const findByImportedId = this.db.prepare(
        'SELECT id, period_id, actual_category FROM transactions WHERE imported_id = ?',
      );
      const updateExistingMeta = this.db.prepare(
        `
        UPDATE transactions
        SET period_id = COALESCE(period_id, ?),
            actual_category = COALESCE(actual_category, ?)
        WHERE id = ?
        `,
      );
      const insertTx = this.db.prepare(
        `
        INSERT INTO transactions (id, imported_id, period_id, envelope_id, date, payee, notes, amount, actual_category)
        VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?)
        `,
      );

      let importedCount = 0;
      let matchedToPeriodCount = 0;

      for (const rec of records) {
        const existingById = findById.get(rec.id) as
          | { id: string; period_id: number | null; actual_category: string | null }
          | undefined;
        const existing =
          existingById ??
          (rec.imported_id
            ? (findByImportedId.get(rec.imported_id) as
                | { id: string; period_id: number | null; actual_category: string | null }
                | undefined)
            : undefined);

        const periodId = matchPeriodId(rec.date);
        const actualCat = rec.category_name ?? null;

        if (existing) {
          if (
            (existing.period_id === null && periodId !== null) ||
            (existing.actual_category === null && actualCat !== null)
          ) {
            updateExistingMeta.run(periodId, actualCat, existing.id);
          }
          continue;
        }

        insertTx.run(
          rec.id,
          rec.imported_id,
          periodId,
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

      // 4. Seed envelopes from Actual for any empty period, and auto-categorize uncategorized transactions
      const allPeriods = this.db
        .prepare('SELECT id FROM periods ORDER BY start_date DESC, id DESC')
        .all() as Array<{ id: number }>;

      let envelopesCreatedCount = 0;
      let autoCategorizedCount = 0;
      const countEnvelopes = this.db.prepare(
        'SELECT COUNT(*) AS count FROM envelopes WHERE period_id = ?',
      );

      for (const p of allPeriods) {
        const { count } = countEnvelopes.get(p.id) as { count: number };
        if (count === 0) {
          envelopesCreatedCount += this.seedMissingEnvelopesFromActualInternal(p.id);
        }
        autoCategorizedCount += this.autoCategorizePeriodTransactionsInternal(p.id);
      }

      // Initialize allocated_income from uncategorized inflows for any newly auto-created periods
      for (const pid of newlyCreatedPeriodIds) {
        const inflowRow = this.db
          .prepare(
            `
            SELECT COALESCE(SUM(amount), 0) AS total
            FROM transactions
            WHERE period_id = ? AND amount > 0 AND envelope_id IS NULL
            `,
          )
          .get(pid) as { total: number };
        if (inflowRow.total > 0) {
          this.db
            .prepare('UPDATE periods SET allocated_income = ? WHERE id = ?')
            .run(inflowRow.total, pid);
        }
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

  importActualCategoriesIntoPeriod(
    periodId: number,
    freshCategories?: ActualCategorySummary[],
  ): ImportPeriodCategoriesResult {
    this.getPeriod(periodId);
    return this.db.transaction(() => {
      if (freshCategories && freshCategories.length > 0) {
        this.db.prepare('DELETE FROM actual_categories').run();
        const insertCat = this.db.prepare(
          `
          INSERT INTO actual_categories (id, name, group_name, default_assigned, sort_order)
          VALUES (?, ?, ?, ?, ?)
          `,
        );
        for (const cat of freshCategories) {
          insertCat.run(cat.id, cat.name, cat.groupName, cat.budgeted, cat.sortOrder);
        }
      }

      const envelopesCreatedCount = this.seedMissingEnvelopesFromActualInternal(periodId);
      const autoCategorizedCount = this.autoCategorizePeriodTransactionsInternal(periodId);
      return { envelopesCreatedCount, autoCategorizedCount };
    })();
  }

  private seedMissingEnvelopesFromActualInternal(periodId: number): number {
    const cached = this.db
      .prepare(
        'SELECT id, name, group_name, default_assigned, sort_order FROM actual_categories ORDER BY sort_order ASC',
      )
      .all() as CachedActualCategory[];

    if (cached.length === 0) return 0;

    const existing = this.db
      .prepare('SELECT id, name, group_name FROM envelopes WHERE period_id = ?')
      .all(periodId) as Array<{ id: number; name: string; group_name: string }>;

    const existingByName = new Map(existing.map((e) => [normalizeNameKey(e.name), e]));
    const insertEnv = this.db.prepare(
      'INSERT INTO envelopes (period_id, name, group_name, sort_order, assigned_amount) VALUES (?, ?, ?, ?, ?)',
    );
    const backfillGroup = this.db.prepare(
      'UPDATE envelopes SET group_name = ?, sort_order = ? WHERE id = ?',
    );

    let created = 0;
    for (const cat of cached) {
      const key = normalizeNameKey(cat.name);
      if (!key) continue;

      const match = existingByName.get(key);
      if (match) {
        if (!match.group_name && cat.group_name) {
          backfillGroup.run(cat.group_name, cat.sort_order, match.id);
        }
        continue;
      }

      insertEnv.run(
        periodId,
        cat.name,
        cat.group_name,
        cat.sort_order,
        Math.max(0, Math.round(cat.default_assigned)),
      );
      existingByName.set(key, { id: -1, name: cat.name, group_name: cat.group_name });
      created += 1;
    }

    return created;
  }

  private autoCategorizePeriodTransactionsInternal(periodId: number): number {
    const envelopes = this.db
      .prepare('SELECT id, name FROM envelopes WHERE period_id = ? ORDER BY id ASC')
      .all(periodId) as Array<{ id: number; name: string }>;

    if (envelopes.length === 0) return 0;

    const envByName = new Map<string, number>();
    for (const env of envelopes) {
      const key = normalizeNameKey(env.name);
      if (!envByName.has(key)) {
        envByName.set(key, env.id);
      }
    }

    const uncategorized = this.db
      .prepare(
        `
        SELECT id, actual_category
        FROM transactions
        WHERE period_id = ? AND envelope_id IS NULL AND actual_category IS NOT NULL
        `,
      )
      .all(periodId) as Array<{ id: string; actual_category: string }>;

    const updateStmt = this.db.prepare('UPDATE transactions SET envelope_id = ? WHERE id = ?');
    let matched = 0;

    for (const tx of uncategorized) {
      const envId = envByName.get(normalizeNameKey(tx.actual_category));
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
        SELECT t.id, t.date, t.period_id, t.envelope_id, e.name AS envelope_name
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
    }>;

    const findMatchingEnvelope = this.db.prepare(
      'SELECT id FROM envelopes WHERE period_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1',
    );
    const updateStmt = this.db.prepare(
      'UPDATE transactions SET period_id = ?, envelope_id = ? WHERE id = ?',
    );

    for (const tx of transactions) {
      const nextPeriodId = matchPeriodId(tx.date);
      if (nextPeriodId !== tx.period_id) {
        let nextEnvelopeId: number | null = null;
        if (nextPeriodId !== null && tx.envelope_name) {
          const matched = findMatchingEnvelope.get(nextPeriodId, tx.envelope_name) as
            | { id: number }
            | undefined;
          nextEnvelopeId = matched?.id ?? null;
        }
        updateStmt.run(nextPeriodId, nextEnvelopeId, tx.id);
      }
    }
  }
}
