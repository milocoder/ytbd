/* ==========================================================
   Paycheck Envelopes — frontend (Actual Budget-style UI)
   ========================================================== */

const COLLAPSED_KEY = 'ytbd-collapsed-groups';

const state = {
  auth: { enabled: false, authenticated: true, requireUsername: false },
  view: 'budget', // 'budget' | 'account'
  selectedAccountId: 'all', // 'all' | account uuid
  config: null,
  periods: [],
  currentMonthKey: null,
  activeMonthKey: null,
  selectedPeriodId: null,
  dashboard: null,
  txFilter: 'all', // 'all' | 'uncategorized' | 'envelope'
  selectedEnvelopeFilterId: null,
  searchQuery: '',
  syncing: false,
  navigating: false,
  copyPreview: null,
  copyApplying: false,
  collapsedGroups: new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]')),
};

const $ = (id) => document.getElementById(id);

const els = {
  // auth
  loginGate: $('login-gate'),
  loginForm: $('login-form'),
  loginUsernameWrap: $('login-username-wrap'),
  loginUsername: $('login-username'),
  loginPassword: $('login-password'),
  loginError: $('login-error'),
  loginSubmitBtn: $('login-submit-btn'),
  appShell: $('app-shell'),
  logoutBtn: $('logout-btn'),

  // sidebar
  navItems: document.querySelectorAll('[data-nav]'),
  sbAllBalance: $('sb-all-balance'),
  sbAccountList: $('sb-account-list'),
  addAccountBtn: $('add-account-btn'),
  sbUncatItem: $('sb-uncat-item'),
  sbUncatCount: $('sb-uncat-count'),
  sbLastSynced: $('sb-last-synced'),
  mobileAccountBar: $('mobile-account-bar'),

  // titlebar
  syncBtn: $('sync-btn'),
  syncIcon: $('sync-icon'),
  syncBtnLabel: $('sync-btn-label'),
  privacyBtn: $('privacy-btn'),
  themeToggleBtn: $('theme-toggle-btn'),
  themeIconUse: $('theme-icon-use'),

  // views
  emptyState: $('empty-state'),
  emptyCreatePeriodBtn: $('empty-create-period-btn'),
  emptySyncBtn: $('empty-sync-btn'),
  viewBudget: $('view-budget'),
  viewAccount: $('view-account'),

  // budget view
  periodPickerBtn: $('period-picker-btn'),
  periodTitleText: $('period-title-text'),
  periodPrevBtn: $('period-prev-btn'),
  periodNextBtn: $('period-next-btn'),
  periodTodayBtn: $('period-today-btn'),
  periodDates: $('period-dates'),
  monthStrip: $('month-strip'),
  editPeriodBtn: $('edit-period-btn'),
  copyPrevBudgetBtn: $('copy-prev-budget-btn'),
  uncatNotice: $('uncat-notice'),
  uncatNoticeText: $('uncat-notice-text'),
  agendaEditDatesBtn: $('agenda-edit-dates-btn'),
  agendaSpanLabel: $('agenda-span-label'),
  agendaPrevBtn: $('agenda-prev-btn'),
  agendaNextBtn: $('agenda-next-btn'),
  agendaGrid: $('agenda-grid'),
  monthTitle: $('month-title'),
  rowFromLast: $('row-from-last'),
  summaryFromLast: $('summary-from-last'),
  availableFunds: $('available-funds'),
  summaryIncomeLabel: $('summary-income-label'),
  rowOverspentLast: $('row-overspent-last'),
  summaryOverspentLast: $('summary-overspent-last'),
  summaryBudgeted: $('summary-budgeted'),
  useInflowsBtn: $('use-inflows-btn'),
  toBudgetLabel: $('to-budget-label'),
  toBudgetAmount: $('to-budget-amount'),
  addGroupBtn: $('add-group-btn'),
  copyPreviewBar: $('copy-preview-bar'),
  copyPreviewTitle: $('copy-preview-title'),
  copyPreviewMeta: $('copy-preview-meta'),
  copyPreviewYesBtn: $('copy-preview-yes-btn'),
  copyPreviewNoBtn: $('copy-preview-no-btn'),
  budgetTable: $('budget-table'),
  budgetColgroup: $('budget-colgroup'),
  thCopyPreview: $('th-copy-preview'),
  copyPreviewColLabel: $('copy-preview-col-label'),
  totalCopyPreview: $('total-copy-preview'),
  totalBudgeted: $('total-budgeted'),
  totalSpent: $('total-spent'),
  totalBalance: $('total-balance'),
  budgetTbody: $('budget-tbody'),
  budgetEmpty: $('budget-empty'),

  // account view
  accountTitle: $('account-title'),
  editAccountBtn: $('edit-account-btn'),
  accountBalance: $('account-balance'),
  addTxBtn: $('add-tx-btn'),
  accountSyncBtn: $('account-sync-btn'),
  accountPrevBtn: $('account-prev-btn'),
  accountNextBtn: $('account-next-btn'),
  accountPeriodPickerBtn: $('account-period-picker-btn'),
  accountPeriodLabel: $('account-period-label'),
  filterAllBtn: $('filter-all-btn'),
  filterUncategorizedBtn: $('filter-uncategorized-btn'),
  uncatChipCount: $('uncat-chip-count'),
  filterEnvelopeChip: $('filter-envelope-chip'),
  txSearch: $('tx-search'),
  txTbody: $('tx-tbody'),
  txEmpty: $('tx-empty'),

  // month/year picker
  monthPicker: $('month-picker'),
  mpPrevYear: $('mp-prev-year'),
  mpNextYear: $('mp-next-year'),
  mpYearLabel: $('mp-year-label'),
  mpGrid: $('mp-grid'),
  mpTodayBtn: $('mp-today-btn'),

  // category picker
  catPicker: $('cat-picker'),
  catPickerInput: $('cat-picker-input'),
  catPickerList: $('cat-picker-list'),

  toastContainer: $('toast-container'),

  // period modal
  periodModal: $('period-modal'),
  periodForm: $('period-form'),
  periodModalTitle: $('period-modal-title'),
  periodFormId: $('period-form-id'),
  periodName: $('period-name'),
  periodStart: $('period-start'),
  periodEnd: $('period-end'),
  linkAdjacentWrap: $('link-adjacent-wrap'),
  linkAdjacentCheck: $('link-adjacent-check'),
  linkAdjacentPreview: $('link-adjacent-preview'),
  periodIncome: $('period-income'),
  copyEnvelopesWrap: $('copy-envelopes-wrap'),
  copyEnvelopesCheck: $('copy-envelopes-check'),
  copyEnvelopesSelect: $('copy-envelopes-select'),
  deletePeriodBtn: $('delete-period-btn'),
  closePeriodModal: $('close-period-modal'),
  cancelPeriodBtn: $('cancel-period-btn'),

  // envelope modal
  envelopeModal: $('envelope-modal'),
  envelopeModalTitle: $('envelope-modal-title'),
  envelopeForm: $('envelope-form'),
  envelopeFormId: $('envelope-form-id'),
  envelopeEditGroup: $('envelope-edit-group'),
  envelopeEditName: $('envelope-edit-name'),
  envelopeEditAmount: $('envelope-edit-amount'),
  groupNameOptions: $('group-name-options'),
  deleteEnvelopeBtn: $('delete-envelope-btn'),
  closeEnvelopeModal: $('close-envelope-modal'),
  cancelEnvelopeBtn: $('cancel-envelope-btn'),

  // account modal
  accountModal: $('account-modal'),
  accountModalTitle: $('account-modal-title'),
  accountForm: $('account-form'),
  accountFormId: $('account-form-id'),
  accountFormName: $('account-form-name'),
  accountStartingFields: $('account-starting-fields'),
  accountStartingBalance: $('account-starting-balance'),
  accountStartingDate: $('account-starting-date'),
  accountStartingHint: $('account-starting-hint'),
  deleteAccountBtn: $('delete-account-btn'),
  closeAccountModal: $('close-account-modal'),
  cancelAccountBtn: $('cancel-account-btn'),

  // transaction modal
  txModal: $('tx-modal'),
  txModalTitle: $('tx-modal-title'),
  txForm: $('tx-form'),
  txFormId: $('tx-form-id'),
  txTypeBtns: document.querySelectorAll('[data-tx-type]'),
  txAccountWrap: $('tx-account-wrap'),
  txFormAccountLabel: $('tx-form-account-label'),
  txFormAccount: $('tx-form-account'),
  txFormDate: $('tx-form-date'),
  txTransferTargetWrap: $('tx-transfer-target-wrap'),
  txFormTransferAccount: $('tx-form-transfer-account'),
  txFormPayee: $('tx-form-payee'),
  txFormAmount: $('tx-form-amount'),
  txCategoryWrap: $('tx-category-wrap'),
  txFormCategory: $('tx-form-category'),
  txFormNotes: $('tx-form-notes'),
  deleteTxBtn: $('delete-tx-btn'),
  closeTxModal: $('close-tx-modal'),
  cancelTxBtn: $('cancel-tx-btn'),
};

/* ---------- Formatting helpers ---------- */
const numberFormatter = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const dateFormatter = new Intl.DateTimeFormat(undefined, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const shortDateNoYearFormatter = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
});

function fmt(cents) {
  const value = (cents || 0) / 100;
  return numberFormatter.format(Object.is(value, -0) ? 0 : value);
}

function centsToInput(cents) {
  return ((cents || 0) / 100).toFixed(2);
}

function isoToDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function fmtDate(iso) {
  return dateFormatter.format(isoToDate(iso));
}

function fmtRange(startIso, endIso) {
  const s = isoToDate(startIso);
  const e = isoToDate(endIso);
  if (s.getFullYear() === e.getFullYear()) {
    return `${shortDateNoYearFormatter.format(s)} – ${shortDateFormatter.format(e)}`;
  }
  return `${shortDateFormatter.format(s)} – ${shortDateFormatter.format(e)}`;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function shiftMonthKey(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function paycheckMonthKeyForDate(isoDate, payday = 25) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const base = `${y}-${String(m).padStart(2, '0')}`;
  return d >= payday ? shiftMonthKey(base, 1) : base;
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDaysIso(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function daysBetween(aIso, bIso) {
  return Math.round((isoToDate(bIso) - isoToDate(aIso)) / 86400000);
}

function relativeTime(iso) {
  if (!iso) return null;
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  const abs = Math.abs(diffSec);
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  return rtf.format(Math.round(diffSec / 86400), 'day');
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parses money input like Actual does, including simple arithmetic
 * ("100", "12,50", "100+25.5", "(40*3)-10"). Returns integer cents or null.
 */
function parseMoneyToCents(raw, { allowEmpty = false, allowNegative = false } = {}) {
  let s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (s === '') return allowEmpty ? 0 : null;

  // Accept European decimal comma when there is no dot
  if (s.includes(',') && !s.includes('.')) {
    s = s.replace(/,/g, '.');
  } else {
    s = s.replace(/,/g, '');
  }

  if (!/^[\d.+\-*/()]+$/.test(s)) return null;

  let pos = 0;
  const peek = () => s[pos];
  const parseNumber = () => {
    const m = /^\d*\.?\d+|^\d+\.?/.exec(s.slice(pos));
    if (!m) throw new Error('number expected');
    pos += m[0].length;
    return Number(m[0]);
  };
  const parseFactor = () => {
    if (peek() === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (peek() === '+') {
      pos += 1;
      return parseFactor();
    }
    if (peek() === '(') {
      pos += 1;
      const v = parseExpr();
      if (peek() !== ')') throw new Error(') expected');
      pos += 1;
      return v;
    }
    return parseNumber();
  };
  const parseTerm = () => {
    let v = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = s[pos++];
      const r = parseFactor();
      v = op === '*' ? v * r : v / r;
    }
    return v;
  };
  const parseExpr = () => {
    let v = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = s[pos++];
      const r = parseTerm();
      v = op === '+' ? v + r : v - r;
    }
    return v;
  };

  try {
    const value = parseExpr();
    if (pos !== s.length || !Number.isFinite(value) || (!allowNegative && value < 0)) return null;
    return Math.round(value * 100);
  } catch {
    return null;
  }
}

/* ---------- Notifications ---------- */
function showToast(message, type = 'info', durationMs = 4800) {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), durationMs);
}

/* ---------- Auth ---------- */
function showLoginGate(message = '') {
  state.auth.authenticated = false;
  els.loginUsernameWrap.hidden = !state.auth.requireUsername;
  els.loginUsername.required = Boolean(state.auth.requireUsername);
  els.loginError.textContent = message;
  els.loginError.hidden = !message;
  els.loginGate.hidden = false;
  els.appShell.hidden = true;
  if (state.auth.requireUsername && !els.loginUsername.value) {
    els.loginUsername.focus();
  } else {
    els.loginPassword.focus();
  }
}

function hideLoginGate() {
  state.auth.authenticated = true;
  els.loginGate.hidden = true;
  els.appShell.hidden = false;
  els.logoutBtn.hidden = !state.auth.enabled;
  els.loginPassword.value = '';
  els.loginError.hidden = true;
}

/* ---------- API ---------- */
async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    state.auth.enabled = true;
    showLoginGate('Your session expired. Please sign in again.');
    throw new Error(data.error || 'Authentication required.');
  }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function loadConfig() {
  state.config = await apiFetch('/api/config');
}

async function refreshPeriods(preferredPeriodId = null) {
  const data = await apiFetch('/api/periods');
  state.periods = data.periods;
  state.currentMonthKey = data.currentMonthKey || paycheckMonthKeyForDate(todayIso());

  const exists = (id) => id !== null && state.periods.some((p) => p.id === id);
  if (exists(preferredPeriodId)) {
    state.selectedPeriodId = preferredPeriodId;
  } else if (!exists(state.selectedPeriodId)) {
    state.selectedPeriodId = data.activePeriodId;
  }

  if (state.selectedPeriodId !== null) {
    await loadDashboard(state.selectedPeriodId);
  } else {
    state.dashboard = null;
    state.activeMonthKey = state.currentMonthKey;
    renderAll();
  }
}

async function loadDashboard(periodId) {
  if (state.copyPreview && state.copyPreview.periodId !== periodId) {
    state.copyPreview = null;
  }
  state.dashboard = await apiFetch(`/api/periods/${periodId}`);
  state.activeMonthKey =
    state.dashboard.month_key ||
    state.dashboard.period.period_key ||
    paycheckMonthKeyForDate(state.dashboard.period.end_date);
  if (
    state.txFilter === 'envelope' &&
    !state.dashboard.envelopes.some((e) => e.id === state.selectedEnvelopeFilterId)
  ) {
    state.txFilter = 'all';
    state.selectedEnvelopeFilterId = null;
  }
  renderAll();
}

async function goToMonth(monthKey) {
  if (state.navigating) return;
  state.navigating = true;
  state.copyPreview = null;
  closeCategoryPicker();
  closeMonthPicker();
  try {
    const res = await apiFetch('/api/periods/ensure', {
      method: 'POST',
      body: JSON.stringify({ monthKey }),
    });
    state.periods = res.periods;
    state.currentMonthKey = res.currentMonthKey || state.currentMonthKey;
    state.selectedPeriodId = res.period.id;
    state.dashboard = res.dashboard;
    state.activeMonthKey = res.dashboard.month_key || monthKey;
    if (state.txFilter === 'envelope') {
      state.txFilter = 'all';
      state.selectedEnvelopeFilterId = null;
    }
    renderAll();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    state.navigating = false;
  }
}

function stepPeriod(delta) {
  const base = state.activeMonthKey || state.currentMonthKey || paycheckMonthKeyForDate(todayIso());
  return goToMonth(shiftMonthKey(base, delta));
}

/* ---------- Routing ---------- */
function applyHash() {
  const hash = location.hash.replace('#', '');
  if (hash === 'account') {
    state.view = 'account';
    if (state.txFilter === 'uncategorized') state.txFilter = 'all';
  } else if (hash === 'uncategorized') {
    state.view = 'account';
    state.txFilter = 'uncategorized';
    state.selectedEnvelopeFilterId = null;
  } else {
    state.view = 'budget';
  }
  closeCategoryPicker();
  closeMonthPicker();
  renderAll();
}

function navigate(hash) {
  if (location.hash === `#${hash}`) {
    applyHash();
  } else {
    location.hash = hash;
  }
}

/* ---------- Grouping ---------- */
function groupEnvelopes(envelopes) {
  const groups = [];
  const byName = new Map();
  for (const env of envelopes) {
    const isIncome = Boolean(env.is_income);
    const label = (env.group_name || '').trim() || (isIncome ? 'Income' : 'Other');
    const mapKey = `${isIncome ? 'inc:' : 'exp:'}${label}`;
    let group = byName.get(mapKey);
    if (!group) {
      group = {
        name: label,
        isIncome,
        envelopes: [],
        assigned: 0,
        spent: 0,
        received: 0,
        remaining: 0,
      };
      byName.set(mapKey, group);
      groups.push(group);
    }
    group.envelopes.push(env);
    group.assigned += env.assigned_amount;
    group.spent += env.spent_amount;
    group.received += env.received_amount || 0;
    group.remaining += env.remaining_amount;
  }
  return groups;
}

function findEnvelope(id) {
  return state.dashboard?.envelopes.find((e) => e.id === id) ?? null;
}

/* ==========================================================
   Rendering
   ========================================================== */
function renderAll() {
  renderSidebar();
  renderThemeButton();

  const hasPeriod = Boolean(state.dashboard);
  els.emptyState.hidden = hasPeriod;
  els.viewBudget.hidden = !hasPeriod || state.view !== 'budget';
  els.viewAccount.hidden = !hasPeriod || state.view !== 'account';

  if (!hasPeriod) return;

  if (state.view === 'budget') {
    renderBudget();
  } else {
    renderAccount();
  }
}

function getAccountInfo() {
  if (state.dashboard?.account) return state.dashboard.account;
  return {
    name: state.config?.accountName ?? null,
    balance: state.config?.accountBalance ?? 0,
    last_synced_at: state.config?.lastSyncedAt ?? null,
  };
}

function getAccountsList() {
  if (state.dashboard?.accounts) return state.dashboard.accounts;
  return state.config?.accounts ?? [];
}

function renderSidebar() {
  const account = getAccountInfo();
  const accounts = getAccountsList();

  els.sbAllBalance.textContent = fmt(account.balance);

  els.sbAccountList.innerHTML = accounts
    .map((acc) => {
      const isActive =
        state.view === 'account' &&
        state.txFilter !== 'uncategorized' &&
        state.selectedAccountId === acc.id;
      const dotClass = acc.is_manual ? 'acct-dot manual' : 'acct-dot';
      return `
        <a href="#account" class="acct-item ${isActive ? 'active' : ''}" data-account-id="${escapeHtml(acc.id)}">
          <span class="${dotClass}" title="${acc.is_manual ? 'Manual account' : 'Bank-synced account'}"></span>
          <span class="acct-name" title="${escapeHtml(acc.name)}">${escapeHtml(acc.name)}</span>
          <span class="acct-balance num">${fmt(acc.balance)}</span>
        </a>
      `;
    })
    .join('');

  const uncatCount = state.dashboard?.summary.uncategorized_count ?? 0;
  els.sbUncatItem.hidden = uncatCount === 0;
  els.sbUncatCount.textContent = String(uncatCount);

  const rel = relativeTime(account.last_synced_at);
  els.sbLastSynced.textContent = rel ? `Last bank sync ${rel}` : 'Not synced yet';

  for (const item of els.navItems) {
    const nav = item.dataset.nav;
    let active = false;
    if (state.view === 'budget') {
      active = nav === 'budget';
    } else if (state.txFilter === 'uncategorized') {
      active = nav === 'uncategorized' || (nav === 'account' && !item.dataset.accountId);
    } else if (item.dataset.accountId === 'all') {
      active = state.selectedAccountId === 'all';
    } else if (nav === 'account' && !item.dataset.accountId) {
      active = true;
    }
    item.classList.toggle('active', active);
  }

  // Mobile account switcher bar
  if (els.mobileAccountBar) {
    const allActive = state.selectedAccountId === 'all';
    const pills = [
      `<button type="button" class="mobile-acct-pill ${allActive ? 'active' : ''}" data-mobile-account-id="all"><span>All</span><span class="mobile-acct-pill-bal num">${fmt(account.balance)}</span></button>`,
    ];
    for (const acc of accounts) {
      const isActive = state.selectedAccountId === acc.id;
      const dotClass = acc.is_manual ? 'acct-dot manual' : 'acct-dot';
      pills.push(
        `<button type="button" class="mobile-acct-pill ${isActive ? 'active' : ''}" data-mobile-account-id="${escapeHtml(acc.id)}"><span class="${dotClass}"></span><span>${escapeHtml(acc.name)}</span><span class="mobile-acct-pill-bal num">${fmt(acc.balance)}</span></button>`,
      );
    }
    pills.push(
      '<button type="button" class="mobile-acct-pill add" data-mobile-add-account="1">+ Account</button>',
    );
    els.mobileAccountBar.innerHTML = pills.join('');
  }
}

function renderThemeButton() {
  const theme = document.documentElement.getAttribute('data-theme') || 'dark';
  els.themeIconUse.setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
  els.themeToggleBtn.title = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
}

function renderPeriodNavLabels() {
  if (!state.dashboard) return;
  const { period } = state.dashboard;
  els.periodTitleText.textContent = period.name;
  els.periodTodayBtn.hidden = state.activeMonthKey === state.currentMonthKey;
  els.accountPeriodLabel.textContent = `${period.name} (${fmtRange(period.start_date, period.end_date)})`;
}

function renderMonthStrip() {
  const center = state.activeMonthKey || state.currentMonthKey;
  if (!center) return;
  const existingKeys = new Set(state.periods.map((p) => p.period_key).filter(Boolean));
  const [centerYear] = center.split('-').map(Number);

  const buttons = [];
  for (let offset = -2; offset <= 2; offset += 1) {
    const key = shiftMonthKey(center, offset);
    const [y, m] = key.split('-').map(Number);
    const label = y !== centerYear ? `${SHORT_MONTHS[m - 1]} '${String(y).slice(2)}` : SHORT_MONTHS[m - 1];
    const classes = ['ms-btn'];
    if (key === center) classes.push('active');
    if (key === state.currentMonthKey) classes.push('is-current');
    if (existingKeys.has(key)) classes.push('has-data');
    buttons.push(
      `<button type="button" class="${classes.join(' ')}" data-month-key="${key}" title="Go to ${SHORT_MONTHS[m - 1]} ${y}">${label}</button>`,
    );
  }
  els.monthStrip.innerHTML = buttons.join('');
}

function renderAgendaWidget() {
  const { period, daily_activity: activity = {} } = state.dashboard;
  const startIso = period.start_date;
  const endIso = period.end_date;
  const today = todayIso();

  els.agendaSpanLabel.textContent = fmtRange(startIso, endIso);

  // Monday-first grid covering the full weeks of [start_date, end_date]
  const startDate = isoToDate(startIso);
  const startDow = (startDate.getDay() + 6) % 7; // 0 = Mon .. 6 = Sun
  const gridStartIso = addDaysIso(startIso, -startDow);

  const endDate = isoToDate(endIso);
  const endDow = (endDate.getDay() + 6) % 7;
  const gridEndIso = addDaysIso(endIso, 6 - endDow);

  const totalDays = daysBetween(gridStartIso, gridEndIso) + 1;
  const cells = [];

  for (let i = 0; i < totalDays; i += 1) {
    const iso = addDaysIso(gridStartIso, i);
    const [, m, d] = iso.split('-').map(Number);
    const col = i % 7;
    const inPeriod = iso >= startIso && iso <= endIso;
    const isStart = iso === startIso;
    const isEnd = iso === endIso;
    const isToday = iso === today;
    const dayAct = inPeriod ? activity[iso] : null;

    const classes = ['ag-day'];
    if (inPeriod) {
      classes.push('in-period');
      if (col === 0 || isStart) classes.push('row-start');
      if (col === 6 || isEnd) classes.push('row-end');
      if (isStart) classes.push('period-start');
      if (isEnd) classes.push('period-end');
    } else {
      classes.push('outside');
    }
    if (isToday) classes.push('is-today');

    const showMonthTag = d === 1 || isStart;
    if (showMonthTag) classes.push('has-month-tag');

    let tooltip = `${d} ${SHORT_MONTHS[m - 1]}`;
    if (dayAct) {
      const sign = dayAct.net > 0 ? '+' : '';
      tooltip += ` · ${dayAct.count} tx (${sign}${fmt(dayAct.net)})`;
    } else if (!inPeriod) {
      const targetKey = paycheckMonthKeyForDate(iso);
      const [ty, tm] = targetKey.split('-').map(Number);
      tooltip += ` · Jump to ${SHORT_MONTHS[tm - 1]} ${ty}`;
    }

    const monthTagHtml = showMonthTag
      ? `<span class="ag-month-tag">${SHORT_MONTHS[m - 1]}</span>`
      : '';
    const dotHtml = dayAct
      ? `<span class="ag-tx-dot ${dayAct.net > 0 ? 'inflow' : ''}"></span>`
      : '';

    cells.push(
      `<button type="button" class="${classes.join(' ')}" data-ag-date="${iso}" data-in-period="${inPeriod ? '1' : '0'}" data-has-tx="${dayAct ? '1' : '0'}" title="${escapeHtml(tooltip)}">${monthTagHtml}<span class="ag-day-num">${d}</span>${dotHtml}</button>`,
    );
  }

  els.agendaGrid.innerHTML = cells.join('');
}

/* ---------- Month/Year picker popover ---------- */
const monthPickerState = { year: 2026, anchor: null };

function openMonthPicker(anchor) {
  if (monthPickerState.anchor === anchor && !els.monthPicker.hidden) {
    closeMonthPicker();
    return;
  }
  closeCategoryPicker();
  monthPickerState.anchor = anchor;
  const activeKey = state.activeMonthKey || state.currentMonthKey || paycheckMonthKeyForDate(todayIso());
  monthPickerState.year = Number(activeKey.split('-')[0]);

  els.monthPicker.hidden = false;
  const rect = anchor.getBoundingClientRect();
  const width = 260;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  const top = Math.min(rect.bottom + 4, window.innerHeight - 230);
  els.monthPicker.style.left = `${left}px`;
  els.monthPicker.style.top = `${top}px`;

  renderMonthPicker();
}

function closeMonthPicker() {
  monthPickerState.anchor = null;
  els.monthPicker.hidden = true;
}

function renderMonthPicker() {
  els.mpYearLabel.textContent = String(monthPickerState.year);
  const existingKeys = new Set(state.periods.map((p) => p.period_key).filter(Boolean));
  const cells = [];

  for (let m = 1; m <= 12; m += 1) {
    const key = `${monthPickerState.year}-${String(m).padStart(2, '0')}`;
    const classes = ['mp-cell'];
    if (key === state.activeMonthKey) classes.push('active');
    if (key === state.currentMonthKey) classes.push('is-current');
    if (existingKeys.has(key)) classes.push('has-period');
    cells.push(
      `<button type="button" class="${classes.join(' ')}" data-mp-month="${key}">${SHORT_MONTHS[m - 1]}</button>`,
    );
  }

  els.mpGrid.innerHTML = cells.join('');
}

/* ---------- Budget view ---------- */
function periodStatusText(period) {
  const today = todayIso();
  if (today < period.start_date) {
    const d = daysBetween(today, period.start_date);
    return `starts in ${d} day${d === 1 ? '' : 's'}`;
  }
  if (today > period.end_date) return 'ended';
  const left = daysBetween(today, period.end_date);
  return left === 0 ? 'last day' : `${left} day${left === 1 ? '' : 's'} left`;
}

function balanceClass(cents) {
  if (cents > 0) return 'positive';
  if (cents < 0) return 'negative';
  return 'zero';
}

function renderBudget() {
  const { period, summary, envelopes } = state.dashboard;

  renderPeriodNavLabels();
  renderMonthStrip();
  renderAgendaWidget();
  els.periodDates.textContent = `${fmtRange(period.start_date, period.end_date)} · ${periodStatusText(period)}`;
  els.monthTitle.textContent = period.name;

  // Uncategorized notice
  if (summary.uncategorized_count > 0) {
    els.uncatNotice.hidden = false;
    els.uncatNoticeText.textContent =
      summary.uncategorized_count === 1
        ? '1 uncategorized transaction'
        : `${summary.uncategorized_count} uncategorized transactions`;
  } else {
    els.uncatNotice.hidden = true;
  }

  // Summary box (exact Actual Budget zero-based rollover breakdown)
  els.rowFromLast.hidden = summary.from_last_month === 0;
  els.summaryFromLast.textContent = fmt(summary.from_last_month);

  if (!els.availableFunds.querySelector('input')) {
    els.availableFunds.textContent = fmt(summary.allocated_income);
  }
  els.summaryIncomeLabel.textContent =
    summary.manual_income > 0 && summary.categorized_income === 0
      ? 'Planned income'
      : 'Income';

  els.rowOverspentLast.hidden = summary.overspent_last_month === 0;
  els.summaryOverspentLast.textContent = fmt(summary.overspent_last_month);

  els.summaryBudgeted.textContent = fmt(-summary.total_assigned);

  const toBudget = summary.unallocated_income;
  els.toBudgetAmount.textContent = fmt(toBudget);
  els.toBudgetAmount.classList.toggle('negative', toBudget < 0);
  els.toBudgetAmount.classList.toggle('zero', toBudget === 0);
  els.toBudgetLabel.classList.toggle('negative', toBudget < 0);
  els.toBudgetLabel.textContent = toBudget < 0 ? 'Overbudgeted' : 'To Budget';

  // Only suggest bank inflows if no Income category transactions exist yet
  if (
    summary.categorized_income === 0 &&
    summary.period_inflows > 0 &&
    summary.period_inflows !== summary.manual_income
  ) {
    els.useInflowsBtn.hidden = false;
    els.useInflowsBtn.textContent = `Use bank inflows (${fmt(summary.period_inflows)})`;
  } else {
    els.useInflowsBtn.hidden = true;
  }

  // Column totals
  els.totalBudgeted.textContent = fmt(summary.total_assigned);
  els.totalSpent.textContent = fmt(-summary.total_spent);
  els.totalBalance.textContent = fmt(summary.total_remaining);
  els.totalBalance.style.color = summary.total_remaining < 0 ? 'var(--red)' : '';

  // Copy-last-month side-by-side comparison mode
  const preview =
    state.copyPreview && state.copyPreview.periodId === period.id ? state.copyPreview : null;
  const previewActive = Boolean(preview);
  const prevName = preview ? preview.previous_period.name : '';

  els.budgetTable.classList.toggle('has-copy-preview', previewActive);
  els.copyPreviewBar.hidden = !previewActive;
  els.thCopyPreview.hidden = !previewActive;
  els.copyPrevBudgetBtn.classList.toggle('active', previewActive);
  els.budgetColgroup.innerHTML = previewActive
    ? '<col class="col-cat" /><col class="col-amt" /><col class="col-amt col-copy-preview" /><col class="col-amt" /><col class="col-amt" />'
    : '<col class="col-cat" /><col class="col-amt" /><col class="col-amt" /><col class="col-amt" />';

  if (previewActive) {
    let totalProposed = 0;
    let changedCount = 0;
    for (const env of envelopes) {
      if (env.is_income) continue;
      const prevAmt = preview.itemsByEnvId.get(env.id);
      if (prevAmt !== undefined) {
        totalProposed += prevAmt;
        if (prevAmt !== env.assigned_amount) changedCount += 1;
      } else {
        totalProposed += env.assigned_amount;
      }
    }

    els.copyPreviewColLabel.textContent = prevName;
    els.totalCopyPreview.textContent = fmt(totalProposed);
    els.copyPreviewTitle.textContent = `Copy budgeted amounts from ${prevName}?`;
    const changeLabel =
      changedCount === 0
        ? `All categories already match ${prevName}`
        : changedCount === 1
          ? `1 category will change`
          : `${changedCount} categories will change`;
    els.copyPreviewMeta.innerHTML = `${escapeHtml(changeLabel)} · Total: <span class="num">${fmt(summary.total_assigned)}</span> → <span class="num">${fmt(totalProposed)}</span>`;
    els.copyPreviewYesBtn.disabled = state.copyApplying;
    els.copyPreviewNoBtn.disabled = state.copyApplying;
  }

  // Group datalist for modal
  const groups = groupEnvelopes(envelopes);
  els.groupNameOptions.innerHTML = groups
    .filter((g) => !g.isIncome && g.name !== 'Other')
    .map((g) => `<option value="${escapeHtml(g.name)}"></option>`)
    .join('');

  if (envelopes.length === 0) {
    els.budgetTbody.innerHTML = '';
    els.budgetEmpty.hidden = false;
    return;
  }
  els.budgetEmpty.hidden = true;

  const rows = [];
  for (const group of groups) {
    const collapsed = state.collapsedGroups.has(group.name);
    if (group.isIncome) {
      rows.push(`
        <tr class="bt-group bt-group-income ${collapsed ? 'collapsed' : ''}" data-group="${escapeHtml(group.name)}">
          <td>
            <div class="bt-group-name">
              <button type="button" class="bt-group-toggle" data-action="toggle-group" aria-label="Toggle group">
                <svg><use href="#i-chevron-down" /></svg>
              </button>
              <span class="bt-group-label" data-action="toggle-group">${escapeHtml(group.name)}</span>
            </div>
          </td>
          <td></td>
          ${previewActive ? '<td class="bt-col-preview"></td>' : ''}
          <td class="bt-income-received-head">Received</td>
          <td class="bt-amount num"><span class="bal num ${balanceClass(group.received)}">${fmt(group.received)}</span></td>
        </tr>
      `);
      if (collapsed) continue;
      for (const env of group.envelopes) {
        rows.push(`
          <tr class="bt-cat" data-env-id="${env.id}">
            <td class="bt-cat-name-cell">
              <div class="bt-cat-name">
                <span class="bt-cat-label" title="${escapeHtml(env.name)}">${escapeHtml(env.name)}</span>
              </div>
            </td>
            <td></td>
            ${previewActive ? '<td class="bt-col-preview"></td>' : ''}
            <td></td>
            <td class="bt-amount bt-spent-cell num ${env.received_amount === 0 ? 'zero' : ''}">
              <button type="button" class="bt-spent-link" data-action="show-category-tx" title="Show income transactions">${fmt(env.received_amount)}</button>
            </td>
          </tr>
        `);
      }
      continue;
    }

    let groupPreviewCell = '';
    if (previewActive) {
      let groupProposed = 0;
      for (const env of group.envelopes) {
        const prevAmt = preview.itemsByEnvId.get(env.id);
        groupProposed += prevAmt !== undefined ? prevAmt : env.assigned_amount;
      }
      const groupChanged = groupProposed !== group.assigned;
      groupPreviewCell = `<td class="bt-amount bt-col-preview bt-preview-group num ${groupChanged ? 'changed' : 'same'}">${fmt(groupProposed)}</td>`;
    }

    rows.push(`
      <tr class="bt-group ${collapsed ? 'collapsed' : ''}" data-group="${escapeHtml(group.name)}">
        <td>
          <div class="bt-group-name">
            <button type="button" class="bt-group-toggle" data-action="toggle-group" aria-label="Toggle group">
              <svg><use href="#i-chevron-down" /></svg>
            </button>
            <span class="bt-group-label" data-action="toggle-group" title="${escapeHtml(group.name)}">${escapeHtml(group.name)}</span>
            <button type="button" class="icon-btn bt-group-add" data-action="add-category" title="Add category to ${escapeHtml(group.name)}">
              <svg><use href="#i-plus" /></svg>
            </button>
          </div>
        </td>
        <td class="bt-amount num">${fmt(group.assigned)}</td>
        ${groupPreviewCell}
        <td class="bt-amount bt-col-spent num">${fmt(-group.spent)}</td>
        <td class="bt-amount"><span class="bal num ${balanceClass(group.remaining)}">${fmt(group.remaining)}</span></td>
      </tr>
    `);

    if (collapsed) continue;

    for (const env of group.envelopes) {
      const active = state.txFilter === 'envelope' && state.selectedEnvelopeFilterId === env.id;
      const carryHint =
        env.carryover_in > 0 ? `Includes ${fmt(env.carryover_in)} rolled over from last month` : '';
      const hasOffsetFlows =
        env.spent_amount === 0 && env.inflow_amount > 0 && env.outflow_amount > 0;
      const spentDimmed = env.spent_amount === 0 && env.transaction_count === 0;
      let spentTooltip = 'No transactions';
      if (env.transaction_count > 0) {
        const flowParts = [];
        if (env.outflow_amount > 0) flowParts.push(`${fmt(env.outflow_amount)} out`);
        if (env.inflow_amount > 0) flowParts.push(`${fmt(env.inflow_amount)} in`);
        const txWord = env.transaction_count === 1 ? '1 transaction' : `${env.transaction_count} transactions`;
        spentTooltip =
          flowParts.length > 0
            ? `${txWord} (${flowParts.join(' / ')}) — click to view`
            : `${txWord} — click to view`;
      }
      const spentContent = hasOffsetFlows
        ? `<span class="spent-flow spent-flow-in">+${fmt(env.inflow_amount)}</span><span class="spent-net">${fmt(0)}</span><span class="spent-flow spent-flow-out">-${fmt(env.outflow_amount)}</span>`
        : fmt(-env.spent_amount);

      let catPreviewCell = '';
      if (previewActive) {
        const prevAmt = preview.itemsByEnvId.get(env.id);
        if (prevAmt === undefined) {
          catPreviewCell = `<td class="bt-amount bt-col-preview bt-preview-cell unmatched num" title="${escapeHtml(`Not in ${prevName} (will stay unchanged)`)}">—</td>`;
        } else if (prevAmt !== env.assigned_amount) {
          catPreviewCell = `<td class="bt-amount bt-col-preview bt-preview-cell changed num" title="${escapeHtml(`${prevName}: ${fmt(prevAmt)} (currently ${fmt(env.assigned_amount)})`)}">${fmt(prevAmt)}</td>`;
        } else {
          catPreviewCell = `<td class="bt-amount bt-col-preview bt-preview-cell same num" title="${escapeHtml(`Same as ${prevName}`)}">${fmt(prevAmt)}</td>`;
        }
      }

      rows.push(`
        <tr class="bt-cat ${active ? 'active' : ''}" data-env-id="${env.id}">
          <td class="bt-cat-name-cell">
            <div class="bt-cat-name">
              <span class="bt-cat-label" title="${escapeHtml(env.name)}">${escapeHtml(env.name)}</span>
              <button type="button" class="icon-btn bt-cat-menu" data-action="edit-category" title="Edit category">
                <svg><use href="#i-chevron-down" /></svg>
              </button>
            </div>
          </td>
          <td class="bt-amount bt-budget-cell num ${env.assigned_amount === 0 ? 'zero' : ''}" data-action="edit-budget" data-env-id="${env.id}">${fmt(env.assigned_amount)}</td>
          ${catPreviewCell}
          <td class="bt-amount bt-col-spent bt-spent-cell num ${spentDimmed ? 'zero' : ''}">
            <button type="button" class="bt-spent-link ${hasOffsetFlows ? 'has-flows' : ''}" data-action="show-category-tx" title="${escapeHtml(spentTooltip)}">${spentContent}</button>
          </td>
          <td class="bt-amount"><span class="bal num ${balanceClass(env.remaining_amount)}" title="${escapeHtml(carryHint)}">${fmt(env.remaining_amount)}</span></td>
        </tr>
      `);
    }
  }

  els.budgetTbody.innerHTML = rows.join('');
}

/* ---------- Inline budget editing (Actual-style) ---------- */
let budgetEditSession = null;

function visibleBudgetEnvIds() {
  return Array.from(els.budgetTbody.querySelectorAll('td.bt-budget-cell')).map((td) =>
    Number(td.dataset.envId),
  );
}

function startBudgetEdit(envId) {
  const td = els.budgetTbody.querySelector(`td.bt-budget-cell[data-env-id="${envId}"]`);
  const env = findEnvelope(envId);
  if (!td || !env) return;

  td.classList.add('editing');
  td.innerHTML = `<input class="bt-budget-input" inputmode="decimal" value="${centsToInput(env.assigned_amount)}" />`;
  const input = td.querySelector('input');
  const session = { envId, done: false };
  budgetEditSession = session;

  input.focus();
  input.select();

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      finishBudgetEdit(session, input.value, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      session.done = true;
      budgetEditSession = null;
      renderBudget();
    }
  });
  input.addEventListener('blur', () => {
    if (!session.done) finishBudgetEdit(session, input.value, 0);
  });
}

async function finishBudgetEdit(session, raw, move) {
  if (session.done) return;
  session.done = true;
  budgetEditSession = null;

  let nextId = null;
  if (move !== 0) {
    const ids = visibleBudgetEnvIds();
    const idx = ids.indexOf(session.envId);
    const target = ids[idx + move];
    if (target !== undefined) nextId = target;
  }

  const env = findEnvelope(session.envId);
  const cents = parseMoneyToCents(raw, { allowEmpty: true });

  if (cents === null) {
    showToast('Enter a valid non-negative amount (e.g. 120 or 100+20).', 'error');
    renderBudget();
    return;
  }

  if (env && cents !== env.assigned_amount) {
    try {
      await apiFetch(`/api/envelopes/${session.envId}`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned_amount: cents }),
      });
      await loadDashboard(state.selectedPeriodId);
    } catch (err) {
      showToast(err.message, 'error');
      renderBudget();
    }
  } else {
    renderBudget();
  }

  if (nextId !== null) startBudgetEdit(nextId);
}

/* ---------- Inline planned/manual income editing ---------- */
function startAvailableFundsEdit() {
  if (!state.dashboard || els.availableFunds.querySelector('input')) return;
  const currentManual = state.dashboard.summary.manual_income;
  const displayTotal = state.dashboard.summary.allocated_income;
  els.availableFunds.innerHTML = `<input class="bt-budget-input summary-inline-input" inputmode="decimal" value="${centsToInput(currentManual)}" />`;
  const input = els.availableFunds.querySelector('input');
  let done = false;

  const finish = async (save) => {
    if (done) return;
    done = true;
    const cents = parseMoneyToCents(input.value, { allowEmpty: true });
    els.availableFunds.textContent = fmt(displayTotal);
    if (!save) return;
    if (cents === null) {
      showToast('Enter a valid non-negative amount.', 'error');
      return;
    }
    if (cents === currentManual) return;
    try {
      await apiFetch(`/api/periods/${state.dashboard.period.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ allocated_income: cents }),
      });
      await refreshPeriods(state.dashboard.period.id);
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
    }
  });
  input.addEventListener('blur', () => finish(true));
  input.focus();
  input.select();
}

function isTransferTx(tx) {
  return Boolean(tx && (tx.transfer_account_id || tx.transfer_id));
}

/* ---------- Account / register view ---------- */
function renderAccount() {
  const { transactions, envelopes, account, accounts = [], period } = state.dashboard;

  renderPeriodNavLabels();

  const selectedAcct =
    state.selectedAccountId !== 'all'
      ? accounts.find((a) => a.id === state.selectedAccountId) ?? null
      : null;

  const acctTx = selectedAcct
    ? transactions.filter((t) => t.account_id === selectedAcct.id)
    : transactions;

  const displayTitle = selectedAcct ? selectedAcct.name : accounts.length > 1 ? 'All accounts' : account.name || 'Bank account';
  const displayBalance = selectedAcct ? selectedAcct.balance : account.balance;
  const openingBalance = selectedAcct ? selectedAcct.opening_balance : account.opening_balance ?? 0;
  const showAccountBadge = !selectedAcct && accounts.length > 1;
  const accountNameById = new Map(accounts.map((a) => [a.id, a.name]));

  els.accountTitle.textContent = displayTitle;
  els.editAccountBtn.hidden = !selectedAcct?.is_manual;
  els.addTxBtn.disabled = accounts.length === 0;
  els.accountBalance.textContent = fmt(displayBalance);
  els.accountBalance.classList.toggle('negative', displayBalance < 0);

  // Filter chips
  els.filterAllBtn.classList.toggle('active', state.txFilter === 'all');
  els.filterUncategorizedBtn.classList.toggle('active', state.txFilter === 'uncategorized');
  const uncatInView = acctTx.filter((t) => t.envelope_id === null && !isTransferTx(t)).length;
  els.uncatChipCount.textContent = String(uncatInView);

  const filterEnv =
    state.txFilter === 'envelope' ? findEnvelope(state.selectedEnvelopeFilterId) : null;
  if (filterEnv) {
    els.filterEnvelopeChip.hidden = false;
    els.filterEnvelopeChip.textContent = `Category: ${filterEnv.name}  ✕`;
  } else {
    els.filterEnvelopeChip.hidden = true;
  }

  // Running balances (ascending through the period from the opening balance)
  const balances = new Map();
  let running = openingBalance;
  for (let i = acctTx.length - 1; i >= 0; i -= 1) {
    running += acctTx[i].amount;
    balances.set(acctTx[i].id, running);
  }

  const envById = new Map(envelopes.map((e) => [e.id, e]));
  const query = state.searchQuery.trim().toLowerCase();

  const filtered = acctTx.filter((tx) => {
    if (state.txFilter === 'uncategorized' && (tx.envelope_id !== null || isTransferTx(tx))) return false;
    if (state.txFilter === 'envelope' && tx.envelope_id !== state.selectedEnvelopeFilterId) return false;
    if (query) {
      const envName = tx.envelope_id ? envById.get(tx.envelope_id)?.name || '' : '';
      const transferName = tx.transfer_account_id
        ? `transfer ${accountNameById.get(tx.transfer_account_id) || ''}`
        : '';
      const hay = `${fmtDate(tx.date)} ${tx.date} ${tx.payee} ${tx.notes} ${tx.account_name || ''} ${envName} ${transferName}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    els.txTbody.innerHTML = '';
    els.txEmpty.hidden = false;
    els.txEmpty.innerHTML =
      acctTx.length === 0
        ? selectedAcct?.is_manual
          ? `No transactions between ${escapeHtml(fmtRange(period.start_date, period.end_date))}. Click <strong>+ Add transaction</strong> above or transfer money from another account.`
          : `No transactions between ${escapeHtml(fmtRange(period.start_date, period.end_date))}. Click <strong>Bank Sync</strong> or <strong>+ Add transaction</strong>.`
        : 'No transactions match this filter.';
    return;
  }
  els.txEmpty.hidden = true;

  els.txTbody.innerHTML = filtered
    .map((tx) => {
      const env = tx.envelope_id ? envById.get(tx.envelope_id) : null;
      const transferTargetName = tx.transfer_account_id
        ? accountNameById.get(tx.transfer_account_id) || 'Account'
        : null;
      const isStarting = /^starting balance$/i.test(tx.payee || '');
      const payment = tx.amount < 0 ? fmt(-tx.amount) : '';
      const deposit = tx.amount > 0 ? fmt(tx.amount) : '';
      const bal = balances.get(tx.id) ?? 0;
      const acctTag =
        showAccountBadge && tx.account_name
          ? `<span class="acct-badge">${escapeHtml(tx.account_name)}</span>`
          : '';

      let categoryBtnHtml;
      if (transferTargetName) {
        categoryBtnHtml = `
          <button type="button" class="cat-cell-btn transfer" data-action="pick-category" data-tx-id="${escapeHtml(tx.id)}" title="${escapeHtml(`Transfer with ${transferTargetName}`)}">
            <svg><use href="#i-transfer" /></svg>
            <span>Transfer: ${escapeHtml(transferTargetName)}</span>
          </button>
        `;
      } else {
        categoryBtnHtml = `
          <button type="button" class="cat-cell-btn ${env ? '' : 'uncategorized'}" data-action="pick-category" data-tx-id="${escapeHtml(tx.id)}">
            <span>${env ? escapeHtml(env.name) : 'Categorize'}</span>
          </button>
        `;
      }

      const actionsHtml = tx.is_manual
        ? `
          <div class="tx-row-actions">
            <button type="button" class="icon-btn tx-action-btn" data-action="edit-tx" data-tx-id="${escapeHtml(tx.id)}" title="Edit transaction">
              <svg><use href="#i-pencil" /></svg>
            </button>
            <button type="button" class="icon-btn tx-action-btn danger" data-action="delete-tx" data-tx-id="${escapeHtml(tx.id)}" title="Delete transaction">
              <svg><use href="#i-trash" /></svg>
            </button>
          </div>
        `
        : '';

      return `
        <tr data-tx-id="${escapeHtml(tx.id)}">
          <td class="rc-date">${escapeHtml(fmtDate(tx.date))}</td>
          <td class="rc-payee ${isStarting ? 'payee-starting' : ''}" title="${escapeHtml(tx.payee)}">${escapeHtml(tx.payee || '')}${acctTag}</td>
          <td class="rc-notes" title="${escapeHtml(tx.notes)}">${escapeHtml(tx.notes || '')}</td>
          <td class="rc-category rc-category-cell">${categoryBtnHtml}</td>
          <td class="rc-amt num">${payment}</td>
          <td class="rc-amt rc-deposit num">${deposit}</td>
          <td class="rc-amt rc-balance num" style="${bal < 0 ? 'color: var(--red)' : ''}">${fmt(bal)}</td>
          <td class="rc-actions">${actionsHtml}</td>
        </tr>
      `;
    })
    .join('');
}

/* ---------- Category picker (Actual-style autocomplete) ---------- */
const picker = { txId: null, anchor: null, items: [], highlight: 0 };

function openCategoryPicker(anchor, txId) {
  closeCategoryPicker();
  const tx = state.dashboard?.transactions.find((t) => t.id === txId);
  if (!tx) return;

  picker.txId = txId;
  picker.anchor = anchor;
  anchor.classList.add('open');
  anchor.closest('tr')?.classList.add('selected');

  els.catPicker.hidden = false;
  const rect = anchor.getBoundingClientRect();
  const width = Math.max(310, rect.width);
  const height = 340;
  let left = Math.min(rect.left, window.innerWidth - width - 8);
  let top = rect.bottom + 2;
  if (top + height > window.innerHeight - 8) {
    top = Math.max(8, rect.top - height - 2);
  }
  els.catPicker.style.left = `${Math.max(8, left)}px`;
  els.catPicker.style.top = `${top}px`;
  els.catPicker.style.width = `${width}px`;

  els.catPickerInput.value = '';
  renderPickerList('', tx.envelope_id);
  els.catPickerInput.focus();
}

function closeCategoryPicker() {
  if (picker.anchor) {
    picker.anchor.classList.remove('open');
    picker.anchor.closest('tr')?.classList.remove('selected');
  }
  picker.txId = null;
  picker.anchor = null;
  picker.items = [];
  els.catPicker.hidden = true;
}

function renderPickerList(query, currentEnvelopeId = undefined) {
  const tx = state.dashboard?.transactions.find((t) => t.id === picker.txId);
  const currentTransferAcctId = tx?.transfer_account_id ?? null;
  const selectedId =
    currentTransferAcctId !== null
      ? null
      : currentEnvelopeId !== undefined
        ? currentEnvelopeId
        : tx?.envelope_id ?? null;
  const q = query.trim().toLowerCase();
  const groups = groupEnvelopes(state.dashboard?.envelopes ?? []);
  const accounts = getAccountsList();

  const items = [];
  const html = [];

  if (!q || 'uncategorized'.includes(q)) {
    const isSelected = currentTransferAcctId === null && selectedId === null;
    items.push({ type: 'uncategorized', id: null });
    html.push(
      `<div class="cp-item cp-special ${isSelected ? 'selected' : ''}" data-idx="${items.length - 1}">Uncategorized</div>`,
    );
  }

  // Transfer options to any other open account
  const otherAccounts = tx?.account_id
    ? accounts.filter((a) => a.id !== tx.account_id)
    : [];
  const matchingTransfers = otherAccounts.filter((a) => {
    if (!q) return true;
    const text = `transfer transfer to ${a.name} transfer from ${a.name}`.toLowerCase();
    return text.includes(q);
  });

  if (matchingTransfers.length > 0) {
    html.push('<div class="cp-group">Transfer</div>');
    for (const acc of matchingTransfers) {
      items.push({ type: 'transfer', accountId: acc.id, accountName: acc.name });
      const isSelected = currentTransferAcctId === acc.id;
      const dirWord = tx && tx.amount < 0 ? 'to' : 'from';
      const label = `Transfer ${dirWord} ${acc.name}`;
      html.push(
        `<div class="cp-item cp-transfer ${isSelected ? 'selected' : ''}" data-idx="${items.length - 1}" title="${escapeHtml(`Move balance ${dirWord} ${acc.name} without affecting budget`)}"><span class="cp-transfer-label"><svg><use href="#i-transfer" /></svg><span class="cp-item-name">${escapeHtml(label)}</span></span><span class="cp-item-bal num">${fmt(acc.balance)}</span></div>`,
      );
    }
  }

  for (const group of groups) {
    const groupMatches = q && group.name.toLowerCase().includes(q);
    const matching = group.envelopes.filter(
      (e) => !q || groupMatches || e.name.toLowerCase().includes(q),
    );
    if (matching.length === 0) continue;
    html.push(`<div class="cp-group">${escapeHtml(group.name)}</div>`);
    for (const env of matching) {
      items.push({ type: 'envelope', id: env.id });
      const balHtml = env.is_income
        ? ''
        : `<span class="cp-item-bal num ${balanceClass(env.remaining_amount)}">${fmt(env.remaining_amount)}</span>`;
      const tooltip = env.is_income
        ? env.name
        : `${env.name} — ${fmt(env.remaining_amount)} left`;
      const isSelected = currentTransferAcctId === null && selectedId === env.id;
      html.push(
        `<div class="cp-item ${isSelected ? 'selected' : ''}" data-idx="${items.length - 1}" title="${escapeHtml(tooltip)}"><span class="cp-item-name">${escapeHtml(env.name)}</span>${balHtml}</div>`,
      );
    }
  }

  if (items.length === 0) {
    html.push('<div class="cp-empty">No matching categories or accounts</div>');
  }

  picker.items = items;
  if (q) {
    const firstReal = items.findIndex((it) => it.type !== 'uncategorized');
    picker.highlight = firstReal >= 0 ? firstReal : 0;
  } else {
    const selIdx = items.findIndex((it) =>
      currentTransferAcctId
        ? it.type === 'transfer' && it.accountId === currentTransferAcctId
        : it.type === 'envelope'
          ? it.id === selectedId
          : it.type === 'uncategorized' && selectedId === null,
    );
    picker.highlight = selIdx >= 0 ? selIdx : 0;
  }

  els.catPickerList.innerHTML = html.join('');
  updatePickerHighlight(true);
}

function updatePickerHighlight(scroll) {
  const nodes = els.catPickerList.querySelectorAll('.cp-item');
  nodes.forEach((n) => n.classList.toggle('highlighted', Number(n.dataset.idx) === picker.highlight));
  if (scroll) {
    const node = els.catPickerList.querySelector(`.cp-item[data-idx="${picker.highlight}"]`);
    node?.scrollIntoView({ block: 'nearest' });
  }
}

async function selectPickerItem(idx) {
  const item = picker.items[idx];
  const txId = picker.txId;
  if (!item || !txId) return;
  closeCategoryPicker();

  const tx = state.dashboard?.transactions.find((t) => t.id === txId);
  if (tx) {
    if (item.type === 'transfer' && tx.transfer_account_id === item.accountId) return;
    if (item.type === 'envelope' && !tx.transfer_account_id && tx.envelope_id === item.id) return;
    if (item.type === 'uncategorized' && !tx.transfer_account_id && tx.envelope_id === null) return;
  }

  const payload =
    item.type === 'transfer'
      ? { transfer_account_id: item.accountId }
      : { envelope_id: item.type === 'envelope' ? item.id : null, transfer_account_id: null };

  try {
    await apiFetch(`/api/transactions/${encodeURIComponent(txId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    await loadConfig();
    await loadDashboard(state.selectedPeriodId);
    if (item.type === 'transfer') {
      showToast(`Transferred with ${item.accountName} (budget unchanged).`, 'success');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

const FULL_MONTHS = [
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

function monthKeyLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return `${FULL_MONTHS[m - 1]} ${y}`;
}

function updateLinkAdjacentPreview() {
  if (!state.dashboard || !els.periodFormId.value) return;
  const p = state.dashboard.period;
  const linked = els.linkAdjacentCheck.checked;
  const newStart = els.periodStart.value;
  const newEnd = els.periodEnd.value;

  if (!linked) {
    els.linkAdjacentPreview.textContent =
      'Only this period will be updated (adjacent months will not change).';
    return;
  }

  const baseKey = p.period_key || state.activeMonthKey || paycheckMonthKeyForDate(p.end_date);
  const nextLabel = monthKeyLabel(shiftMonthKey(baseKey, 1));
  const prevLabel = monthKeyLabel(shiftMonthKey(baseKey, -1));
  const notes = [];

  if (newEnd && /^\d{4}-\d{2}-\d{2}$/.test(newEnd)) {
    const nextStart = addDaysIso(newEnd, 1);
    notes.push(`${nextLabel} starts ${shortDateFormatter.format(isoToDate(nextStart))}`);
  }
  if (newStart && newStart !== p.start_date && /^\d{4}-\d{2}-\d{2}$/.test(newStart)) {
    const prevEnd = addDaysIso(newStart, -1);
    notes.push(`${prevLabel} ends ${shortDateFormatter.format(isoToDate(prevEnd))}`);
  }

  els.linkAdjacentPreview.textContent =
    notes.length > 0
      ? `Border sync: ${notes.join(' · ')}. Transactions automatically move to the matching period.`
      : 'Editing start or end date keeps adjacent months seamlessly connected.';
}

/* ---------- Modals ---------- */
function openPeriodModal(mode, focusField = 'name') {
  if (mode === 'edit' && state.dashboard) {
    const p = state.dashboard.period;
    els.periodModalTitle.textContent = `Edit ${p.name}`;
    els.periodFormId.value = String(p.id);
    els.periodName.value = p.name;
    els.periodStart.value = p.start_date;
    els.periodEnd.value = p.end_date;
    els.periodIncome.value = centsToInput(p.allocated_income);
    els.copyEnvelopesWrap.hidden = true;
    els.linkAdjacentWrap.hidden = false;
    els.linkAdjacentCheck.checked = true;
    els.deletePeriodBtn.hidden = false;
    updateLinkAdjacentPreview();
  } else {
    els.periodModalTitle.textContent = 'New period';
    els.periodFormId.value = '';
    els.periodName.value = '';
    els.linkAdjacentWrap.hidden = true;

    if (state.periods.length > 0) {
      const latest = state.periods[0];
      const nextStart = addDaysIso(latest.end_date, 1);
      els.periodStart.value = nextStart;
      els.periodEnd.value = addDaysIso(nextStart, 29);
      els.periodIncome.value = centsToInput(latest.allocated_income);
      els.copyEnvelopesWrap.hidden = false;
      els.copyEnvelopesCheck.checked = true;
      els.copyEnvelopesSelect.innerHTML = state.periods
        .map(
          (p) =>
            `<option value="${p.id}" ${p.id === state.selectedPeriodId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`,
        )
        .join('');
    } else {
      const start = todayIso();
      els.periodStart.value = start;
      els.periodEnd.value = addDaysIso(start, 29);
      els.periodIncome.value = '0.00';
      els.copyEnvelopesWrap.hidden = true;
    }
    els.deletePeriodBtn.hidden = true;
  }

  els.periodModal.showModal();
  if (focusField === 'end') {
    els.periodEnd.focus();
  } else {
    els.periodName.focus();
  }
}

function openEnvelopeModal(envelopeId, presetGroup = '') {
  if (!state.dashboard) return;

  if (envelopeId === null) {
    els.envelopeModalTitle.textContent = 'New category';
    els.envelopeFormId.value = '';
    els.envelopeEditGroup.value = presetGroup === 'Other' ? '' : presetGroup;
    els.envelopeEditName.value = '';
    els.envelopeEditAmount.value = '0.00';
    els.deleteEnvelopeBtn.hidden = true;
  } else {
    const env = findEnvelope(envelopeId);
    if (!env) return;
    els.envelopeModalTitle.textContent = 'Edit category';
    els.envelopeFormId.value = String(env.id);
    els.envelopeEditGroup.value = env.group_name || '';
    els.envelopeEditName.value = env.name;
    els.envelopeEditAmount.value = centsToInput(env.assigned_amount);
    els.deleteEnvelopeBtn.hidden = false;
  }

  els.envelopeModal.showModal();
  els.envelopeEditName.focus();
}

/* ---------- Account modal ---------- */
function openAccountModal(accountId = null) {
  closeCategoryPicker();
  closeMonthPicker();

  if (accountId === null) {
    els.accountModalTitle.textContent = 'New account';
    els.accountFormId.value = '';
    els.accountFormName.value = '';
    els.accountStartingBalance.value = '0.00';
    els.accountStartingDate.value = todayIso();
    els.accountStartingFields.hidden = false;
    els.accountStartingHint.hidden = false;
    els.deleteAccountBtn.hidden = true;
  } else {
    const acc = getAccountsList().find((a) => a.id === accountId);
    if (!acc || !acc.is_manual) return;
    els.accountModalTitle.textContent = `Edit ${acc.name}`;
    els.accountFormId.value = acc.id;
    els.accountFormName.value = acc.name;
    els.accountStartingFields.hidden = true;
    els.accountStartingHint.hidden = true;
    els.deleteAccountBtn.hidden = false;
  }

  els.accountModal.showModal();
  els.accountFormName.focus();
}

/* ---------- Transaction modal ---------- */
let txModalType = 'payment'; // 'payment' | 'deposit' | 'transfer'

function populateTxTransferTargets(preferredTargetId = '') {
  const accounts = getAccountsList();
  const sourceId = els.txFormAccount.value;
  const targets = accounts.filter((a) => a.id !== sourceId);
  els.txFormTransferAccount.innerHTML = targets
    .map(
      (a) =>
        `<option value="${escapeHtml(a.id)}" ${a.id === preferredTargetId ? 'selected' : ''}>${escapeHtml(a.name)}</option>`,
    )
    .join('');

  if (txModalType === 'transfer') {
    const targetName = targets.find((a) => a.id === els.txFormTransferAccount.value)?.name || '';
    els.txFormPayee.placeholder = targetName ? `Transfer to ${targetName}` : 'Optional';
  }
}

function setTxModalType(type) {
  const accounts = getAccountsList();
  if (type === 'transfer' && accounts.length < 2) {
    showToast('Add a second account first to record transfers.', 'info');
    return;
  }
  txModalType = type;
  els.txTypeBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.txType === type);
    if (btn.dataset.txType === 'transfer') {
      btn.disabled = accounts.length < 2;
    }
  });

  const isTransfer = type === 'transfer';
  els.txTransferTargetWrap.hidden = !isTransfer;
  els.txCategoryWrap.hidden = isTransfer;
  els.txFormAccountLabel.textContent = isTransfer ? 'From account' : 'Account';
  els.txFormPayee.required = !isTransfer;
  if (isTransfer) {
    populateTxTransferTargets(els.txFormTransferAccount.value);
  } else {
    els.txFormPayee.placeholder = type === 'deposit' ? 'e.g. Refund or friend' : 'e.g. Albert Heijn';
  }
}

function populateTxCategories(selectedEnvelopeId = null) {
  const groups = groupEnvelopes(state.dashboard?.envelopes ?? []);
  const parts = ['<option value="">Uncategorized</option>'];
  for (const group of groups) {
    const opts = group.envelopes
      .map(
        (env) =>
          `<option value="${env.id}" ${env.id === selectedEnvelopeId ? 'selected' : ''}>${escapeHtml(env.name)}</option>`,
      )
      .join('');
    parts.push(`<optgroup label="${escapeHtml(group.name)}">${opts}</optgroup>`);
  }
  els.txFormCategory.innerHTML = parts.join('');
}

function defaultDateForCurrentPeriod() {
  const today = todayIso();
  const period = state.dashboard?.period;
  if (!period) return today;
  if (today >= period.start_date && today <= period.end_date) return today;
  return period.end_date;
}

function openTxModal(txId = null) {
  closeCategoryPicker();
  closeMonthPicker();

  const accounts = getAccountsList();
  if (accounts.length === 0) {
    showToast('Add an account first.', 'info');
    return;
  }

  const tx = txId ? state.dashboard?.transactions.find((t) => t.id === txId) ?? null : null;
  if (txId && (!tx || !tx.is_manual)) return;

  // Populate account dropdown
  const scopedAcct =
    !tx && state.selectedAccountId !== 'all'
      ? accounts.find((a) => a.id === state.selectedAccountId) ?? null
      : null;

  let defaultAcctId;
  if (tx) {
    defaultAcctId = tx.account_id || accounts[0].id;
  } else if (scopedAcct) {
    defaultAcctId = scopedAcct.id;
  } else {
    defaultAcctId = accounts.find((a) => a.is_manual)?.id || accounts[0].id;
  }

  els.txAccountWrap.hidden = Boolean(scopedAcct);

  els.txFormAccount.innerHTML = accounts
    .map(
      (a) =>
        `<option value="${escapeHtml(a.id)}" ${a.id === defaultAcctId ? 'selected' : ''}>${escapeHtml(a.name)}</option>`,
    )
    .join('');

  populateTxCategories(tx?.envelope_id ?? null);

  if (tx) {
    els.txModalTitle.textContent = 'Edit transaction';
    els.txFormId.value = tx.id;
    els.txFormDate.value = tx.date;
    els.txFormPayee.value = tx.payee || '';
    els.txFormNotes.value = tx.notes || '';
    els.txFormAmount.value = centsToInput(Math.abs(tx.amount));
    els.deleteTxBtn.hidden = false;

    if (tx.transfer_account_id) {
      // If editing the receiving leg (positive amount), show source/target consistently from From -> To
      if (tx.amount > 0) {
        els.txFormAccount.value = tx.transfer_account_id;
        setTxModalType('transfer');
        populateTxTransferTargets(tx.account_id || '');
      } else {
        setTxModalType('transfer');
        populateTxTransferTargets(tx.transfer_account_id);
      }
    } else {
      setTxModalType(tx.amount > 0 ? 'deposit' : 'payment');
    }
  } else {
    els.txModalTitle.textContent = scopedAcct
      ? `Add transaction — ${scopedAcct.name}`
      : 'Add transaction';
    els.txFormId.value = '';
    els.txFormDate.value = defaultDateForCurrentPeriod();
    els.txFormPayee.value = '';
    els.txFormNotes.value = '';
    els.txFormAmount.value = '';
    els.deleteTxBtn.hidden = true;
    setTxModalType('payment');
    populateTxTransferTargets();
  }

  els.txModal.showModal();
  if (tx) {
    els.txFormAmount.focus();
    els.txFormAmount.select();
  } else {
    els.txFormPayee.focus();
  }
}

async function handleDeleteTransaction(txId) {
  const tx = state.dashboard?.transactions.find((t) => t.id === txId);
  if (!tx || !tx.is_manual) return;

  const isTransfer = isTransferTx(tx);
  const msg = isTransfer
    ? `Delete this transfer (${fmt(Math.abs(tx.amount))})? If the other side is synced from your bank, it will be unlinked and marked uncategorized.`
    : `Delete "${tx.payee || 'transaction'}" (${fmt(Math.abs(tx.amount))})?`;

  if (!window.confirm(msg)) return;

  try {
    const res = await apiFetch(`/api/transactions/${encodeURIComponent(txId)}`, {
      method: 'DELETE',
    });
    if (els.txModal.open) els.txModal.close();
    await loadConfig();
    await loadDashboard(state.selectedPeriodId);
    if (res?.unlinkedId) {
      showToast('Transfer removed. Bank transaction is now uncategorized.', 'info');
    } else if (isTransfer) {
      showToast('Transfer deleted.', 'info');
    } else {
      showToast('Transaction deleted.', 'info');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* ---------- Sync & import ---------- */
function setSyncing(syncing) {
  state.syncing = syncing;
  els.syncBtn.disabled = syncing;
  els.accountSyncBtn.disabled = syncing;
  els.emptySyncBtn.disabled = syncing;
  els.syncIcon.classList.toggle('spinning', syncing);
  els.syncBtnLabel.textContent = syncing ? 'Syncing…' : 'Sync Bank';
}

async function handleSyncBank() {
  if (state.syncing) return;
  setSyncing(true);
  try {
    const res = await apiFetch('/api/sync', { method: 'POST' });
    await loadConfig();
    await refreshPeriods(state.selectedPeriodId);

    const parts = [res.importedCount === 1 ? '1 new transaction' : `${res.importedCount} new transactions`];
    if (res.envelopesCreatedCount > 0) parts.push(`${res.envelopesCreatedCount} categories added`);
    if (res.autoCategorizedCount > 0) parts.push(`${res.autoCategorizedCount} auto-categorized`);

    if (res.bankSyncError) {
      showToast(`Bank sync warning: ${res.bankSyncError}. Loaded from Actual: ${parts.join(', ')}.`, 'warning', 7000);
    } else {
      showToast(`Synced ${res.accountName || 'account'}: ${parts.join(', ')}.`, 'success');
    }
  } catch (err) {
    showToast(`Sync failed: ${err.message}`, 'error', 7000);
  } finally {
    setSyncing(false);
  }
}

async function selectPeriod(id) {
  if (!Number.isFinite(id)) return;
  state.selectedPeriodId = id;
  if (state.txFilter === 'envelope') {
    state.txFilter = 'all';
    state.selectedEnvelopeFilterId = null;
  }
  closeCategoryPicker();
  try {
    await loadDashboard(id);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/* ==========================================================
   Event listeners
   ========================================================== */
window.addEventListener('hashchange', applyHash);

document.querySelectorAll('[data-nav="account"]').forEach((link) => {
  link.addEventListener('click', () => {
    state.selectedAccountId = 'all';
    state.txFilter = 'all';
    state.selectedEnvelopeFilterId = null;
    state.searchQuery = '';
    els.txSearch.value = '';
    if (location.hash === '#account') renderAll();
  });
});

els.sbAccountList.addEventListener('click', (e) => {
  const link = e.target.closest('[data-account-id]');
  if (!link) return;
  state.selectedAccountId = link.dataset.accountId;
  state.txFilter = 'all';
  state.selectedEnvelopeFilterId = null;
  state.searchQuery = '';
  els.txSearch.value = '';
  if (location.hash === '#account') renderAll();
});

els.sbUncatItem.addEventListener('click', () => {
  state.selectedAccountId = 'all';
});

els.themeToggleBtn.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('ytbd-theme', next);
  renderThemeButton();
});

els.privacyBtn.addEventListener('click', () => {
  const on = document.documentElement.classList.toggle('privacy');
  localStorage.setItem('ytbd-privacy', on ? '1' : '0');
});

els.syncBtn.addEventListener('click', handleSyncBank);
els.accountSyncBtn.addEventListener('click', handleSyncBank);
els.emptySyncBtn.addEventListener('click', handleSyncBank);
els.emptyCreatePeriodBtn.addEventListener('click', () => openPeriodModal('create'));

// Period & Agenda navigation (infinite past & future)
els.periodPrevBtn.addEventListener('click', () => stepPeriod(-1));
els.periodNextBtn.addEventListener('click', () => stepPeriod(1));
els.agendaPrevBtn.addEventListener('click', () => stepPeriod(-1));
els.agendaNextBtn.addEventListener('click', () => stepPeriod(1));
els.accountPrevBtn.addEventListener('click', () => stepPeriod(-1));
els.accountNextBtn.addEventListener('click', () => stepPeriod(1));
els.periodTodayBtn.addEventListener('click', () => {
  if (state.currentMonthKey) goToMonth(state.currentMonthKey);
});

els.periodPickerBtn.addEventListener('click', () => openMonthPicker(els.periodPickerBtn));
els.accountPeriodPickerBtn.addEventListener('click', () =>
  openMonthPicker(els.accountPeriodPickerBtn),
);

els.monthStrip.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-month-key]');
  if (btn) goToMonth(btn.dataset.monthKey);
});

els.agendaGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-ag-date]');
  if (!btn) return;
  const iso = btn.dataset.agDate;
  if (btn.dataset.inPeriod === '0') {
    goToMonth(paycheckMonthKeyForDate(iso));
  } else if (btn.dataset.hasTx === '1') {
    state.txFilter = 'all';
    state.selectedEnvelopeFilterId = null;
    state.searchQuery = fmtDate(iso);
    els.txSearch.value = fmtDate(iso);
    navigate('account');
  }
});

// Month/Year picker popover events
els.mpPrevYear.addEventListener('click', () => {
  monthPickerState.year -= 1;
  renderMonthPicker();
});
els.mpNextYear.addEventListener('click', () => {
  monthPickerState.year += 1;
  renderMonthPicker();
});
els.mpGrid.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-mp-month]');
  if (btn) goToMonth(btn.dataset.mpMonth);
});
els.mpTodayBtn.addEventListener('click', () => {
  if (state.currentMonthKey) goToMonth(state.currentMonthKey);
});
document.addEventListener('mousedown', (e) => {
  if (els.monthPicker.hidden) return;
  if (els.monthPicker.contains(e.target) || monthPickerState.anchor?.contains(e.target)) return;
  closeMonthPicker();
});

els.editPeriodBtn.addEventListener('click', () => openPeriodModal('edit', 'end'));
els.copyPrevBudgetBtn.addEventListener('click', async () => {
  if (state.selectedPeriodId === null) return;
  if (state.copyPreview && state.copyPreview.periodId === state.selectedPeriodId) {
    state.copyPreview = null;
    renderBudget();
    return;
  }
  try {
    const preview = await apiFetch(
      `/api/periods/${state.selectedPeriodId}/copy-previous-budget/preview`,
    );
    state.copyPreview = {
      periodId: state.selectedPeriodId,
      previous_period: preview.previous_period,
      itemsByEnvId: new Map(preview.items.map((item) => [item.envelope_id, item.previous_amount])),
    };
    renderBudget();
  } catch (err) {
    showToast(err.message, 'error');
  }
});

els.copyPreviewNoBtn.addEventListener('click', () => {
  state.copyPreview = null;
  renderBudget();
});

els.copyPreviewYesBtn.addEventListener('click', async () => {
  if (state.selectedPeriodId === null || state.copyApplying) return;
  state.copyApplying = true;
  els.copyPreviewYesBtn.disabled = true;
  els.copyPreviewNoBtn.disabled = true;
  try {
    const res = await apiFetch(`/api/periods/${state.selectedPeriodId}/copy-previous-budget`, {
      method: 'POST',
    });
    const prevName = state.copyPreview?.previous_period?.name || 'previous period';
    state.copyPreview = null;
    await loadDashboard(state.selectedPeriodId);
    showToast(`Copied budgeted amounts for ${res.updatedCount} categories from ${prevName}.`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    state.copyApplying = false;
    if (state.copyPreview) {
      els.copyPreviewYesBtn.disabled = false;
      els.copyPreviewNoBtn.disabled = false;
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !state.copyPreview) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (
    els.periodModal.open ||
    els.envelopeModal.open ||
    els.accountModal.open ||
    els.txModal.open ||
    !els.catPicker.hidden ||
    !els.monthPicker.hidden
  ) {
    return;
  }
  state.copyPreview = null;
  renderBudget();
});
els.agendaEditDatesBtn.addEventListener('click', () => openPeriodModal('edit', 'end'));
els.periodStart.addEventListener('input', updateLinkAdjacentPreview);
els.periodEnd.addEventListener('input', updateLinkAdjacentPreview);
els.linkAdjacentCheck.addEventListener('change', updateLinkAdjacentPreview);
els.uncatNotice.addEventListener('click', () => navigate('uncategorized'));
els.availableFunds.addEventListener('click', startAvailableFundsEdit);
els.addGroupBtn.addEventListener('click', () => openEnvelopeModal(null));

els.useInflowsBtn.addEventListener('click', async () => {
  if (!state.dashboard) return;
  const inflows = state.dashboard.summary.period_inflows;
  try {
    await apiFetch(`/api/periods/${state.dashboard.period.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ allocated_income: inflows }),
    });
    await refreshPeriods(state.dashboard.period.id);
    showToast(`Available funds set to ${fmt(inflows)}.`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Budget table interactions
els.budgetTbody.addEventListener('click', (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const groupRow = actionEl.closest('tr.bt-group');
  const catRow = actionEl.closest('tr.bt-cat');

  if (action === 'toggle-group' && groupRow) {
    const name = groupRow.dataset.group;
    if (state.collapsedGroups.has(name)) state.collapsedGroups.delete(name);
    else state.collapsedGroups.add(name);
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...state.collapsedGroups]));
    renderBudget();
  } else if (action === 'add-category' && groupRow) {
    e.stopPropagation();
    openEnvelopeModal(null, groupRow.dataset.group);
  } else if (action === 'edit-category' && catRow) {
    openEnvelopeModal(Number(catRow.dataset.envId));
  } else if (action === 'edit-budget' && catRow) {
    if (!actionEl.classList.contains('editing')) startBudgetEdit(Number(catRow.dataset.envId));
  } else if (action === 'show-category-tx' && catRow) {
    state.selectedAccountId = 'all';
    state.txFilter = 'envelope';
    state.selectedEnvelopeFilterId = Number(catRow.dataset.envId);
    state.searchQuery = '';
    els.txSearch.value = '';
    navigate('account');
  }
});

// Register interactions
els.txTbody.addEventListener('click', (e) => {
  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const txId = actionEl.dataset.txId;
  if (!txId) return;

  if (action === 'pick-category') {
    if (picker.anchor === actionEl) {
      closeCategoryPicker();
      return;
    }
    openCategoryPicker(actionEl, txId);
  } else if (action === 'edit-tx') {
    openTxModal(txId);
  } else if (action === 'delete-tx') {
    handleDeleteTransaction(txId);
  }
});

// Account & manual transaction buttons
els.addAccountBtn.addEventListener('click', () => openAccountModal(null));
els.editAccountBtn.addEventListener('click', () => {
  if (state.selectedAccountId && state.selectedAccountId !== 'all') {
    openAccountModal(state.selectedAccountId);
  }
});
els.addTxBtn.addEventListener('click', () => openTxModal(null));

els.filterAllBtn.addEventListener('click', () => {
  state.txFilter = 'all';
  state.selectedEnvelopeFilterId = null;
  if (location.hash === '#uncategorized') navigate('account');
  else renderAll();
});

els.filterUncategorizedBtn.addEventListener('click', () => navigate('uncategorized'));

els.filterEnvelopeChip.addEventListener('click', () => {
  state.txFilter = 'all';
  state.selectedEnvelopeFilterId = null;
  renderAll();
});

els.txSearch.addEventListener('input', () => {
  state.searchQuery = els.txSearch.value;
  renderAccount();
});

// Category picker interactions
els.catPickerInput.addEventListener('input', () => renderPickerList(els.catPickerInput.value));
els.catPickerInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (picker.items.length) picker.highlight = (picker.highlight + 1) % picker.items.length;
    updatePickerHighlight(true);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (picker.items.length) {
      picker.highlight = (picker.highlight - 1 + picker.items.length) % picker.items.length;
    }
    updatePickerHighlight(true);
  } else if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    if (picker.items.length) selectPickerItem(picker.highlight);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    const anchor = picker.anchor;
    closeCategoryPicker();
    anchor?.focus();
  }
});
els.catPickerList.addEventListener('mousemove', (e) => {
  const item = e.target.closest('.cp-item');
  if (!item) return;
  const idx = Number(item.dataset.idx);
  if (idx !== picker.highlight) {
    picker.highlight = idx;
    updatePickerHighlight(false);
  }
});
els.catPickerList.addEventListener('mousedown', (e) => {
  e.preventDefault(); // keep focus in input
  const item = e.target.closest('.cp-item');
  if (item) selectPickerItem(Number(item.dataset.idx));
});
document.addEventListener('mousedown', (e) => {
  if (els.catPicker.hidden) return;
  if (els.catPicker.contains(e.target) || picker.anchor?.contains(e.target)) return;
  closeCategoryPicker();
});
document.querySelector('.view-container').addEventListener('scroll', () => {
  if (!els.catPicker.hidden) closeCategoryPicker();
  if (!els.monthPicker.hidden) closeMonthPicker();
});
window.addEventListener(
  'scroll',
  () => {
    if (!els.catPicker.hidden) closeCategoryPicker();
    if (!els.monthPicker.hidden) closeMonthPicker();
  },
  { passive: true },
);
window.addEventListener('resize', () => {
  if (!els.catPicker.hidden) closeCategoryPicker();
  if (!els.monthPicker.hidden) closeMonthPicker();
});

// Period modal
els.closePeriodModal.addEventListener('click', () => els.periodModal.close());
els.cancelPeriodBtn.addEventListener('click', () => els.periodModal.close());

els.periodForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const idStr = els.periodFormId.value;
  const allocatedCents = parseMoneyToCents(els.periodIncome.value, { allowEmpty: true });
  if (allocatedCents === null) {
    showToast('Enter a valid non-negative amount (e.g. 2500.00).', 'error');
    return;
  }

  const payload = {
    name: els.periodName.value.trim(),
    start_date: els.periodStart.value,
    end_date: els.periodEnd.value,
    allocated_income: allocatedCents,
  };

  try {
    if (idStr) {
      payload.linkAdjacent = els.linkAdjacentCheck.checked;
      const res = await apiFetch(`/api/periods/${idStr}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      els.periodModal.close();
      await refreshPeriods(Number(idStr));
      const adjusted = (res.adjustedNeighbors || []).map(
        (n) => `${n.name} (${fmtRange(n.start_date, n.end_date)})`,
      );
      showToast(
        adjusted.length > 0
          ? `Period updated · Auto-adjusted ${adjusted.join(', ')}.`
          : 'Period updated.',
        'success',
      );
    } else {
      if (!els.copyEnvelopesWrap.hidden && els.copyEnvelopesCheck.checked) {
        payload.copyFromPeriodId = Number(els.copyEnvelopesSelect.value) || null;
      }
      const { period } = await apiFetch('/api/periods', { method: 'POST', body: JSON.stringify(payload) });
      els.periodModal.close();
      await refreshPeriods(period.id);
      if (state.view !== 'budget') navigate('budget');
      showToast(`Created "${period.name}".`, 'success');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
});

els.deletePeriodBtn.addEventListener('click', async () => {
  const idStr = els.periodFormId.value;
  if (!idStr) return;
  if (!window.confirm('Delete this period and its categories? Synced bank transactions are kept.')) return;
  try {
    await apiFetch(`/api/periods/${idStr}`, { method: 'DELETE' });
    els.periodModal.close();
    state.selectedPeriodId = null;
    await refreshPeriods();
    showToast('Period deleted.', 'info');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Envelope modal
els.closeEnvelopeModal.addEventListener('click', () => els.envelopeModal.close());
els.cancelEnvelopeBtn.addEventListener('click', () => els.envelopeModal.close());

els.envelopeForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = els.envelopeFormId.value;
  const assignedCents = parseMoneyToCents(els.envelopeEditAmount.value, { allowEmpty: true });
  if (assignedCents === null) {
    showToast('Enter a valid non-negative amount (e.g. 250.00).', 'error');
    return;
  }

  const payload = {
    name: els.envelopeEditName.value.trim(),
    group_name: els.envelopeEditGroup.value.trim(),
    assigned_amount: assignedCents,
  };

  try {
    if (id) {
      await apiFetch(`/api/envelopes/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    } else {
      await apiFetch(`/api/periods/${state.selectedPeriodId}/envelopes`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    els.envelopeModal.close();
    await loadDashboard(state.selectedPeriodId);
    showToast(id ? 'Category updated.' : 'Category added.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

els.deleteEnvelopeBtn.addEventListener('click', async () => {
  const id = els.envelopeFormId.value;
  if (!id) return;
  if (!window.confirm('Delete this category? Its transactions become uncategorized.')) return;
  try {
    await apiFetch(`/api/envelopes/${id}`, { method: 'DELETE' });
    els.envelopeModal.close();
    await loadDashboard(state.selectedPeriodId);
    showToast('Category deleted.', 'info');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Account modal
els.closeAccountModal.addEventListener('click', () => els.accountModal.close());
els.cancelAccountBtn.addEventListener('click', () => els.accountModal.close());

els.accountForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = els.accountFormId.value;
  const name = els.accountFormName.value.trim();
  if (!name) {
    showToast('Enter an account name.', 'error');
    return;
  }

  try {
    if (id) {
      await apiFetch(`/api/accounts/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      });
      els.accountModal.close();
      await loadConfig();
      if (state.selectedPeriodId !== null) await loadDashboard(state.selectedPeriodId);
      else renderAll();
      showToast(`Renamed account to "${name}".`, 'success');
    } else {
      const startCents = parseMoneyToCents(els.accountStartingBalance.value, {
        allowEmpty: true,
        allowNegative: true,
      });
      if (startCents === null) {
        showToast('Enter a valid starting balance (e.g. 0.00 or 150.00).', 'error');
        return;
      }
      const res = await apiFetch('/api/accounts', {
        method: 'POST',
        body: JSON.stringify({
          name,
          starting_balance: startCents,
          starting_date: els.accountStartingDate.value || todayIso(),
        }),
      });
      els.accountModal.close();
      state.selectedAccountId = res.account.id;
      state.txFilter = 'all';
      state.selectedEnvelopeFilterId = null;
      await loadConfig();
      await refreshPeriods(state.selectedPeriodId);
      navigate('account');
      showToast(`Added account "${res.account.name}".`, 'success');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
});

els.deleteAccountBtn.addEventListener('click', async () => {
  const id = els.accountFormId.value;
  if (!id) return;
  const acc = getAccountsList().find((a) => a.id === id);
  const label = acc ? `"${acc.name}"` : 'this account';
  if (
    !window.confirm(
      `Delete ${label} and all its manual transactions? Any synced bank transfers linked to it will become uncategorized.`,
    )
  ) {
    return;
  }
  try {
    await apiFetch(`/api/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    els.accountModal.close();
    state.selectedAccountId = 'all';
    await loadConfig();
    if (state.selectedPeriodId !== null) await loadDashboard(state.selectedPeriodId);
    else renderAll();
    showToast(`Deleted account ${label}.`, 'info');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

// Transaction modal
els.closeTxModal.addEventListener('click', () => els.txModal.close());
els.cancelTxBtn.addEventListener('click', () => els.txModal.close());

els.txTypeBtns.forEach((btn) => {
  btn.addEventListener('click', () => setTxModalType(btn.dataset.txType));
});

els.txFormAccount.addEventListener('change', () => {
  if (txModalType === 'transfer') {
    populateTxTransferTargets(els.txFormTransferAccount.value);
  }
});

els.txFormTransferAccount.addEventListener('change', () => {
  if (txModalType === 'transfer') {
    const accounts = getAccountsList();
    const targetName = accounts.find((a) => a.id === els.txFormTransferAccount.value)?.name || '';
    els.txFormPayee.placeholder = targetName ? `Transfer to ${targetName}` : 'Optional';
  }
});

els.txForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = els.txFormId.value;
  const absCents = parseMoneyToCents(els.txFormAmount.value, { allowEmpty: false });
  if (absCents === null || absCents <= 0) {
    showToast('Enter a valid amount greater than 0 (e.g. 12.50).', 'error');
    return;
  }

  const date = els.txFormDate.value;
  const notes = els.txFormNotes.value.trim();
  const payee = els.txFormPayee.value.trim();

  let payload;
  if (txModalType === 'transfer') {
    const fromAccountId = els.txFormAccount.value;
    const toAccountId = els.txFormTransferAccount.value;
    if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) {
      showToast('Choose two different accounts for the transfer.', 'error');
      return;
    }

    // If editing the receiving leg of an existing transfer, keep sign/direction aligned
    const existingTx = id ? state.dashboard?.transactions.find((t) => t.id === id) : null;
    if (existingTx && existingTx.transfer_account_id && existingTx.amount > 0) {
      // User saw From = original transfer_account_id, To = existingTx.account_id
      payload = {
        account_id: toAccountId,
        transfer_account_id: fromAccountId,
        date,
        amount: absCents,
        notes,
      };
      if (payee) payload.payee = payee;
    } else {
      payload = {
        account_id: fromAccountId,
        transfer_account_id: toAccountId,
        date,
        amount: -absCents,
        notes,
      };
      if (payee) payload.payee = payee;
    }
  } else {
    if (!payee) {
      showToast('Enter a payee.', 'error');
      return;
    }
    const rawCat = els.txFormCategory.value;
    payload = {
      account_id: els.txFormAccount.value,
      date,
      payee,
      notes,
      amount: txModalType === 'deposit' ? absCents : -absCents,
      envelope_id: rawCat ? Number(rawCat) : null,
      transfer_account_id: null,
    };
  }

  try {
    let savedTx;
    if (id) {
      const res = await apiFetch(`/api/transactions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      savedTx = res.transaction;
    } else {
      const res = await apiFetch('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      savedTx = res.transaction;
    }
    els.txModal.close();
    await loadConfig();
    const targetPeriodId = savedTx?.period_id ?? state.selectedPeriodId;
    await refreshPeriods(targetPeriodId);
    showToast(
      id
        ? 'Transaction updated.'
        : txModalType === 'transfer'
          ? 'Transfer recorded.'
          : 'Transaction added.',
      'success',
    );
  } catch (err) {
    showToast(err.message, 'error');
  }
});

els.deleteTxBtn.addEventListener('click', () => {
  const id = els.txFormId.value;
  if (id) handleDeleteTransaction(id);
});

// Mobile account switcher interactions
els.mobileAccountBar?.addEventListener('click', (e) => {
  const addBtn = e.target.closest('[data-mobile-add-account]');
  if (addBtn) {
    openAccountModal(null);
    return;
  }
  const pill = e.target.closest('[data-mobile-account-id]');
  if (!pill) return;
  state.selectedAccountId = pill.dataset.mobileAccountId;
  state.txFilter = 'all';
  state.selectedEnvelopeFilterId = null;
  state.searchQuery = '';
  els.txSearch.value = '';
  renderAll();
});

// Auth form & sign out
els.loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  els.loginError.hidden = true;
  els.loginSubmitBtn.disabled = true;
  try {
    await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username: els.loginUsername.value.trim(),
        password: els.loginPassword.value,
      }),
    });
    hideLoginGate();
    await loadAppData();
  } catch (err) {
    els.loginError.textContent = err.message || 'Sign in failed.';
    els.loginError.hidden = false;
    els.loginPassword.select();
  } finally {
    els.loginSubmitBtn.disabled = false;
  }
});

els.logoutBtn.addEventListener('click', async () => {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore logout network error and still lock UI
  }
  state.dashboard = null;
  state.periods = [];
  state.config = null;
  showLoginGate();
});

/* ---------- Boot ---------- */
async function loadAppData() {
  try {
    await loadConfig();
    await refreshPeriods();
  } catch (err) {
    if (state.auth.authenticated) {
      showToast(err.message, 'error');
      renderAll();
    }
  }
}

async function init() {
  renderThemeButton();
  const hash = location.hash.replace('#', '');
  if (hash === 'account' || hash === 'uncategorized') {
    state.view = 'account';
    if (hash === 'uncategorized') state.txFilter = 'uncategorized';
  }

  try {
    const status = await apiFetch('/api/auth/status');
    state.auth = {
      enabled: Boolean(status.enabled),
      authenticated: Boolean(status.authenticated),
      requireUsername: Boolean(status.requireUsername),
    };
    els.logoutBtn.hidden = !state.auth.enabled;
    if (state.auth.enabled && !state.auth.authenticated) {
      showLoginGate();
    } else {
      hideLoginGate();
      await loadAppData();
    }
  } catch (err) {
    showToast(err.message, 'error');
    renderAll();
  }

  setInterval(() => {
    if (state.auth.authenticated) renderSidebar();
  }, 60000);
}

init();
