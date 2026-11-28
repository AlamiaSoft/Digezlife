import { authStore, pushToast } from '../state/store.js';
import { api } from '../services/api.js';
import { icon } from '../components/icon.js';
import { t } from '../i18n/index.js';
import { formatAmount, formatDate, formatDateTime } from '../utils/format.js';
import { confirmDialog } from '../services/dialog.js';
import { householdStore } from '../state/household-store.js';
import { householdSync } from '../services/household-sync.js';

const getCategoryMeta = (catName) => {
  const c = (catName || '').toLowerCase();
  if (c.includes('groc') || c.includes('sauda') || c.includes('food')) return { icon: 'basket-shopping', color: 'var(--wa-color-brand-fill)' };
  if (c.includes('util') || c.includes('bill') || c.includes('elec') || c.includes('gas') || c.includes('water')) return { icon: 'bolt', color: 'var(--wa-color-amber-40, #d97706)' };
  if (c.includes('trans') || c.includes('fuel') || c.includes('petrol') || c.includes('ride') || c.includes('bike')) return { icon: 'gas-pump', color: 'var(--wa-color-blue-40, #0284c7)' };
  if (c.includes('rent') || c.includes('house') || c.includes('maint')) return { icon: 'house', color: 'var(--wa-color-purple-40, #7c3aed)' };
  if (c.includes('med') || c.includes('health') || c.includes('doctor') || c.includes('pharma')) return { icon: 'heart-pulse', color: 'var(--wa-color-red-40, #ef4444)' };
  if (c.includes('sal') || c.includes('income') || c.includes('pay') || c.includes('bonus')) return { icon: 'briefcase', color: 'var(--wa-color-green-40, #10b981)' };
  return { icon: 'box', color: 'var(--wa-color-indigo-40, #6366f1)' };
};

const normalizeWalletKey = (w) => {
  const s = (w || '').toLowerCase().trim();
  if (s.includes('bank') || s.includes('card') || s.includes('meezan') || s.includes('hbl') || s.includes('alfalah') || s.includes('account')) return 'Bank';
  if (s.includes('wallet') || s.includes('jazz') || s.includes('easy') || s.includes('raast') || s.includes('naya') || s.includes('sada')) return 'Wallet';
  return 'Cash';
};

const getTxFinancialEffects = (tx) => {
  if (!tx) return { inc: 0, exp: 0, fam: 0, Cash: 0, Bank: 0, Wallet: 0 };
  const amt = parseFloat(tx.amount || 0);
  const effects = { inc: 0, exp: 0, fam: 0, Cash: 0, Bank: 0, Wallet: 0 };
  const fromW = normalizeWalletKey(tx.payment_method);

  if (tx.type === 'income') {
    effects.inc += amt;
    effects[fromW] += amt;
  } else if (tx.type === 'expense') {
    effects.exp += amt;
    effects[fromW] -= amt;
  } else if (tx.type === 'transfer') {
    if (tx.transfer_type === 'family' || tx.recipient_name) {
      effects.fam += amt;
      effects[fromW] -= amt;
    } else {
      const toW = normalizeWalletKey(tx.destination_payment_method);
      effects[fromW] -= amt;
      effects[toW] += amt;
    }
  }
  return effects;
};

const applyFinancialDelta = (prev, oldTx, newTx) => {
  const oldEff = getTxFinancialEffects(oldTx);
  const newEff = getTxFinancialEffects(newTx);

  const deltaInc = newEff.inc - oldEff.inc;
  const deltaExp = newEff.exp - oldEff.exp;
  const deltaFam = newEff.fam - oldEff.fam;
  const deltaBal = deltaInc - deltaExp - deltaFam;

  const prevSum = prev?.summary || {};
  const newIncome = Math.max(0, (parseFloat(prevSum.income !== undefined ? prevSum.income : (prevSum.total_income || 0))) + deltaInc);
  const newExpenses = Math.max(0, (parseFloat(prevSum.expenses !== undefined ? prevSum.expenses : (prevSum.total_expense || 0))) + deltaExp);
  const newFamily = Math.max(0, (parseFloat(prevSum.family_transfers || 0)) + deltaFam);
  const newBalance = (parseFloat(prevSum.balance !== undefined ? prevSum.balance : (newIncome - newExpenses - newFamily))) + deltaBal;

  const baseWallets = (Array.isArray(prev?.wallets) && prev.wallets.length)
    ? prev.wallets
    : (Array.isArray(prevSum?.wallets) && prevSum.wallets.length ? prevSum.wallets : [
        { key: 'Cash', name: 'Cash in Hand', balance: 0 },
        { key: 'Bank', name: 'Bank Account', balance: 0 },
        { key: 'Wallet', name: 'Mobile Wallet', balance: 0 }
      ]);

  const updatedWallets = ['Cash', 'Bank', 'Wallet'].map((key) => {
    const existing = baseWallets.find((w) => w.key === key) || { key, name: key, balance: 0 };
    const deltaW = (newEff[key] || 0) - (oldEff[key] || 0);
    return {
      ...existing,
      balance: (parseFloat(existing.balance || 0)) + deltaW,
    };
  });

  const updatedSummary = {
    ...prevSum,
    income: newIncome,
    total_income: newIncome,
    expenses: newExpenses,
    total_expense: newExpenses,
    family_transfers: newFamily,
    balance: newBalance,
    net_savings: newBalance,
    wallets: updatedWallets,
    status: (newIncome === 0 && newExpenses === 0 && newFamily === 0) ? 'balanced' : (newBalance >= 0 ? 'surplus' : 'deficit'),
    pace: (newIncome === 0 && newExpenses === 0 && newFamily === 0) ? 'No Activity' : (newBalance >= 0 ? 'Good Pace' : 'High Spending'),
  };

  return { summary: updatedSummary, wallets: updatedWallets };
};

export const hisabScreen = {
  meta: { topbar: { title: 'Personal Hisab' }, nav: 'hisab' },

  render() {
    return `
      <div class="screen hisab-screen">
        <!-- High-Impact Financial Overview (Stacked & Grid) -->
        <div class="hisab-overview-panel">
          <!-- Hero Net Balance Card -->
          <div class="card hisab-hero-card" style="padding:1.25rem; border-radius:18px; background:var(--wa-color-surface-default);">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="hisab-hero-eyebrow" style="font-size:0.75rem; font-weight:700; text-transform:uppercase; letter-spacing:0.04em; color:var(--wa-color-text-quiet);">
                ${t('hisab.total_net', {}, 'TOTAL NET BALANCE')}
              </span>
              <span class="wa-tag badge-emerald" id="hisab-net-badge">SURPLUS</span>
            </div>
            <div class="hisab-hero-amount" id="hisab-total-net" style="font-size:1.85rem; font-weight:850; margin:0.35rem 0 0.2rem 0; letter-spacing:-0.02em;">PKR 0</div>
            <div class="hisab-hero-meta text-quiet" id="hisab-hero-sub" style="font-size:0.82rem;">Current monthly cashflow status</div>
          </div>

          <!-- Multi-Wallet & Custom Accounts Overview -->
          <div class="hisab-wallets-panel" style="margin-top:0.75rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.4rem;">
              <span style="font-size:0.72rem; font-weight:700; text-transform:uppercase; letter-spacing:0.04em; color:var(--wa-color-text-quiet);">
                Accounts &amp; Wallets
              </span>
              <button type="button" id="btn-add-account" style="border:none; background:transparent; font-size:0.75rem; font-weight:700; color:var(--wa-color-brand-fill, #0d6b68); cursor:pointer; display:inline-flex; align-items:center; gap:4px; padding:2px 6px;">
                ${icon('plus')} Add Account
              </button>
            </div>
            <!-- Dynamic Accounts Horizontal Scroll / Responsive Grid -->
            <div id="hisab-accounts-container" class="hisab-accounts-grid" style="display:flex; gap:0.5rem; overflow-x:auto; padding-bottom:4px; scrollbar-width:thin; -webkit-overflow-scrolling:touch; width:100%; box-sizing:border-box;">
              <!-- Dynamically populated from active accounts -->
            </div>
          </div>

          <!-- 2-Column Income & Expense Metric Cards -->
          <div class="hisab-sub-grid" style="margin-top:0.75rem;">
            <div class="card hisab-metric-card">
              <div class="hisab-metric-icon" style="background:var(--wa-color-green-90); color:var(--wa-color-green-40);">
                ${icon('arrow-down')}
              </div>
              <div class="hisab-metric-body">
                <span class="hisab-metric-label">${t('hisab.income', {}, 'TOTAL INCOME')}</span>
                <span class="hisab-metric-value text-green" id="hisab-total-income">PKR 0</span>
              </div>
            </div>

            <div class="card hisab-metric-card">
              <div class="hisab-metric-icon" style="background:var(--wa-color-red-90); color:var(--wa-color-red-40);">
                ${icon('arrow-up-right')}
              </div>
              <div class="hisab-metric-body">
                <span class="hisab-metric-label">${t('hisab.expense', {}, 'TOTAL EXPENSE')}</span>
                <span class="hisab-metric-value text-red" id="hisab-total-expense">PKR 0</span>
              </div>
            </div>
          </div>

          <!-- Fast Quick Action Trigger (3-Way: Entry, Transfer, Khata) -->
          <div style="margin-top:0.75rem; display:grid; grid-template-columns:1fr 1fr 1fr; gap:0.5rem; width:100%; box-sizing:border-box;">
            <wa-button variant="brand" size="m" style="width:100%;" class="btn-trigger-tx-drawer">
              ${icon('plus')} Entry
            </wa-button>
            <wa-button appearance="outlined" size="m" style="width:100%;" class="btn-trigger-transfer-drawer">
              ${icon('arrow-right-arrow-left')} Transfer
            </wa-button>
            <wa-button appearance="outlined" size="m" style="width:100%;" class="btn-trigger-debt-drawer">
              ${icon('handshake')} Khata
            </wa-button>
          </div>
        </div>

        <!-- Section Navigation Tabs -->
        <div class="filter-chips-row" id="hisab-tabs" style="margin-top:1.25rem;">
          <button class="filter-chip is-active" data-tab="analytics" style="display:inline-flex; align-items:center; gap:6px;">
            ${icon('chart-simple')} <span>Overview</span>
          </button>
          <button class="filter-chip" data-tab="transactions" style="display:inline-flex; align-items:center; gap:6px;">
            ${icon('receipt')} <span>Transactions</span>
          </button>
          <button class="filter-chip" data-tab="savings" style="display:inline-flex; align-items:center; gap:6px;">
            ${icon('bullseye')} <span>Savings</span>
          </button>
          <button class="filter-chip" data-tab="udhaar" style="display:inline-flex; align-items:center; gap:6px;">
            ${icon('handshake')} <span>Udhaar</span>
          </button>
        </div>

        <!-- TAB 1: ANALYTICS & INSIGHTS VIEW -->
        <div id="view-analytics" style="margin-top:1rem;">
          <!-- 1. Spending Chart with Timeframe / Axis Selector -->
          <div class="card" style="padding:1.15rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem; flex-wrap:wrap; gap:0.5rem;">
              <div style="display:flex; align-items:center; gap:0.5rem;">
                <span style="font-weight:700; font-size:0.95rem;">Spending &amp; Cashflow</span>
                <span class="wa-tag badge-emerald" id="hisab-pace-badge">Healthy</span>
              </div>

              <!-- Timeframe / Axis Selector -->
              <div class="chart-interval-tabs" style="display:inline-flex; background:var(--wa-color-surface-lowered, #f1f5f9); border:1px solid var(--wa-color-surface-border, #e2e8f0); border-radius:999px; padding:2px;">
                <button type="button" class="btn-chart-interval is-active" data-interval="days" style="border:none; background:transparent; padding:3px 10px; font-size:0.74rem; font-weight:700; border-radius:999px; cursor:pointer; color:var(--wa-color-brand-on-normal, #ea580c);">Days</button>
                <button type="button" class="btn-chart-interval" data-interval="weeks" style="border:none; background:transparent; padding:3px 10px; font-size:0.74rem; font-weight:700; border-radius:999px; cursor:pointer; color:var(--wa-color-text-quiet, #64748b);">Weeks</button>
                <button type="button" class="btn-chart-interval" data-interval="months" style="border:none; background:transparent; padding:3px 10px; font-size:0.74rem; font-weight:700; border-radius:999px; cursor:pointer; color:var(--wa-color-text-quiet, #64748b);">Months</button>
              </div>
            </div>

            <!-- Legend Indicator -->
            <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.72rem; color:var(--wa-color-text-quiet); margin-bottom:0.5rem;">
              <div style="display:flex; gap:12px; align-items:center;">
                <span style="display:inline-flex; align-items:center; gap:5px;">
                  <span style="width:8px; height:8px; border-radius:2px; background:var(--wa-color-brand-fill, #ea580c); display:inline-block;"></span> Expenses
                </span>
                <span style="display:inline-flex; align-items:center; gap:5px;">
                  <span style="width:8px; height:8px; border-radius:2px; background:var(--wa-color-green-40, #16a34a); display:inline-block;"></span> Income
                </span>
              </div>
              <span class="text-quiet chart-interval-hint-target" style="font-size:0.7rem;">Daily view</span>
            </div>

            <!-- Dynamic CSS Bar Chart -->
            <div style="min-height:130px; display:flex; align-items:flex-end; gap:8px; padding:6px 2px 4px;" id="hisab-chart-bars" class="hisab-chart-bars-target">
              <div class="text-quiet" style="width:100%; text-align:center; padding:1.5rem 0; font-size:0.85rem;">Calculating spending pace...</div>
            </div>
          </div>

          <!-- 2. Expense Category Breakdown -->
          <div class="card" style="margin-top:0.85rem; padding:1.15rem;">
            <div style="font-weight:700; font-size:0.95rem; margin-bottom:1rem;">Expense Breakdown by Category</div>
            <div class="stack hisab-category-breakdown-target" id="hisab-category-breakdown" style="gap:0.85rem;">
              <div class="text-quiet" style="text-align:center; padding:1rem 0; font-size:0.85rem;">Loading categories...</div>
            </div>
          </div>

          <!-- 3. Financial Insight Card -->
          <div class="card" style="margin-top:0.85rem; padding:1rem; background:var(--wa-color-amber-95, #fef3c7); border:1px solid var(--wa-color-amber-80, #fcd34d);">
            <div style="display:flex; align-items:center; gap:0.4rem; font-weight:800; font-size:0.9rem; color:var(--wa-color-amber-30, #78350f);">
              <span>${icon('lightbulb')}</span> Household Insight
            </div>
            <p id="hisab-insight-text" style="margin:0.4rem 0 0 0; font-size:0.83rem; line-height:1.5; color:var(--wa-color-amber-20, #451a03);">
              Analyzing monthly household cashflow...
            </p>
          </div>

          <!-- 4. Reports & Detailed Analytics Banner -->
          <a href="#/reports" class="card" style="display:flex; justify-content:space-between; align-items:center; text-decoration:none; color:inherit; padding:0.9rem 1.15rem; margin-top:0.85rem; background:var(--wa-color-surface-lowered, #f8fafc); border:1px solid var(--wa-color-surface-border, #e2e8f0); border-radius:12px;">
            <div style="display:flex; align-items:center; gap:0.75rem;">
              <span style="color:var(--wa-color-brand-fill, #ea580c); font-size:1.15rem; display:flex; align-items:center;">
                ${icon('chart-pie')}
              </span>
              <div>
                <div style="font-weight:750; font-size:0.88rem; color:var(--wa-color-text-normal, #0f172a);">Reports &amp; Analytics</div>
                <div class="text-quiet" style="font-size:0.75rem;">Family attribution, budget tracking &amp; CSV export</div>
              </div>
            </div>
            <span style="color:var(--wa-color-brand-on-normal, #ea580c); font-weight:800; font-size:0.95rem;">&rarr;</span>
          </a>

          <!-- 5. Recent Entries on Overview Tab -->
          <div style="margin-top:1.25rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.6rem;">
              <span class="text-quiet" style="font-size:0.8rem; font-weight:700; text-transform:uppercase; letter-spacing:0.04em;">Recent Entries</span>
              <button id="btn-view-all-txs" style="border:none; background:transparent; font-size:0.8rem; font-weight:700; color:var(--wa-color-brand-on-normal); cursor:pointer; padding:0;">View all &rarr;</button>
            </div>
            <div class="stack" id="overview-transactions-preview" style="gap:0.5rem;">
              <div class="card text-quiet" style="text-align:center; padding:1rem 0; font-size:0.85rem;">Loading recent entries...</div>
            </div>
          </div>
        </div>

        <!-- TAB 2: TRANSACTIONS VIEW -->
        <div id="view-transactions" style="display:none; margin-top:1rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.4rem; margin-bottom:0.6rem; width:100%; box-sizing:border-box;">
            <span class="text-quiet" style="font-size:0.8rem; font-weight:700; text-transform:uppercase; letter-spacing:0.04em;">Transactions</span>
            <div style="display:flex; gap:0.35rem; align-items:center; flex-shrink:0;">
              <wa-button size="s" appearance="outlined" id="btn-hisab-quick-csv" title="Export Transactions as CSV" style="font-size:0.75rem;">${icon('file-csv')} CSV</wa-button>
              <wa-button variant="brand" size="s" class="btn-trigger-tx-drawer" style="font-size:0.75rem;">${icon('plus')} Entry</wa-button>
            </div>
          </div>

          <div class="filter-chips-row tx-filter-chips" style="margin-bottom:0.75rem;">
            <button type="button" class="filter-chip is-active btn-tx-filter" data-filter="all">All Entries</button>
            <button type="button" class="filter-chip btn-tx-filter" data-filter="expense">Expenses</button>
            <button type="button" class="filter-chip btn-tx-filter" data-filter="income">Income</button>
            <button type="button" class="filter-chip btn-tx-filter" data-filter="transfer">Transfers</button>
          </div>

          <div class="stack" id="transactions-list" style="gap:0.6rem;">
            <div class="card text-quiet" style="text-align:center; padding:1.5rem 0;">Loading transactions...</div>
          </div>
        </div>

        <!-- TAB 3: SAVINGS GOALS VIEW -->
        <div id="view-savings" style="display:none; margin-top:1rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
            <div>
              <span class="text-quiet" style="font-size:0.8rem; font-weight:700; text-transform:uppercase; letter-spacing:0.04em;">Savings Targets</span>
              <div class="text-quiet" style="font-size:0.78rem;">Track emergency funds, Eid &amp; travel goals</div>
            </div>
            <wa-button variant="brand" size="s" id="btn-trigger-savings-drawer">
              ${icon('plus')} New Goal
            </wa-button>
          </div>

          <div class="stack" id="savings-goals-list" style="gap:0.75rem;">
            <div class="card text-quiet" style="text-align:center; padding:1.5rem 0;">Loading savings goals...</div>
          </div>
        </div>

        <!-- TAB 4: UDHAAR & KHATA VIEW -->
        <div id="view-udhaar" style="display:none; margin-top:1rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.75rem;">
            <span class="text-quiet" style="font-size:0.85rem; font-weight:700; text-transform:uppercase;">Debts &amp; Receivables</span>
            <wa-button variant="brand" size="s" class="btn-trigger-debt-drawer">${icon('plus')} Khata</wa-button>
          </div>

          <div class="stack" id="debts-list" style="gap:0.6rem;">
            <div class="card text-quiet" style="text-align:center; padding:1.5rem 0;">Loading debts...</div>
          </div>
        </div>

        <!-- Add Transaction Drawer -->
        <wa-drawer id="tx-drawer" label="${t('hisab.record_entry', {}, 'Record Transaction')}" placement="bottom" style="--size: 560px;">
          <form id="tx-form" onsubmit="event.preventDefault(); return false;" class="stack" style="gap:1rem;">
            <wa-select label="Type" id="tx-type" value="expense">
              <wa-option value="expense">Expense</wa-option>
              <wa-option value="income">Income</wa-option>
              <wa-option value="transfer">Transfer</wa-option>
            </wa-select>

            <!-- Transfer Sub-Mode Toggle (Between My Accounts vs To Family Member) -->
            <div id="tx-group-transfer-mode" style="display:none;">
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.4rem; background:var(--wa-color-surface-lowered, #f1f5f9); padding:3px; border-radius:10px; border:1px solid var(--wa-color-surface-border, #e2e8f0);">
                <button type="button" id="btn-tx-submode-wallet" class="btn-transfer-submode is-active" data-submode="wallet" style="border:none; background:var(--wa-color-surface-card, #fff); color:var(--wa-color-brand-on-normal, #ea580c); padding:6px 8px; font-size:0.75rem; font-weight:750; border-radius:8px; cursor:pointer; box-shadow:0 1px 2px rgba(0,0,0,0.06); display:inline-flex; align-items:center; justify-content:center; gap:5px;">
                  ${icon('arrow-right-arrow-left')} Between Accounts
                </button>
                <button type="button" id="btn-tx-submode-family" class="btn-transfer-submode" data-submode="family" style="border:none; background:transparent; color:var(--wa-color-text-quiet, #64748b); padding:6px 8px; font-size:0.75rem; font-weight:750; border-radius:8px; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:5px;">
                  ${icon('heart')} To Family Member
                </button>
              </div>
            </div>

            <wa-input label="Amount (PKR)" type="number" id="tx-amount" placeholder="e.g. 2500" required></wa-input>
            <wa-input label="Description / Title" id="tx-notes" placeholder="e.g. Groceries at Metro"></wa-input>
            
            <!-- Category (Expense & Income) -->
            <div id="tx-group-category">
              <wa-select label="Category" id="tx-category" value="Groceries">
                <wa-option value="Groceries">Groceries &amp; Sauda</wa-option>
                <wa-option value="Utilities">Utilities &amp; Bills</wa-option>
                <wa-option value="Rent">Housing / Rent</wa-option>
                <wa-option value="Transport">Transport &amp; Fuel</wa-option>
                <wa-option value="Medical">Medical &amp; Health</wa-option>
                <wa-option value="Salary">Salary / Income</wa-option>
                <wa-option value="Other">Other</wa-option>
              </wa-select>
            </div>

            <!-- Single Wallet / Account (Expense & Income) -->
            <div id="tx-group-single-wallet">
              <wa-select label="Paid via / Account" id="tx-payment-method" value="Cash">
                <wa-option value="Cash">Cash in Hand</wa-option>
                <wa-option value="Bank">Bank Account (Meezan, HBL, etc.)</wa-option>
                <wa-option value="Wallet">Mobile Wallet (JazzCash, Easypaisa, Raast)</wa-option>
              </wa-select>
            </div>

            <!-- Transfer Account Pair (Transfer: Wallet mode) -->
            <div id="tx-group-transfer-wallets" style="display:none; gap:0.75rem;" class="stack">
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
                <wa-select label="From Account" id="tx-from-wallet" value="Bank">
                  <wa-option value="Bank">Bank Account</wa-option>
                  <wa-option value="Cash">Cash in Hand</wa-option>
                  <wa-option value="Wallet">Mobile Wallet</wa-option>
                </wa-select>
                <wa-select label="To Account" id="tx-to-wallet" value="Cash">
                  <wa-option value="Cash">Cash in Hand</wa-option>
                  <wa-option value="Bank">Bank Account</wa-option>
                  <wa-option value="Wallet">Mobile Wallet</wa-option>
                </wa-select>
              </div>
              <div class="text-quiet" style="font-size:0.75rem;">
                Moving money between accounts does not affect net household savings.
              </div>
            </div>

            <!-- Transfer Family Member (Transfer: Family mode) -->
            <div id="tx-group-transfer-family" style="display:none; gap:0.75rem;" class="stack">
              <wa-select label="Source Wallet / Account" id="tx-family-source-wallet" value="Cash">
                <wa-option value="Cash">Cash in Hand</wa-option>
                <wa-option value="Bank">Bank Account</wa-option>
                <wa-option value="Wallet">Mobile Wallet</wa-option>
              </wa-select>

              <div>
                <wa-input label="Family Member Name / Relation" id="tx-family-recipient" placeholder="e.g. Wife, Son, Mother, Tariq"></wa-input>
                <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.4rem;">
                  <button type="button" class="preset-chip btn-family-preset" data-name="Wife" style="padding:3px 8px; font-size:0.72rem;">Wife</button>
                  <button type="button" class="preset-chip btn-family-preset" data-name="Son" style="padding:3px 8px; font-size:0.72rem;">Son</button>
                  <button type="button" class="preset-chip btn-family-preset" data-name="Daughter" style="padding:3px 8px; font-size:0.72rem;">Daughter</button>
                  <button type="button" class="preset-chip btn-family-preset" data-name="Brother" style="padding:3px 8px; font-size:0.72rem;">Brother</button>
                  <button type="button" class="preset-chip btn-family-preset" data-name="Sister" style="padding:3px 8px; font-size:0.72rem;">Sister</button>
                  <button type="button" class="preset-chip btn-family-preset" data-name="Mother" style="padding:3px 8px; font-size:0.72rem;">Mother</button>
                  <button type="button" class="preset-chip btn-family-preset" data-name="Father" style="padding:3px 8px; font-size:0.72rem;">Father</button>
                </div>
              </div>

              <wa-select label="Transfer Nature / Purpose" id="tx-family-category" value="Allowance">
                <wa-option value="Allowance">Monthly Allowance (Kafalat)</wa-option>
                <wa-option value="Pocket Money">Pocket Money / Kharch</wa-option>
                <wa-option value="Gift">Gift / Eidi</wa-option>
                <wa-option value="Family Support">Familial Obligation / Support</wa-option>
                <wa-option value="Medical">Medical / Emergency Support</wa-option>
                <wa-option value="Other">Other Familial Transfer</wa-option>
              </wa-select>

              <div class="text-quiet" style="font-size:0.75rem; color:var(--wa-color-brand-on-normal, #ea580c);">
                Familial obligations and gifts reduce your wallet balance without inflating household operating expenses.
              </div>
            </div>

            <wa-input label="Date" type="date" id="tx-date"></wa-input>
            <wa-button type="submit" variant="brand" id="btn-tx-submit" size="l" style="width:100%; margin-top:0.5rem;">
              Save Entry
            </wa-button>
          </form>
        </wa-drawer>

        <!-- Add Debt Drawer -->
        <wa-drawer id="debt-drawer" label="Add Udhaar / Debt Entry" placement="bottom" style="--size: 480px;">
          <form id="debt-form" onsubmit="event.preventDefault(); return false;" class="stack" style="gap:1rem;">
            <wa-select label="Direction" id="debt-dir" value="lent">
              <wa-option value="lent">${t('hisab.money_owed_to_me', {}, 'I Lent Money (Receivable)')}</wa-option>
              <wa-option value="borrowed">${t('hisab.money_i_owe', {}, 'I Borrowed Money (Payable)')}</wa-option>
            </wa-select>
            <wa-input label="Person Name" id="debt-person" placeholder="e.g. Tariq Mehmood" required></wa-input>
            <wa-input label="Phone Number (for WhatsApp reminder)" id="debt-phone" placeholder="e.g. +923001234567"></wa-input>
            <wa-input label="Amount (PKR)" type="number" id="debt-amount" placeholder="e.g. 15000" required></wa-input>
            <wa-input label="Due Date" type="date" id="debt-due"></wa-input>
            <wa-button type="submit" variant="brand" id="btn-debt-submit" size="l" style="width:100%; margin-top:0.5rem;">
              Save Debt Record
            </wa-button>
          </form>
        </wa-drawer>

        <!-- Savings Target Drawer -->
        <wa-drawer id="savings-goal-drawer" label="New Savings Target" placement="bottom" style="--size: 500px;">
          <form id="savings-goal-form" onsubmit="event.preventDefault(); return false;" class="stack" style="gap:1rem; padding:0.5rem 0;">
            <wa-input label="Target Name" id="savings-name" placeholder="e.g. Emergency Fund, Eid Shopping, Umrah" required></wa-input>
            <wa-select label="Category" id="savings-category" value="Emergency">
              <wa-option value="Emergency">Emergency Fund</wa-option>
              <wa-option value="Eid">Eid / Festive Occasion</wa-option>
              <wa-option value="Travel">Travel / Umrah / Vacation</wa-option>
              <wa-option value="Education">Children Education / Fees</wa-option>
              <wa-option value="Asset">Home Appliance / Asset</wa-option>
              <wa-option value="General">General Savings</wa-option>
            </wa-select>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.5rem;">
              <wa-input label="Target Amount (PKR)" type="number" id="savings-target-amount" placeholder="e.g. 100000" min="1" required></wa-input>
              <wa-input label="Initial Deposit (PKR)" type="number" id="savings-initial-amount" placeholder="e.g. 5000" min="0" value="0"></wa-input>
            </div>
            <wa-input label="Target Date (Optional)" type="date" id="savings-target-date"></wa-input>
            <wa-input label="Notes (Optional)" id="savings-notes" placeholder="e.g. 3-6 months family buffer"></wa-input>
            <wa-button type="submit" variant="brand" id="btn-savings-goal-submit" size="l" style="width:100%; margin-top:0.5rem;">
              Create Savings Target
            </wa-button>
          </form>
        </wa-drawer>

        <!-- Savings Deposit Drawer -->
        <wa-drawer id="savings-deposit-drawer" label="Add Deposit to Target" placement="bottom" style="--size: 420px;">
          <form id="savings-deposit-form" onsubmit="event.preventDefault(); return false;" class="stack" style="gap:1rem; padding:0.5rem 0;">
            <div style="background:var(--wa-color-surface-muted, #f8fafc); padding:0.75rem 1rem; border-radius:8px; border-left:3px solid var(--wa-color-brand-fill);">
              <div style="font-size:0.72rem; text-transform:uppercase; font-weight:700; color:var(--wa-color-text-quiet);">Target</div>
              <div style="font-weight:800; font-size:1rem;" id="deposit-goal-title">Emergency Fund</div>
            </div>
            <wa-input label="Deposit Amount (PKR)" type="number" id="deposit-amount" placeholder="e.g. 10000" min="1" required></wa-input>
            <wa-select label="Payment Method / Source Account" id="deposit-wallet" value="Cash">
              <wa-option value="Cash">Cash in Hand</wa-option>
              <wa-option value="Bank">Bank Account</wa-option>
              <wa-option value="Wallet">Mobile Wallet (JazzCash / EasyPaisa)</wa-option>
            </wa-select>
            <wa-input label="Notes (Optional)" id="deposit-notes" placeholder="e.g. Monthly savings contribution"></wa-input>
            <wa-button type="submit" variant="brand" id="btn-savings-deposit-submit" size="l" style="width:100%; margin-top:0.5rem;">
              Add Deposit
            </wa-button>
          </form>
        </wa-drawer>

        <!-- Add / Edit Account Drawer -->
        <wa-drawer id="account-drawer" label="Manage Account" placement="bottom" style="--size: 490px;">
          <form id="account-form" onsubmit="event.preventDefault(); return false;" class="stack" style="gap:1rem; padding:0.5rem 0;">
            <input type="hidden" id="account-edit-id" value="">
            
            <wa-input label="Account Name" id="account-name" placeholder="e.g. Meezan Salary, Cash in Hand" required></wa-input>

            <wa-select label="Account Type" id="account-type" value="bank">
              <wa-option value="cash">Cash in Hand</wa-option>
              <wa-option value="bank">Bank Account</wa-option>
              <wa-option value="wallet">Mobile Wallet</wa-option>
            </wa-select>

            <wa-input label="Bank / Institution Name" id="account-institution" placeholder="e.g. Meezan Bank, HBL, Nayapay, Raast"></wa-input>
            <wa-input label="Starting / Initial Balance (PKR)" type="number" id="account-initial-balance" placeholder="e.g. 50000" value="0"></wa-input>

            <div style="display:flex; gap:0.5rem; margin-top:0.5rem;">
              <wa-button variant="brand" id="account-save-btn" size="l" style="flex:1;">
                Save Account
              </wa-button>
              <wa-button variant="danger" appearance="outlined" id="account-delete-btn" size="l" style="display:none;">
                ${icon('trash')}
              </wa-button>
            </div>
          </form>
        </wa-drawer>
      </div>
    `;
  },

  async afterRender(params = {}) {
    const { household } = authStore.get();
    const hid = household?.id || 'demo-household';

    let transactions = [];
    let debts = [];
    let savingsGoals = [];
    let selectedGoalForDeposit = null;
    let income = 0;
    let expense = 0;
    let backendSummary = null;
    let cachedAccounts = [];

    const txDrawer = document.getElementById('tx-drawer');
    const debtDrawer = document.getElementById('debt-drawer');
    const savingsGoalDrawer = document.getElementById('savings-goal-drawer');
    const savingsDepositDrawer = document.getElementById('savings-deposit-drawer');
    const accountDrawer = document.getElementById('account-drawer');

    function openAddAccountDrawer() {
      const editIdEl = document.getElementById('account-edit-id');
      const nameEl = document.getElementById('account-name');
      const typeEl = document.getElementById('account-type');
      const instEl = document.getElementById('account-institution');
      const initBalEl = document.getElementById('account-initial-balance');
      const delBtn = document.getElementById('account-delete-btn');

      if (editIdEl) editIdEl.value = '';
      if (nameEl) nameEl.value = '';
      if (typeEl) typeEl.value = 'bank';
      if (instEl) instEl.value = '';
      if (initBalEl) initBalEl.value = '0';
      if (delBtn) delBtn.style.display = 'none';

      if (accountDrawer) {
        accountDrawer.label = 'Add New Account';
        setTimeout(() => {
          accountDrawer.open = true;
        }, 20);
      }
    }

    function openEditAccountDrawer(acc) {
      const editIdEl = document.getElementById('account-edit-id');
      const nameEl = document.getElementById('account-name');
      const typeEl = document.getElementById('account-type');
      const instEl = document.getElementById('account-institution');
      const initBalEl = document.getElementById('account-initial-balance');
      const delBtn = document.getElementById('account-delete-btn');

      if (editIdEl) editIdEl.value = acc.id || '';
      if (nameEl) nameEl.value = acc.name || acc.key || '';
      if (typeEl) typeEl.value = acc.type || (acc.key === 'Cash' ? 'cash' : (acc.key === 'Wallet' ? 'wallet' : 'bank'));
      if (instEl) instEl.value = acc.institution_name || '';
      if (initBalEl) initBalEl.value = acc.initial_balance !== undefined ? acc.initial_balance : (acc.balance || 0);
      if (delBtn) delBtn.style.display = acc.id ? 'inline-flex' : 'none';

      if (accountDrawer) {
        accountDrawer.label = `Edit ${acc.name || 'Account'}`;
        setTimeout(() => {
          accountDrawer.open = true;
        }, 20);
      }
    }

    function updateAccountDropdowns(accountsList) {
      if (!accountsList || !accountsList.length) return;
      const optionsHtml = accountsList.map((a) => {
        const val = a.id ? String(a.id) : (a.key || a.name);
        const name = a.name || a.key;
        const bal = parseFloat(a.balance || 0);
        return `<wa-option value="${val}">${name} (PKR ${formatAmount(bal)})</wa-option>`;
      }).join('');

      const singleWalletSel = document.getElementById('tx-payment-method');
      const fromWalletSel = document.getElementById('tx-from-wallet');
      const toWalletSel = document.getElementById('tx-to-wallet');
      const familySourceSel = document.getElementById('tx-family-source-wallet');
      const depositWalletSel = document.getElementById('deposit-wallet');

      if (singleWalletSel) singleWalletSel.innerHTML = optionsHtml;
      if (fromWalletSel) fromWalletSel.innerHTML = optionsHtml;
      if (toWalletSel) {
        toWalletSel.innerHTML = optionsHtml;
        if (accountsList.length > 1) {
          toWalletSel.value = accountsList[1].id ? String(accountsList[1].id) : (accountsList[1].key || accountsList[1].name);
        }
      }
      if (familySourceSel) familySourceSel.innerHTML = optionsHtml;
      if (depositWalletSel) depositWalletSel.innerHTML = optionsHtml;
    }

    function renderAccountsUI() {
      const accountsContainer = document.getElementById('hisab-accounts-container');
      const sState = householdStore.get();
      const accountsList = (sState.accounts && sState.accounts.length)
        ? sState.accounts
        : (backendSummary?.accounts && backendSummary.accounts.length
            ? backendSummary.accounts
            : (sState.wallets || []));

      cachedAccounts = accountsList;

      if (accountsContainer) {
        if (!accountsList || accountsList.length === 0) {
          accountsContainer.innerHTML = `
            <div class="card" style="padding:0.6rem 0.75rem; border-radius:12px; font-size:0.8rem; color:var(--wa-color-text-quiet); text-align:center; flex:1;">
              No accounts added yet. Tap "+ Add Account" to configure cash or bank balance.
            </div>
          `;
        } else {
          accountsContainer.innerHTML = accountsList.map((acc) => {
            const type = (acc.type || (acc.key ? acc.key.toLowerCase() : 'cash'));
            let iconName = 'money-bill-wave';
            let bg = 'var(--wa-color-green-90, #dcfce7)';
            let color = '#16a34a';

            if (type.includes('bank') || type.includes('card')) {
              iconName = 'building-columns';
              bg = 'var(--wa-color-blue-90, #dbeafe)';
              color = '#2563eb';
            } else if (type.includes('wallet')) {
              iconName = 'mobile-screen-button';
              bg = 'var(--wa-color-orange-90, #ffedd5)';
              color = '#ea580c';
            }

            const name = acc.name || acc.key || 'Account';
            const bal = parseFloat(acc.balance || 0);

            return `
              <div class="card hisab-account-card" data-account-id="${acc.id || acc.key}" style="padding:0.65rem 0.6rem; border-radius:12px; background:var(--wa-color-surface-default); min-width:115px; flex:0 0 auto; box-sizing:border-box; text-align:center; display:flex; flex-direction:column; align-items:center; justify-content:center; cursor:pointer; border:1px solid var(--wa-color-surface-border, #e2e8f0); transition:transform 0.15s ease;" title="Click to view or adjust ${name}">
                <span style="display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; border-radius:50%; background:${bg}; color:${color}; font-size:0.8rem; margin-bottom:0.35rem; flex-shrink:0;">
                  ${icon(iconName)}
                </span>
                <div style="font-size:0.75rem; font-weight:700; color:var(--wa-color-text-quiet); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; width:100%; max-width:110px; margin-bottom:2px;">
                  ${name}
                </div>
                <div style="font-size:0.85rem; font-weight:850; color:var(--wa-color-text-normal); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; width:100%;">
                  PKR ${formatAmount(bal)}
                </div>
              </div>
            `;
          }).join('');

          accountsContainer.querySelectorAll('.hisab-account-card').forEach((card) => {
            card.addEventListener('click', (e) => {
              e.preventDefault();
              e.stopPropagation();
              const accId = card.getAttribute('data-account-id');
              const acc = accountsList.find((a) => String(a.id || a.key) === String(accId));
              if (acc) {
                openEditAccountDrawer(acc);
              }
            });
          });
        }
      }

      updateAccountDropdowns(accountsList);
    }

    let currentTransferSubmode = 'wallet';

    const updateTxFormFields = (type, submode = currentTransferSubmode) => {
      currentTransferSubmode = submode;
      const isTransfer = type === 'transfer';
      const isFamily = isTransfer && submode === 'family';
      const isWalletTransfer = isTransfer && submode === 'wallet';

      const catGroup = document.getElementById('tx-group-category');
      const singleWalletGroup = document.getElementById('tx-group-single-wallet');
      const transferModeGroup = document.getElementById('tx-group-transfer-mode');
      const transferWalletsGroup = document.getElementById('tx-group-transfer-wallets');
      const transferFamilyGroup = document.getElementById('tx-group-transfer-family');
      const submitBtn = document.getElementById('btn-tx-submit');

      if (catGroup) catGroup.style.display = isTransfer ? 'none' : 'block';
      if (singleWalletGroup) singleWalletGroup.style.display = isTransfer ? 'none' : 'block';
      if (transferModeGroup) transferModeGroup.style.display = isTransfer ? 'block' : 'none';
      if (transferWalletsGroup) transferWalletsGroup.style.display = isWalletTransfer ? 'flex' : 'none';
      if (transferFamilyGroup) transferFamilyGroup.style.display = isFamily ? 'flex' : 'none';

      // Update transfer submode tab buttons
      const btnSubmodeWallet = document.getElementById('btn-tx-submode-wallet');
      const btnSubmodeFamily = document.getElementById('btn-tx-submode-family');
      if (btnSubmodeWallet) {
        btnSubmodeWallet.classList.toggle('is-active', isWalletTransfer);
        btnSubmodeWallet.style.background = isWalletTransfer ? 'var(--wa-color-surface-card, #fff)' : 'transparent';
        btnSubmodeWallet.style.color = isWalletTransfer ? 'var(--wa-color-brand-on-normal, #ea580c)' : 'var(--wa-color-text-quiet, #64748b)';
        btnSubmodeWallet.style.boxShadow = isWalletTransfer ? '0 1px 2px rgba(0,0,0,0.06)' : 'none';
      }
      if (btnSubmodeFamily) {
        btnSubmodeFamily.classList.toggle('is-active', isFamily);
        btnSubmodeFamily.style.background = isFamily ? 'var(--wa-color-surface-card, #fff)' : 'transparent';
        btnSubmodeFamily.style.color = isFamily ? 'var(--wa-color-brand-on-normal, #ea580c)' : 'var(--wa-color-text-quiet, #64748b)';
        btnSubmodeFamily.style.boxShadow = isFamily ? '0 1px 2px rgba(0,0,0,0.06)' : 'none';
      }

      if (submitBtn) {
        submitBtn.textContent = isTransfer ? (isFamily ? 'Save Family Transfer' : 'Save Account Transfer') : 'Save Entry';
      }
      if (txDrawer) {
        const isEdit = txDrawer.hasAttribute('data-edit-id');
        if (isTransfer) {
          txDrawer.label = isEdit
            ? (isFamily ? 'Edit Family Transfer' : 'Edit Account Transfer')
            : (isFamily ? 'Transfer to Family Member' : 'Transfer Between Accounts');
        } else {
          txDrawer.label = isEdit ? 'Edit Transaction' : t('hisab.record_entry', {}, 'Record Transaction');
        }
      }
    };

    const openTxDrawer = (type = 'expense', submode = 'wallet') => {
      if (txDrawer) {
        document.getElementById('tx-form')?.reset();
        currentTransferSubmode = submode;
        
        const txTypeEl = document.getElementById('tx-type');
        if (txTypeEl) txTypeEl.value = type;
        updateTxFormFields(type, submode);

        // Pre-populate date with today
        const dateInput = document.getElementById('tx-date');
        if (dateInput) dateInput.value = new Date().toISOString().slice(0, 10);

        txDrawer.removeAttribute('data-edit-id');
        txDrawer.open = true;
      }
    };

    document.getElementById('tx-type')?.addEventListener('change', (e) => {
      const val = e.target.value;
      updateTxFormFields(val, currentTransferSubmode);
    });

    document.getElementById('btn-tx-submode-wallet')?.addEventListener('click', (e) => {
      e.preventDefault();
      updateTxFormFields('transfer', 'wallet');
    });

    document.getElementById('btn-tx-submode-family')?.addEventListener('click', (e) => {
      e.preventDefault();
      updateTxFormFields('transfer', 'family');
    });

    document.querySelectorAll('.btn-family-preset').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        e.preventDefault();
        const name = chip.dataset.name;
        const recipientInput = document.getElementById('tx-family-recipient');
        if (recipientInput) {
          recipientInput.value = name;
          recipientInput.focus?.();
        }
      });
    });

    const openDebtDrawer = () => {
      if (debtDrawer) {
        debtDrawer.open = true;
      }
    };

    const openSavingsGoalDrawer = () => {
      document.getElementById('savings-goal-form')?.reset();
      if (savingsGoalDrawer) {
        savingsGoalDrawer.open = true;
      }
    };

    const openDepositDrawer = (goalId, goalName) => {
      selectedGoalForDeposit = goalId;
      document.getElementById('savings-deposit-form')?.reset();
      const titleEl = document.getElementById('deposit-goal-title');
      if (titleEl) titleEl.textContent = goalName;

      if (savingsDepositDrawer) {
        savingsDepositDrawer.open = true;
      }
    };

    // Tab switching
    const switchTab = (tab) => {
      document.querySelectorAll('#hisab-tabs .filter-chip').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.tab === tab);
      });
      const analyticsView = document.getElementById('view-analytics');
      const txView = document.getElementById('view-transactions');
      const udhaarView = document.getElementById('view-udhaar');
      const savingsView = document.getElementById('view-savings');

      if (analyticsView) analyticsView.style.display = tab === 'analytics' ? 'block' : 'none';
      if (txView) txView.style.display = tab === 'transactions' ? 'block' : 'none';
      if (udhaarView) udhaarView.style.display = tab === 'udhaar' ? 'block' : 'none';
      if (savingsView) savingsView.style.display = tab === 'savings' ? 'block' : 'none';
    };

    // Immediately bind tab triggers
    document.querySelectorAll('#hisab-tabs .filter-chip').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        switchTab(btn.dataset.tab);
      });
    });

    document.getElementById('btn-view-all-txs')?.addEventListener('click', (e) => {
      e.preventDefault();
      switchTab('transactions');
    });

    // Immediately bind drawer triggers
    document.querySelectorAll('.btn-trigger-tx-drawer, [data-action="open-tx-drawer"], #btn-open-tx-drawer').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTxDrawer();
      });
    });

    document.querySelectorAll('.btn-trigger-transfer-drawer, [data-action="open-transfer-drawer"]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openTxDrawer('transfer');
      });
    });

    document.querySelectorAll('.btn-trigger-debt-drawer, [data-action="open-debt-drawer"], #btn-open-debt-drawer').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openDebtDrawer();
      });
    });

    document.getElementById('btn-trigger-savings-drawer')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openSavingsGoalDrawer();
    });

    // Check URL hash for direct action or tab deep-linking
    const hashStr = window.location.hash || '';
    const queryPart = hashStr.includes('?') ? hashStr.split('?')[1] : '';
    const queryParams = new URLSearchParams(queryPart);
    const actionParam = queryParams.get('action');
    const tabParam = queryParams.get('tab');

    if (actionParam === 'record') {
      openTxDrawer();
    } else if (actionParam === 'transfer') {
      openTxDrawer('transfer');
    } else if (actionParam === 'khata' || actionParam === 'debt') {
      openDebtDrawer();
    } else if (actionParam === 'savings' || tabParam === 'savings') {
      switchTab('savings');
    } else if (tabParam) {
      switchTab(tabParam);
    }

    // CSV Export button in Transactions tab
    document.getElementById('btn-hisab-quick-csv')?.addEventListener('click', () => {
      const txs = householdStore.get()?.transactions || transactions || [];
      if (txs.length === 0) {
        pushToast({ message: 'No transactions to export.', variant: 'warning' });
        return;
      }
      const headers = ['ID', 'Date', 'Type', 'Transfer Subtype', 'Recipient', 'Category', 'Amount (PKR)', 'From Account', 'To Account', 'Notes'];
      const rows = txs.map((t) => [
        t.id,
        t.transaction_date,
        t.type,
        t.transfer_type || (t.type === 'transfer' ? (t.recipient_name ? 'family' : 'wallet') : ''),
        `"${(t.recipient_name || '').replace(/"/g, '""')}"`,
        `"${(t.category || '').replace(/"/g, '""')}"`,
        t.amount,
        t.payment_method || '',
        t.destination_payment_method || '',
        `"${(t.notes || '').replace(/"/g, '""')}"`,
      ]);

      const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gharly-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      pushToast({ message: 'Transactions exported to CSV!', variant: 'success' });
    });

    // Default today for tx-date
    const txDateInput = document.getElementById('tx-date');
    if (txDateInput) txDateInput.value = new Date().toISOString().slice(0, 10);

    const debtDueInput = document.getElementById('debt-due');
    if (debtDueInput) debtDueInput.value = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

    // Deep linking: check query parameters (e.g. #/hisab?action=record or #/hisab?action=debt)
    if (params?.action === 'add-account' || params?.action === 'account') {
      setTimeout(() => {
        openAddAccountDrawer();
      }, 50);
      window.history.replaceState(null, '', '#/hisab');
    }
    if (params?.action === 'record' || params?.action === 'spend' || params?.action === 'add' || params?.action === 'expense' || params?.action === 'income') {
      setTimeout(() => {
        openTxDrawer(params?.type === 'income' || params?.action === 'income' ? 'income' : 'expense');
      }, 50);
      window.history.replaceState(null, '', '#/hisab');
    }
    if (params?.action === 'transfer') {
      setTimeout(() => {
        openTxDrawer('transfer');
      }, 50);
      window.history.replaceState(null, '', '#/hisab');
    }
    if (params?.action === 'debt' || params?.action === 'udhaar') {
      setTimeout(() => {
        openDebtDrawer();
      }, 50);
      window.history.replaceState(null, '', '#/hisab');
    }
    if (params?.tab) {
      switchTab(params.tab);
    }

    let currentTxFilter = 'all';
    document.querySelectorAll('.btn-tx-filter').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        currentTxFilter = btn.dataset.filter;
        
        // Update active state
        document.querySelectorAll('.btn-tx-filter').forEach((b) => {
          const isActive = b.dataset.filter === currentTxFilter;
          b.classList.toggle('is-active', isActive);
          if (isActive) {
            b.style.borderColor = 'var(--wa-color-brand-border, #ea580c)';
            b.style.background = 'var(--wa-color-brand-surface, #fff7ed)';
            b.style.color = 'var(--wa-color-brand-on-normal, #ea580c)';
          } else {
            b.style.borderColor = 'var(--wa-color-surface-border, #e2e8f0)';
            b.style.background = 'var(--wa-color-surface, #fff)';
            b.style.color = 'var(--wa-color-text-normal, #334155)';
          }
        });
        
        // Re-render list
        renderTransactions();
      });
    });

    let selectedInterval = 'days';

    const renderChartBars = () => {
      const chartBarsEls = document.querySelectorAll('.hisab-chart-bars-target');
      const hintEls = document.querySelectorAll('.chart-interval-hint-target');

      // Update button active state across all interval tabs
      document.querySelectorAll('.btn-chart-interval').forEach((btn) => {
        const isActive = btn.dataset.interval === selectedInterval;
        btn.classList.toggle('is-active', isActive);
        btn.style.color = isActive ? 'var(--wa-color-brand-on-normal, #ea580c)' : 'var(--wa-color-text-quiet, #64748b)';
        btn.style.background = isActive ? 'var(--wa-color-surface-card, #ffffff)' : 'transparent';
        btn.style.boxShadow = isActive ? '0 1px 3px rgba(0,0,0,0.1)' : 'none';
      });

      if (hintEls) {
        hintEls.forEach((h) => {
          h.textContent = selectedInterval === 'days' ? 'Daily view' : selectedInterval === 'weeks' ? 'Weekly view' : 'Monthly view';
        });
      }

      let items = [];
      const today = new Date();

      if (selectedInterval === 'days') {
        // Daily view
        const curYear = today.getFullYear();
        const curMonth = today.getMonth();
        const daysInMonth = new Date(curYear, curMonth + 1, 0).getDate();
        const maxDayNum = Math.min(today.getDate() + 1, daysInMonth);
        const dayBuckets = {};

        for (let d = 1; d <= maxDayNum; d++) {
          const dStr = `${curYear}-${String(curMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const dateObj = new Date(curYear, curMonth, d);
          const dayShort = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
          dayBuckets[dStr] = {
            label: `${d} ${dayShort}`,
            fullDate: dStr,
            income: 0,
            expense: 0,
            txs: [],
          };
        }

        transactions.forEach((t) => {
          let tDate = '';
          const raw = t.date || t.transaction_date;
          if (raw) {
            const p = new Date(String(raw).replace(' ', 'T'));
            if (!isNaN(p.getTime())) tDate = p.toISOString().slice(0, 10);
          }
          if (!tDate) tDate = today.toISOString().slice(0, 10);

          if (!dayBuckets[tDate]) {
            const p = new Date(tDate);
            const d = !isNaN(p.getDate()) ? p.getDate() : 1;
            const dayShort = !isNaN(p.getTime()) ? p.toLocaleDateString('en-US', { weekday: 'short' }) : '';
            dayBuckets[tDate] = {
              label: `${d} ${dayShort}`,
              fullDate: tDate,
              income: 0,
              expense: 0,
              txs: [],
            };
          }

          const amt = parseFloat(t.amount || 0);
          if (t.type === 'income') {
            dayBuckets[tDate].income += amt;
          } else {
            dayBuckets[tDate].expense += amt;
          }
          dayBuckets[tDate].txs.push(t);
        });

        const allKeys = Object.keys(dayBuckets).sort();
        items = allKeys.map((k) => dayBuckets[k]);
        if (items.length > 10) {
          const activeOrRecent = items.filter((item, idx) => item.income > 0 || item.expense > 0 || idx >= items.length - 7);
          if (activeOrRecent.length >= 5) {
            items = activeOrRecent;
          }
        }
      } else if (selectedInterval === 'weeks') {
        // Weekly view
        const weekBuckets = [
          { label: 'Week 1', sub: '1–7', income: 0, expense: 0, txs: [] },
          { label: 'Week 2', sub: '8–14', income: 0, expense: 0, txs: [] },
          { label: 'Week 3', sub: '15–21', income: 0, expense: 0, txs: [] },
          { label: 'Week 4', sub: '22–31', income: 0, expense: 0, txs: [] },
        ];

        transactions.forEach((t) => {
          let d = 1;
          const raw = t.date || t.transaction_date;
          if (raw) {
            const p = new Date(String(raw).replace(' ', 'T'));
            if (!isNaN(p.getDate())) d = p.getDate();
          }
          const wIdx = d <= 7 ? 0 : d <= 14 ? 1 : d <= 21 ? 2 : 3;
          const amt = parseFloat(t.amount || 0);
          if (t.type === 'income') {
            weekBuckets[wIdx].income += amt;
          } else {
            weekBuckets[wIdx].expense += amt;
          }
          weekBuckets[wIdx].txs.push(t);
        });

        if (transactions.length === 0 && backendSummary?.weekly_pace && Array.isArray(backendSummary.weekly_pace)) {
          backendSummary.weekly_pace.forEach((w, idx) => {
            if (weekBuckets[idx]) {
              weekBuckets[idx].expense = parseFloat(w.amount || 0);
            }
          });
        }

        items = weekBuckets;
      } else if (selectedInterval === 'months') {
        // Monthly view
        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const mBuckets = [];
        for (let i = 5; i >= 0; i--) {
          const mDate = new Date(today.getFullYear(), today.getMonth() - i, 1);
          mBuckets.push({
            label: monthNames[mDate.getMonth()],
            year: mDate.getFullYear(),
            monthKey: `${mDate.getFullYear()}-${String(mDate.getMonth() + 1).padStart(2, '0')}`,
            income: 0,
            expense: 0,
            txs: [],
          });
        }

        transactions.forEach((t) => {
          let mKey = '';
          const raw = t.date || t.transaction_date;
          if (raw) {
            const p = new Date(String(raw).replace(' ', 'T'));
            if (!isNaN(p.getTime())) mKey = `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}`;
          }
          if (!mKey) mKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
          const b = mBuckets.find((m) => m.monthKey === mKey);
          const amt = parseFloat(t.amount || 0);
          if (b) {
            if (t.type === 'income') b.income += amt;
            else b.expense += amt;
            b.txs.push(t);
          }
        });

        const currentMBucket = mBuckets[mBuckets.length - 1];
        if (currentMBucket && currentMBucket.income === 0 && currentMBucket.expense === 0 && (income > 0 || expense > 0)) {
          currentMBucket.income = income;
          currentMBucket.expense = expense;
        }

        items = mBuckets;
      }

      const maxVal = Math.max(...items.map((i) => Math.max(i.income || 0, i.expense || 0)), 1);
      const hasAnyData = items.some((i) => (i.income > 0 || i.expense > 0));

      let chartHTML = '';
      if (!hasAnyData && transactions.length === 0) {
        chartHTML = `
          <div style="display:flex; width:100%; gap:8px; height:130px; align-items:flex-end; padding:8px 4px 4px; box-sizing:border-box;">
            ${[1, 2, 3, 4].map(w => `
              <div style="flex:1; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; gap:6px;">
                <span style="font-size:0.68rem; color:var(--wa-color-text-quiet, #64748b);">-</span>
                <div style="width:100%; height:75px; background:var(--wa-color-surface-lowered, #f1f5f9); border:1px solid var(--wa-color-surface-border, #e2e8f0); border-radius:8px; box-sizing:border-box;"></div>
                <span style="font-size:0.72rem; font-weight:600; color:var(--wa-color-text-quiet, #64748b);">Week ${w}</span>
              </div>
            `).join('')}
          </div>
        `;
      } else {
        chartHTML = `
          <div style="display:flex; width:100%; gap:8px; height:135px; align-items:flex-end; padding:6px 2px 4px; box-sizing:border-box; overflow-x:auto; -webkit-overflow-scrolling:touch;">
            ${items.map((item) => {
              const incPct = item.income > 0 ? Math.round((item.income / maxVal) * 100) : 0;
              const expPct = item.expense > 0 ? Math.round((item.expense / maxVal) * 100) : 0;
              
              let topLabel = '-';
              if (item.income > 0 && item.expense > 0) {
                topLabel = `+${formatAmount(item.income)}`;
              } else if (item.income > 0) {
                topLabel = `+${formatAmount(item.income)}`;
              } else if (item.expense > 0) {
                topLabel = `-${formatAmount(item.expense)}`;
              }

              const tooltipText = `${item.label}${item.sub ? ' (' + item.sub + ')' : ''}: Income PKR ${item.income.toLocaleString()} | Expense PKR ${item.expense.toLocaleString()} (${item.txs ? item.txs.length : 0} entries)`;

              return `
                <div style="flex:1; min-width:44px; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; gap:5px; cursor:pointer;" title="${tooltipText}">
                  <span style="font-size:0.65rem; font-weight:750; color:${item.income > 0 ? 'var(--wa-color-green-40, #16a34a)' : (item.expense > 0 ? 'var(--wa-color-brand-on-normal, #ea580c)' : 'var(--wa-color-text-quiet, #64748b)')}; white-space:nowrap;">
                    ${topLabel}
                  </span>
                  <div style="width:100%; height:80px; display:flex; align-items:flex-end; justify-content:center; gap:3px; background:var(--wa-color-surface-lowered, #f1f5f9); border:1px solid var(--wa-color-surface-border, #e2e8f0); border-radius:8px; padding:3px; box-sizing:border-box;">
                    <!-- Income Bar (Green) -->
                    <div style="flex:1; max-width:14px; height:${Math.max(item.income > 0 ? 12 : 0, incPct)}%; min-height:${item.income > 0 ? '6px' : '0'}; background:var(--wa-color-green-40, #16a34a); border-radius:4px; transition:height 0.4s ease;" title="Income: PKR ${item.income.toLocaleString()}"></div>
                    <!-- Expense Bar (Orange/Red) -->
                    <div style="flex:1; max-width:14px; height:${Math.max(item.expense > 0 ? 12 : 0, expPct)}%; min-height:${item.expense > 0 ? '6px' : '0'}; background:var(--wa-color-brand-fill, #ea580c); border-radius:4px; transition:height 0.4s ease;" title="Expense: PKR ${item.expense.toLocaleString()}"></div>
                  </div>
                  <span style="font-size:0.68rem; font-weight:600; color:var(--wa-color-text-quiet, #64748b); white-space:nowrap;">${item.label}</span>
                </div>
              `;
            }).join('')}
          </div>
        `;
      }

      chartBarsEls.forEach((el) => { el.innerHTML = chartHTML; });
    };

    // Wire chart interval tabs
    document.querySelectorAll('.btn-chart-interval').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        selectedInterval = btn.dataset.interval;
        renderChartBars();
      });
    });

    const updateSummaries = () => {
      const storeState = householdStore.get();
      const sum = storeState.summary || backendSummary;

      let familyTransfers = 0;
      if (sum && (sum.income !== undefined || sum.total_income !== undefined)) {
        income = parseFloat(sum.income !== undefined ? sum.income : (sum.total_income || 0));
        expense = parseFloat(sum.expenses !== undefined ? sum.expenses : (sum.total_expense || 0));
        familyTransfers = parseFloat(sum.family_transfers !== undefined ? sum.family_transfers : 0);
      } else {
        income = transactions.filter(t => t.type === 'income').reduce((acc, t) => acc + parseFloat(t.amount || 0), 0);
        expense = transactions.filter(t => t.type === 'expense').reduce((acc, t) => acc + parseFloat(t.amount || 0), 0);
        familyTransfers = transactions.filter(t => t.type === 'transfer' && (t.transfer_type === 'family' || t.recipient_name)).reduce((acc, t) => acc + parseFloat(t.amount || 0), 0);
      }

      // Authoritative Net Balance: Income minus household expenses minus familial support/gifts
      const net = (sum?.balance !== undefined)
        ? parseFloat(sum.balance)
        : (sum?.net_savings !== undefined ? parseFloat(sum.net_savings) : (income - expense - familyTransfers));

      const incomeEl = document.getElementById('hisab-total-income');
      const expenseEl = document.getElementById('hisab-total-expense');
      const netEl = document.getElementById('hisab-total-net');
      const netBadge = document.getElementById('hisab-net-badge');
      const heroSub = document.getElementById('hisab-hero-sub');
      const paceBadges = document.querySelectorAll('#hisab-pace-badge, .hisab-pace-badge');
      const chartBarsEls = document.querySelectorAll('.hisab-chart-bars-target');
      const catListEls = document.querySelectorAll('.hisab-category-breakdown-target');
      const insightEl = document.getElementById('hisab-insight-text');

      if (incomeEl) incomeEl.textContent = `PKR ${formatAmount(income)}`;
      if (expenseEl) expenseEl.textContent = `PKR ${formatAmount(expense)}`;
      if (netEl) {
        netEl.textContent = `${net < 0 ? '-' : ''}PKR ${formatAmount(Math.abs(net))}`;
        netEl.style.color = net >= 0 ? 'var(--wa-color-green-40)' : 'var(--wa-color-red-40)';
      }
      if (netBadge) {
        if (income === 0 && expense === 0 && familyTransfers === 0) {
          netBadge.textContent = 'BALANCED';
          netBadge.className = 'wa-tag badge-neutral';
        } else {
          netBadge.textContent = net >= 0 ? 'SURPLUS' : 'DEFICIT';
          netBadge.className = `wa-tag ${net >= 0 ? 'badge-emerald' : 'badge-rose'}`;
        }
      }
      if (heroSub) {
        if (income === 0 && expense === 0 && familyTransfers === 0) {
          heroSub.textContent = 'No income or expenses recorded this month';
        } else if (familyTransfers > 0) {
          heroSub.textContent = net >= 0
            ? `Surplus funds after expenses & PKR ${formatAmount(familyTransfers)} family support`
            : `Expenses and PKR ${formatAmount(familyTransfers)} family support exceed income`;
        } else {
          heroSub.textContent = net >= 0 ? 'Healthy surplus funds available this month' : 'Monthly expenses exceed total income';
        }
      }

      // Multi-Wallet & Custom Accounts Balances Update
      renderAccountsUI();

      paceBadges.forEach((pb) => {
        if (income === 0 && expense === 0 && familyTransfers === 0) {
          pb.textContent = 'No Activity';
          pb.className = 'wa-tag badge-neutral';
        } else {
          pb.textContent = net >= 0 ? 'Good Pace' : 'High Spending';
          pb.className = `wa-tag ${net >= 0 ? 'badge-emerald' : 'badge-amber'}`;
        }
      });

      // 1. DYNAMIC MULTI-INTERVAL SPENDING & CASHFLOW CHART
      renderChartBars();

      // 2. DYNAMIC EXPENSE CATEGORY BREAKDOWN
      const expenseTxs = transactions.filter((t) => t.type === 'expense');
      const catTotals = {};
      const catCounts = {};
      expenseTxs.forEach((t) => {
        const cat = t.category || 'Other';
        catTotals[cat] = (catTotals[cat] || 0) + parseFloat(t.amount || 0);
        catCounts[cat] = (catCounts[cat] || 0) + 1;
      });

      if (Object.keys(catTotals).length === 0 && backendSummary?.categories && Array.isArray(backendSummary.categories)) {
        backendSummary.categories.forEach((c) => {
          const cat = c.category || 'Other';
          catTotals[cat] = parseFloat(c.total || 0);
          catCounts[cat] = 1;
        });
      }

      const catList = Object.entries(catTotals)
        .map(([category, total]) => ({ category, total, count: catCounts[category] || 1 }))
        .sort((a, b) => b.total - a.total);

      const totalSpent = catList.reduce((acc, c) => acc + c.total, 0) || expense || 1;

      let catBreakdownHTML = '';
      if (catList.length === 0) {
        catBreakdownHTML = `
          <div style="text-align:center; padding:1.25rem 0; color:var(--wa-color-text-quiet); font-size:0.85rem;">
            No expense records logged yet for this month.
          </div>
        `;
      } else {
        catBreakdownHTML = catList.map((c) => {
          const meta = getCategoryMeta(c.category);
          const pct = Math.max(3, Math.round((c.total / totalSpent) * 100));
          return `
            <div style="cursor:pointer; padding:0.25rem 0; margin-bottom:0.6rem;" title="${c.count} ${c.count === 1 ? 'transaction' : 'transactions'} in ${c.category} totaling PKR ${c.total.toLocaleString()}">
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.85rem; margin-bottom:0.35rem;">
                <span style="display:inline-flex; align-items:center; gap:8px; font-weight:600;">
                  <span style="color:${meta.color}; display:inline-flex; align-items:center;">${icon(meta.icon)}</span>
                  <span>${c.category}</span>
                </span>
                <span style="font-size:0.85rem;">
                  <strong>PKR ${formatAmount(c.total)}</strong>
                  <span class="text-quiet" style="font-size:0.75rem; font-weight:500; margin-left:4px;">(${pct}%)</span>
                </span>
              </div>
              <div style="height:8px; background:var(--wa-color-surface-border, #e2e8f0); border-radius:99px; overflow:hidden;">
                <div style="width:${pct}%; height:100%; background:${meta.color}; border-radius:99px; transition:width 0.4s ease;"></div>
              </div>
            </div>
          `;
        }).join('');
      }
      catListEls.forEach((el) => { el.innerHTML = catBreakdownHTML; });

      // 3. DYNAMIC HOUSEHOLD INSIGHT
      if (insightEl) {
        if (income === 0 && expense === 0) {
          insightEl.textContent = 'No transactions recorded yet this month. Tap "+ Record Entry" to log your household income or expenses.';
        } else if (net >= 0) {
          const rate = income > 0 ? Math.round((net / income) * 100) : 100;
          let text = `Healthy monthly surplus of PKR ${formatAmount(net)} (${rate}% savings rate). `;
          if (catList.length > 0) {
            const top = catList[0];
            const topPct = Math.round((top.total / totalSpent) * 100);
            text += `Top expenditure is ${top.category} at PKR ${formatAmount(top.total)} (${topPct}% of expenses)`;
            if (catList.length > 1) {
              const second = catList[1];
              const secondPct = Math.round((second.total / totalSpent) * 100);
              text += ` followed by ${second.category} (${secondPct}%).`;
            } else {
              text += '.';
            }
          }
          insightEl.textContent = text;
        } else {
          const deficit = Math.abs(net);
          let text = `Monthly expenses (PKR ${formatAmount(expense)}) exceed total income by PKR ${formatAmount(deficit)}. `;
          if (catList.length > 0) {
            const top = catList[0];
            const topPct = Math.round((top.total / totalSpent) * 100);
            text += `${top.category} is your highest expense driver (${topPct}% of spending at PKR ${formatAmount(top.total)}).`;
          }
          insightEl.textContent = text;
        }
      }
    };

    const renderTransactions = () => {
      const listEl = document.getElementById('transactions-list');
      const overviewPreviewEl = document.getElementById('overview-transactions-preview');

      const filteredTxs = transactions.filter((t) => typeof currentTxFilter === 'undefined' || currentTxFilter === 'all' || t.type === currentTxFilter);

      const txCardHTML = (t) => {
        const isTransfer = t.type === 'transfer';
        const isIncome = t.type === 'income';
        const isFamilyTransfer = isTransfer && (t.transfer_type === 'family' || Boolean(t.recipient_name));

        let iconName = 'arrow-up-right';
        let iconBg = 'var(--wa-color-red-90)';
        let iconColor = 'var(--wa-color-red-40)';
        let amountPrefix = '-';
        let amountColor = 'var(--wa-color-red-40)';
        let title = t.notes || t.title || t.category;
        let subtitle = `${t.category} &bull; ${formatDate(t.date)}`;

        if (isIncome) {
          iconName = 'arrow-down';
          iconBg = 'var(--wa-color-green-90)';
          iconColor = 'var(--wa-color-green-40)';
          amountPrefix = '+';
          amountColor = 'var(--wa-color-green-40)';
        } else if (isFamilyTransfer) {
          iconName = 'heart';
          iconBg = 'var(--wa-color-purple-90, #f3e8ff)';
          iconColor = '#9333ea';
          amountPrefix = '-';
          amountColor = 'var(--wa-color-text-normal, #0f172a)';
          const fromAcc = t.payment_method || 'Cash';
          const toWhom = t.recipient_name || 'Family Member';
          title = t.notes || `To: ${toWhom}`;
          subtitle = `${toWhom} &bull; ${t.category || 'Family Support'} &bull; ${fromAcc} &bull; ${formatDate(t.date)}`;
        } else if (isTransfer) {
          iconName = 'arrow-right-arrow-left';
          iconBg = 'var(--wa-color-blue-90, #dbeafe)';
          iconColor = '#2563eb';
          amountPrefix = '';
          amountColor = 'var(--wa-color-text-normal, #0f172a)';
          const fromAcc = t.payment_method || 'Bank';
          const toAcc = t.destination_payment_method || 'Cash';
          title = t.notes || `Transfer: ${fromAcc} → ${toAcc}`;
          subtitle = `${fromAcc} &rarr; ${toAcc} &bull; ${formatDate(t.date)}`;
        }

        return `
          <div class="card list-row" data-tx-id="${t.id}" style="display:flex; align-items:center; justify-content:space-between; padding:0.85rem 1rem;">
            <div style="display:flex; align-items:center; gap:0.75rem; flex: 1;">
              <div class="list-row__icon" style="background:${iconBg}; color:${iconColor};">
                ${icon(iconName)}
              </div>
              <div>
                <div style="font-weight:600; font-size:0.95rem;">${title}</div>
                <div class="text-quiet" style="font-size:0.8rem;">${subtitle}</div>
              </div>
            </div>
            <div style="text-align:right;">
              <div style="font-weight:700; font-size:1rem; color:${amountColor};">
                ${amountPrefix ? amountPrefix + ' ' : ''}PKR ${parseFloat(t.amount || 0).toLocaleString()}
              </div>
              <div style="display:flex; justify-content:flex-end; gap:0.4rem; margin-top:0.3rem;">
                <button class="btn-tx-edit" data-id="${t.id}" style="background:transparent; border:none; color:var(--wa-color-text-quiet); cursor:pointer; padding:2px;">
                  ${icon('pen')}
                </button>
                <button class="btn-tx-delete" data-id="${t.id}" style="background:transparent; border:none; color:var(--wa-color-red-40); cursor:pointer; padding:2px;">
                  ${icon('trash-can')}
                </button>
              </div>
            </div>
          </div>
        `;
      };

      if (listEl) {
        if (filteredTxs.length === 0) {
          listEl.innerHTML = `
            <div class="card" style="text-align:center; padding:1.5rem 1rem;">
              <p style="margin:0; font-weight:500;">No transactions found.</p>
              <p class="text-quiet" style="font-size:0.85rem; margin-top:0.3rem;">Tap "+ Entry" or "Transfer" to log transactions.</p>
            </div>
          `;
        } else {
          listEl.innerHTML = filteredTxs.map(txCardHTML).join('');
        }
      }

      if (overviewPreviewEl) {
        if (transactions.length === 0) {
          overviewPreviewEl.innerHTML = `
            <div class="card" style="text-align:center; padding:1.5rem 1rem;">
              <p style="margin:0; font-weight:500;">No transactions recorded this month.</p>
              <p class="text-quiet" style="font-size:0.85rem; margin-top:0.3rem;">Tap "+ Record Entry" or "Transfer" to log transactions.</p>
            </div>
          `;
        } else {
          overviewPreviewEl.innerHTML = transactions.slice(0, 4).map(txCardHTML).join('');
        }
      }

      // Attach Delete Listeners
      const attachTxListeners = (container) => {
        if (!container) return;
        
        // Delete
        container.querySelectorAll('.btn-tx-delete').forEach((btn) => {
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const txId = btn.getAttribute('data-id');
            const tx = transactions.find((t) => String(t.id) === String(txId));
            if (!tx) return;

            const confirmed = await confirmDialog({
              title: 'Delete Transaction',
              message: `Are you sure you want to delete ${tx.type === 'transfer' ? 'transfer' : (tx.type === 'income' ? 'income' : 'expense')} of PKR ${parseFloat(tx.amount || 0).toLocaleString()}?`,
              confirmText: 'Delete',
              variant: 'danger'
            });

            if (!confirmed) return;
            pushToast({ message: 'Transaction deleting...', variant: 'neutral' });

            try {
              await householdSync.mutate({
                entity: 'transaction',
                operation: 'delete',
                optimisticUpdate: (prev) => {
                  const txToDelete = (prev.transactions || []).find((t) => String(t.id) === String(txId)) || tx;
                  const updatedTxs = (prev.transactions || []).filter((t) => String(t.id) !== String(txId));
                  const financialPatch = applyFinancialDelta(prev, txToDelete, null);
                  return {
                    transactions: updatedTxs,
                    ...financialPatch,
                  };
                },
                apiCall: () => {
                  if (String(txId).startsWith('local-')) return Promise.resolve({ success: true });
                  return api.deleteHisabTransaction(txId, hid);
                },
              });
              pushToast({ message: 'Transaction deleted', variant: 'success' });
            } catch (err) {
              console.error('Failed to delete transaction', err);
              pushToast({ message: 'Failed to delete transaction', variant: 'danger' });
            }
          });
        });

        // Edit
        container.querySelectorAll('.btn-tx-edit').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const txId = btn.getAttribute('data-id');
            const tx = transactions.find((t) => String(t.id) === String(txId));
            if (!tx) return;

            // Open the new entry drawer and populate it
            const isFamily = tx.type === 'transfer' && (tx.transfer_type === 'family' || Boolean(tx.recipient_name));
            const submode = isFamily ? 'family' : 'wallet';

            document.getElementById('tx-amount').value = tx.amount;
            document.getElementById('tx-type').value = tx.type;
            updateTxFormFields(tx.type, submode);

            if (tx.type === 'transfer') {
              if (isFamily) {
                if (document.getElementById('tx-family-source-wallet')) document.getElementById('tx-family-source-wallet').value = tx.payment_method || 'Cash';
                if (document.getElementById('tx-family-recipient')) document.getElementById('tx-family-recipient').value = tx.recipient_name || '';
                if (document.getElementById('tx-family-category')) document.getElementById('tx-family-category').value = tx.category || 'Allowance';
              } else {
                if (document.getElementById('tx-from-wallet')) document.getElementById('tx-from-wallet').value = tx.payment_method || 'Bank';
                if (document.getElementById('tx-to-wallet')) document.getElementById('tx-to-wallet').value = tx.destination_payment_method || 'Cash';
              }
            } else {
              if (document.getElementById('tx-category')) document.getElementById('tx-category').value = tx.category || 'Other';
              if (document.getElementById('tx-payment-method')) document.getElementById('tx-payment-method').value = tx.payment_method || 'Cash';
            }

            document.getElementById('tx-date').value = (tx.date || '').split('T')[0];
            document.getElementById('tx-notes').value = tx.notes || tx.title || '';
            
            // Save txId on the drawer or a hidden field so we know it's an edit
            const drawerEl = document.getElementById('tx-drawer');
            if (drawerEl) {
              drawerEl.setAttribute('data-edit-id', tx.id);
              drawerEl.label = tx.type === 'transfer' ? (isFamily ? 'Edit Family Transfer' : 'Edit Account Transfer') : 'Edit Transaction';
              drawerEl.open = true;
            }
          });
        });
      };

      attachTxListeners(listEl);
      attachTxListeners(overviewPreviewEl);
    };

    const renderDebts = () => {
      const listEl = document.getElementById('debts-list');
      if (!listEl) return;

      if (debts.length === 0) {
        listEl.innerHTML = `
          <div class="card" style="text-align:center; padding:2rem 1rem;">
            <p style="margin:0; font-weight:500;">${t('hisab.no_debts', {}, 'No active debts or receivables.')}</p>
            <p class="text-quiet" style="font-size:0.85rem; margin-top:0.3rem;">All household lendings and borrowings are settled.</p>
          </div>
        `;
        return;
      }

      listEl.innerHTML = debts.map((d) => {
        const remaining = parseFloat(d.amount || 0) - parseFloat(d.paid || d.paid_amount || 0);
        const dueFormatted = formatDate(d.due || d.due_date);
        return `
          <div class="card" style="padding:1rem;">
            <div style="display:flex; justify-content:space-between; align-items:flex-start;">
              <div>
                <span class="wa-tag ${d.direction === 'lent' ? 'badge-amber' : 'badge-purple'}">
                  ${d.direction === 'lent' ? t('hisab.money_owed_to_me', {}, 'Receivable (Lent)') : t('hisab.money_i_owe', {}, 'Payable (Borrowed)')}
                </span>
                <h4 style="margin:0.4rem 0 0.2rem 0; font-size:1.05rem;">${d.person || d.person_name}</h4>
                <div class="text-quiet" style="font-size:0.8rem;">Due: ${dueFormatted} &bull; Phone: ${d.phone || d.person_phone || 'N/A'}</div>
              </div>
              <div style="text-align:right;">
                <div style="font-size:1.1rem; font-weight:700;">PKR ${remaining.toLocaleString()}</div>
                <div class="text-quiet" style="font-size:0.75rem;">Total: PKR ${parseFloat(d.amount).toLocaleString()}</div>
              </div>
            </div>

            <div style="display:flex; gap:0.5rem; margin-top:0.85rem;">
              ${
                d.direction === 'lent'
                  ? `
                    <wa-button size="s" appearance="outlined" data-whatsapp-debt="${d.id}" style="flex:1;">
                      ${icon('comment-sms')} ${t('hisab.whatsapp_reminder', {}, 'WhatsApp Reminder')}
                    </wa-button>
                  `
                  : ''
              }
              <wa-button size="s" variant="brand" data-settle-debt="${d.id}" style="flex:1;">
                ${t('hisab.settle_paid', {}, 'Settle / Paid')}
              </wa-button>
            </div>
          </div>
        `;
      }).join('');

      // WhatsApp reminders
      listEl.querySelectorAll('[data-whatsapp-debt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const debtId = btn.dataset.whatsappDebt;
          const d = debts.find((item) => String(item.id) === String(debtId));
          if (d) {
            const remaining = parseFloat(d.amount) - parseFloat(d.paid || d.paid_amount || 0);
            const text = `Salam ${d.person || d.person_name}, gentle reminder regarding the pending amount of PKR ${remaining.toLocaleString()} (due ${d.due || d.due_date || 'soon'}). Please settle when convenient. Thank you! - GharlyApp`;
            const cleanPhone = (d.phone || d.person_phone || '').replace(/[^0-9]/g, '');
            window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank');
          }
        });
      });

      // Settle debt
      listEl.querySelectorAll('[data-settle-debt]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const debtId = btn.dataset.settleDebt;
          const d = debts.find((item) => String(item.id) === String(debtId));
          if (d) {
            try {
              await householdSync.mutate({
                entity: 'debt',
                operation: 'settle',
                optimisticUpdate: (prev) => {
                  const updatedDebts = (prev.debts || []).filter((item) => String(item.id) !== String(debtId));
                  return { debts: updatedDebts };
                },
                apiCall: () => api.settleHisabDebt(debtId, d.amount, hid),
              });
              pushToast({ message: 'Debt marked settled', variant: 'success' });
            } catch (e) {
              console.warn('Debt settle fallback', e);
            }
          }
        });
      });
    };

    const renderSavingsGoals = () => {
      const container = document.getElementById('savings-goals-list');
      if (!container) return;

      if (savingsGoals.length === 0) {
        container.innerHTML = `
          <div class="card" style="text-align:center; padding:1.75rem 1rem;">
            <div style="width:44px; height:44px; border-radius:50%; background:var(--wa-color-brand-fill-quiet); color:var(--wa-color-brand-on-quiet); display:inline-flex; align-items:center; justify-content:center; font-size:1.25rem; margin-bottom:0.6rem;">
              ${icon('bullseye')}
            </div>
            <h4 style="margin:0; font-size:0.95rem; font-weight:700;">No Savings Targets Yet</h4>
            <p class="text-quiet" style="font-size:0.82rem; margin:0.3rem auto 0.9rem; max-width:280px;">
              Create targets for Emergency Fund, Eid Shopping, Home Appliances, or Umrah.
            </p>
            <wa-button variant="brand" size="s" id="btn-empty-create-savings">
              ${icon('plus')} Create First Target
            </wa-button>
          </div>
        `;
        document.getElementById('btn-empty-create-savings')?.addEventListener('click', () => openSavingsGoalDrawer());
        return;
      }

      container.innerHTML = savingsGoals.map((g) => {
        const cur = parseFloat(g.current_amount || 0);
        const tgt = parseFloat(g.target_amount || 1);
        const pct = Math.min(100, Math.round((cur / tgt) * 100));
        const isReached = g.status === 'reached' || pct >= 100;
        const remaining = Math.max(0, tgt - cur);
        const statusBadge = isReached
          ? `<span class="wa-tag badge-emerald">${icon('circle-check')} Reached</span>`
          : `<span class="wa-tag badge-blue">${pct}% Saved</span>`;

        return `
          <div class="card" style="padding:1rem; border-radius:14px; ${isReached ? 'border:1.5px solid #16a34a;' : ''}">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem; margin-bottom:0.6rem;">
              <div>
                <div style="display:flex; align-items:center; gap:0.4rem; margin-bottom:0.2rem;">
                  <span class="wa-tag badge-gray" style="font-size:0.7rem; font-weight:700;">${g.category || 'General'}</span>
                  ${statusBadge}
                </div>
                <h4 style="margin:0; font-size:1.05rem; font-weight:800;">${g.name}</h4>
                ${g.notes ? `<div class="text-quiet" style="font-size:0.78rem; margin-top:2px;">${g.notes}</div>` : ''}
              </div>
              <button type="button" class="btn-delete-savings-goal" data-id="${g.id}" data-name="${g.name}" style="background:none; border:none; color:var(--wa-color-text-quiet); cursor:pointer; padding:4px;" title="Delete Goal">
                ${icon('trash-can')}
              </button>
            </div>

            <div style="height:8px; background:var(--wa-color-surface-border, #e2e8f0); border-radius:99px; overflow:hidden; margin-bottom:0.6rem;">
              <div style="width:${pct}%; height:100%; background:${isReached ? '#16a34a' : 'var(--wa-color-brand-fill, #ea580c)'}; border-radius:99px; transition:width 0.4s ease;"></div>
            </div>

            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
              <div style="font-size:0.82rem;">
                <span style="font-weight:800; font-size:0.95rem; color:var(--wa-color-text-normal);">PKR ${cur.toLocaleString()}</span>
                <span class="text-quiet"> / PKR ${tgt.toLocaleString()}</span>
                ${!isReached ? `<div class="text-quiet" style="font-size:0.75rem;">PKR ${remaining.toLocaleString()} left${g.target_date ? ` &bull; Due ${formatDate(g.target_date)}` : ''}</div>` : ''}
              </div>

              ${!isReached ? `
                <wa-button size="s" variant="brand" class="btn-deposit-to-goal" data-id="${g.id}" data-name="${g.name}">
                  ${icon('plus')} Deposit
                </wa-button>
              ` : `
                <wa-tag size="s" variant="success">${icon('check')} Target Met</wa-tag>
              `}
            </div>
          </div>
        `;
      }).join('');

      container.querySelectorAll('.btn-deposit-to-goal').forEach((btn) => {
        btn.addEventListener('click', () => {
          openDepositDrawer(btn.dataset.id, btn.dataset.name);
        });
      });

      container.querySelectorAll('.btn-delete-savings-goal').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.id;
          const name = btn.dataset.name;
          const confirmed = await confirmDialog({
            title: 'Delete Savings Target',
            message: `Are you sure you want to delete "${name}"?`,
            confirmText: 'Delete',
            variant: 'danger',
          });
          if (confirmed) {
            try {
              await api.deleteSavingsGoal(id, hid);
              pushToast({ message: 'Savings goal deleted.', variant: 'neutral' });
              await householdSync.sync({ force: true });
            } catch (err) {
              pushToast({ message: 'Failed to delete savings goal.', variant: 'danger' });
            }
          }
        });
      });
    };

    const getInputValue = (id) => {
      const el = document.getElementById(id);
      if (!el) return '';
      if (el.value !== undefined && el.value !== null && el.value !== '') return String(el.value);
      const inner = el.shadowRoot ? el.shadowRoot.querySelector('input, select, textarea') : el.querySelector('input, select, textarea');
      if (inner && inner.value !== undefined && inner.value !== null && inner.value !== '') return String(inner.value);
      return el.getAttribute('value') || '';
    };

    const saveLocalHisab = () => {
      try {
        localStorage.setItem(`digez_hisab_txs_${hid}`, JSON.stringify(transactions));
        localStorage.setItem(`digez_hisab_debts_${hid}`, JSON.stringify(debts));
      } catch (e) {}
    };

    const loadLocalHisab = () => {
      try {
        const rawTxs = localStorage.getItem(`digez_hisab_txs_${hid}`);
        if (rawTxs) transactions = JSON.parse(rawTxs) || [];
        const rawDebts = localStorage.getItem(`digez_hisab_debts_${hid}`);
        if (rawDebts) debts = JSON.parse(rawDebts) || [];
      } catch (e) {}
    };

    const syncFromStore = (state) => {
      if (!state) return;
      backendSummary = state.summary;
      if (state.summary) {
        income = parseFloat(state.summary.income !== undefined ? state.summary.income : (state.summary.total_income || 0));
        expense = parseFloat(state.summary.expenses !== undefined ? state.summary.expenses : (state.summary.total_expense || 0));
      }
      transactions = (state.transactions || []).map((t) => ({
        id: t.id,
        title: t.notes || t.title || t.category,
        notes: t.notes || t.title,
        amount: parseFloat(t.amount || 0),
        type: t.type,
        category: t.category,
        payment_method: t.payment_method,
        destination_payment_method: t.destination_payment_method,
        transfer_type: t.transfer_type || (t.type === 'transfer' ? (t.recipient_name ? 'family' : 'wallet') : null),
        recipient_name: t.recipient_name,
        recipient_user_id: t.recipient_user_id,
        date: t.transaction_date || t.date || new Date().toISOString().slice(0, 10),
      }));
      debts = state.debts || [];
      savingsGoals = state.savings_goals || [];

      updateSummaries();
      renderTransactions();
      renderDebts();
      renderSavingsGoals();
    };

    // Initial 0ms render from current centralized store
    syncFromStore(householdStore.get());

    // Subscribe to store updates for real-time cross-screen synchronization
    const unsubscribe = householdStore.subscribe(syncFromStore);

    // Background sync
    householdSync.sync({ force: false });

    // Add transaction submit handler
    let isTxSubmitting = false;
    const handleTxSubmit = async (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (isTxSubmitting) return;

      const type = getInputValue('tx-type') || 'expense';
      const amount = parseFloat(getInputValue('tx-amount')) || 0;
      const isTransfer = type === 'transfer';

      let category = 'Other';
      let paymentMethod = 'Cash';
      let destMethod = null;
      let transferType = null;
      let recipientName = null;
      let notes = getInputValue('tx-notes')?.trim() || '';

      if (isTransfer) {
        if (currentTransferSubmode === 'family') {
          transferType = 'family';
          paymentMethod = getInputValue('tx-family-source-wallet') || 'Cash';
          recipientName = getInputValue('tx-family-recipient')?.trim();
          if (!recipientName) {
            pushToast({ message: 'Please enter or select a family member relation/name.', variant: 'warning' });
            return;
          }
          category = getInputValue('tx-family-category') || 'Allowance';
          destMethod = null;
          if (!notes) {
            notes = `To: ${recipientName} (${category})`;
          }
        } else {
          transferType = 'wallet';
          paymentMethod = getInputValue('tx-from-wallet') || 'Bank';
          destMethod = getInputValue('tx-to-wallet') || 'Cash';
          if (paymentMethod === destMethod) {
            pushToast({ message: 'Source and destination accounts must be different.', variant: 'warning' });
            return;
          }
          category = 'Transfer';
          if (!notes) {
            notes = `Transfer: ${paymentMethod} → ${destMethod}`;
          }
        }
      } else {
        category = getInputValue('tx-category') || (type === 'income' ? 'Salary' : 'Groceries');
        paymentMethod = getInputValue('tx-payment-method') || 'Cash';
        if (!notes) {
          notes = type === 'income' ? 'Salary' : category;
        }
      }

      const date = getInputValue('tx-date') || new Date().toISOString().slice(0, 10);

      if (amount <= 0) {
        pushToast({ message: 'Please enter a valid amount greater than 0', variant: 'warning' });
        return;
      }

      isTxSubmitting = true;

      const txDrawerEl = document.getElementById('tx-drawer');
      const editId = txDrawerEl ? txDrawerEl.getAttribute('data-edit-id') : null;

      const txPayload = {
        type,
        amount,
        category,
        notes,
        payment_method: paymentMethod,
        destination_payment_method: destMethod,
        transfer_type: transferType,
        recipient_name: recipientName,
        transaction_date: date,
      };

      // Map account IDs to payload
      const selectedAcc = cachedAccounts.find(a => String(a.id) === String(paymentMethod) || a.name === paymentMethod || a.key === paymentMethod);
      if (selectedAcc && selectedAcc.id) {
        txPayload.account_id = selectedAcc.id;
        txPayload.payment_method = selectedAcc.type === 'bank' ? 'Bank' : (selectedAcc.type === 'wallet' ? 'Wallet' : 'Cash');
      }
      const selectedDestAcc = cachedAccounts.find(a => String(a.id) === String(destMethod) || a.name === destMethod || a.key === destMethod);
      if (selectedDestAcc && selectedDestAcc.id) {
        txPayload.destination_account_id = selectedDestAcc.id;
        txPayload.destination_payment_method = selectedDestAcc.type === 'bank' ? 'Bank' : (selectedDestAcc.type === 'wallet' ? 'Wallet' : 'Cash');
      }

      if (editId) {
        // Edit flow
        try {
          await householdSync.mutate({
            entity: 'transaction',
            operation: 'update',
            optimisticUpdate: (prev) => {
              const oldTx = (prev.transactions || []).find((t) => String(t.id) === String(editId));
              const updatedTx = {
                ...(oldTx || {}),
                ...txPayload,
                title: notes,
              };
              const updatedTxs = (prev.transactions || []).map((t) => (String(t.id) === String(editId) ? updatedTx : t));
              const financialPatch = applyFinancialDelta(prev, oldTx, updatedTx);
              return {
                transactions: updatedTxs,
                ...financialPatch,
              };
            },
            apiCall: () => api.updateHisabTransaction(editId, txPayload, hid),
          });
          pushToast({
            message: isTransfer
              ? (transferType === 'family' ? 'Family transfer updated successfully!' : 'Account transfer updated successfully!')
              : 'Transaction updated successfully!',
            variant: 'success',
          });
        } catch (err) {
          console.error('Failed to update transaction on backend', err);
          pushToast({ message: 'Failed to update transaction', variant: 'danger' });
        }
      } else {
        // Create flow
        try {
          await householdSync.mutate({
            entity: 'transaction',
            operation: 'create',
            optimisticUpdate: (prev) => {
              const newTx = {
                id: 'local-' + Date.now(),
                title: notes,
                notes,
                amount,
                type,
                category,
                payment_method: paymentMethod,
                destination_payment_method: destMethod,
                transfer_type: transferType,
                recipient_name: recipientName,
                date,
                transaction_date: date,
              };
              const financialPatch = applyFinancialDelta(prev, null, newTx);
              return {
                transactions: [newTx, ...(prev.transactions || [])],
                ...financialPatch,
              };
            },
            apiCall: () => api.addHisabTransaction(txPayload, hid),
          });
          pushToast({
            message: isTransfer
              ? (transferType === 'family' ? 'Family transfer recorded!' : 'Account transfer recorded!')
              : 'Transaction recorded successfully!',
            variant: 'success',
          });
        } catch (err) {
          console.warn('Backend hisab tx sync fallback:', err);
          pushToast({ message: 'Failed to record transaction', variant: 'danger' });
        }
      }

      if (txDrawer) {
        if (typeof txDrawer.hide === 'function') txDrawer.hide();
        else txDrawer.open = false;
      }
      document.getElementById('tx-form')?.reset();
      const txDateInputReset = document.getElementById('tx-date');
      if (txDateInputReset) txDateInputReset.value = new Date().toISOString().slice(0, 10);
      
      // Clear edit state
      if (txDrawerEl) {
        txDrawerEl.removeAttribute('data-edit-id');
        txDrawerEl.label = 'Record Transaction';
      }
      updateTxFormFields('expense');

      setTimeout(() => {
        isTxSubmitting = false;
      }, 300);
    };

    document.getElementById('tx-form')?.addEventListener('submit', handleTxSubmit);
    document.getElementById('btn-tx-submit')?.addEventListener('click', (e) => {
      e.preventDefault();
      handleTxSubmit(e);
    });

    // Add debt submit handler
    let isDebtSubmitting = false;
    const handleDebtSubmit = async (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (isDebtSubmitting) return;

      const direction = getInputValue('debt-dir') || 'lent';
      const person = getInputValue('debt-person')?.trim();
      const phone = getInputValue('debt-phone')?.trim();
      const amount = parseFloat(getInputValue('debt-amount')) || 0;
      const due = getInputValue('debt-due') || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

      if (!person) {
        pushToast({ message: 'Please enter a person name', variant: 'warning' });
        return;
      }
      if (amount <= 0) {
        pushToast({ message: 'Please enter a valid amount', variant: 'warning' });
        return;
      }

      isDebtSubmitting = true;

      const newDebt = {
        id: 'local-' + Date.now(),
        direction,
        person,
        person_name: person,
        phone,
        person_phone: phone,
        amount,
        paid: 0,
        paid_amount: 0,
        due,
        due_date: due,
      };

      debts.unshift(newDebt);
      saveLocalHisab();
      renderDebts();

      if (debtDrawer) {
        if (typeof debtDrawer.hide === 'function') debtDrawer.hide();
        else debtDrawer.open = false;
      }
      document.getElementById('debt-form')?.reset();

      pushToast({ message: 'Debt record created successfully', variant: 'success' });

      try {
        const res = await api.addHisabDebt(
          {
            direction,
            person_name: person,
            person_phone: phone,
            amount,
            due_date: due,
          },
          hid
        );
        if (res?.data?.id) {
          newDebt.id = res.data.id;
          saveLocalHisab();
        }
      } catch (err) {
        console.warn('Backend hisab debt sync fallback:', err);
      } finally {
        setTimeout(() => {
          isDebtSubmitting = false;
        }, 300);
      }
    };

    document.getElementById('debt-form')?.addEventListener('submit', handleDebtSubmit);
    document.getElementById('btn-debt-submit')?.addEventListener('click', (e) => {
      e.preventDefault();
      handleDebtSubmit(e);
    });

    let isGoalSubmitting = false;
    const handleSavingsGoalSubmit = async (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (isGoalSubmitting) return;

      const name = getInputValue('savings-name')?.trim();
      const category = getInputValue('savings-category') || 'General';
      const targetAmount = parseFloat(getInputValue('savings-target-amount')) || 0;
      const initialAmount = parseFloat(getInputValue('savings-initial-amount')) || 0;
      const targetDate = getInputValue('savings-target-date') || null;
      const notes = getInputValue('savings-notes')?.trim() || null;

      if (!name) {
        pushToast({ message: 'Please enter a target name.', variant: 'warning' });
        return;
      }
      if (targetAmount <= 0) {
        pushToast({ message: 'Please enter a valid target amount.', variant: 'warning' });
        return;
      }

      isGoalSubmitting = true;
      try {
        await api.createSavingsGoal(
          {
            name,
            category,
            target_amount: targetAmount,
            current_amount: initialAmount,
            target_date: targetDate,
            notes,
          },
          hid
        );

        if (savingsGoalDrawer) {
          if (typeof savingsGoalDrawer.hide === 'function') savingsGoalDrawer.hide();
          else savingsGoalDrawer.open = false;
        }
        document.getElementById('savings-goal-form')?.reset();
        pushToast({ message: 'Savings target created!', variant: 'success' });
        await householdSync.sync({ force: true });
      } catch (err) {
        console.error('Failed to create savings goal:', err);
        pushToast({ message: 'Failed to create savings target.', variant: 'danger' });
      } finally {
        setTimeout(() => {
          isGoalSubmitting = false;
        }, 300);
      }
    };

    let isDepositSubmitting = false;
    const handleSavingsDepositSubmit = async (e) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (isDepositSubmitting) return;

      const amount = parseFloat(getInputValue('deposit-amount')) || 0;
      const paymentMethod = getInputValue('deposit-wallet') || 'Cash';
      const notes = getInputValue('deposit-notes')?.trim() || null;

      if (amount <= 0) {
        pushToast({ message: 'Please enter a deposit amount greater than 0.', variant: 'warning' });
        return;
      }
      if (!selectedGoalForDeposit) {
        pushToast({ message: 'No target selected.', variant: 'warning' });
        return;
      }

      isDepositSubmitting = true;
      try {
        await api.depositToSavingsGoal(
          selectedGoalForDeposit,
          {
            amount,
            payment_method: paymentMethod,
            notes,
          },
          hid
        );

        if (savingsDepositDrawer) {
          if (typeof savingsDepositDrawer.hide === 'function') savingsDepositDrawer.hide();
          else savingsDepositDrawer.open = false;
        }
        document.getElementById('savings-deposit-form')?.reset();
        pushToast({ message: `PKR ${amount.toLocaleString()} deposited to savings!`, variant: 'success' });
        await householdSync.sync({ force: true });
      } catch (err) {
        console.error('Failed to deposit to savings goal:', err);
        pushToast({ message: 'Failed to record deposit.', variant: 'danger' });
      } finally {
        setTimeout(() => {
          isDepositSubmitting = false;
        }, 300);
      }
    };

    document.getElementById('savings-goal-form')?.addEventListener('submit', handleSavingsGoalSubmit);
    document.getElementById('btn-savings-goal-submit')?.addEventListener('click', (e) => {
      e.preventDefault();
      handleSavingsGoalSubmit(e);
    });

    document.getElementById('savings-deposit-form')?.addEventListener('submit', handleSavingsDepositSubmit);
    document.getElementById('btn-savings-deposit-submit')?.addEventListener('click', (e) => {
      e.preventDefault();
      handleSavingsDepositSubmit(e);
    });

    // ---------------- Accounts Management Listeners ----------------
    const btnAddAccount = document.getElementById('btn-add-account');
    const accountSaveBtn = document.getElementById('account-save-btn');
    const accountDeleteBtn = document.getElementById('account-delete-btn');

    btnAddAccount?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openAddAccountDrawer();
    });

    accountDrawer?.addEventListener('click', (e) => {
      e.stopPropagation();
    });

    accountSaveBtn?.addEventListener('click', async (e) => {
      e.preventDefault();
      const editId = document.getElementById('account-edit-id')?.value;
      const name = document.getElementById('account-name')?.value?.trim();
      const type = document.getElementById('account-type')?.value || 'bank';
      const instName = document.getElementById('account-institution')?.value?.trim();
      const initBal = parseFloat(document.getElementById('account-initial-balance')?.value || 0);

      if (!name) {
        pushToast({ message: 'Please enter an account name', variant: 'warning' });
        return;
      }

      accountSaveBtn.loading = true;
      try {
        const payload = {
          name,
          type,
          institution_name: instName || null,
          initial_balance: isNaN(initBal) ? 0 : initBal,
        };

        if (editId) {
          await api.updateHisabAccount(editId, payload, hid);
          pushToast({ message: `${name} updated successfully!`, variant: 'success' });
        } else {
          await api.createHisabAccount(payload, hid);
          pushToast({ message: `${name} added successfully!`, variant: 'success' });
        }

        if (accountDrawer) {
          if (typeof accountDrawer.hide === 'function') accountDrawer.hide();
          else accountDrawer.open = false;
        }

        await householdSync.sync({ force: true });
        renderAccountsUI();
      } catch (err) {
        console.error('[Account Save Error]:', err);
        pushToast({ message: err.message || 'Failed to save account', variant: 'danger' });
      } finally {
        accountSaveBtn.loading = false;
      }
    });

    accountDeleteBtn?.addEventListener('click', async (e) => {
      e.preventDefault();
      const editId = document.getElementById('account-edit-id')?.value;
      const name = document.getElementById('account-name')?.value || 'this account';
      if (!editId) return;

      const confirmed = await confirmDialog({
        title: 'Delete Account',
        message: `Are you sure you want to remove ${name}? If it has existing transactions, it will be safely archived without losing your transaction history.`,
        confirmText: 'Delete',
        destructive: true,
      });

      if (!confirmed) return;

      accountDeleteBtn.loading = true;
      try {
        await api.deleteHisabAccount(editId, hid);
        pushToast({ message: `${name} removed`, variant: 'success' });

        if (accountDrawer) {
          if (typeof accountDrawer.hide === 'function') accountDrawer.hide();
          else accountDrawer.open = false;
        }

        await householdSync.sync({ force: true });
        renderAccountsUI();
      } catch (err) {
        console.error('[Account Delete Error]:', err);
        pushToast({ message: err.message || 'Failed to delete account', variant: 'danger' });
      } finally {
        accountDeleteBtn.loading = false;
      }
    });
  },
};

