import { BRAND } from '../config/brand.js';
import { icon } from './icon.js';
import { authStore } from '../state/store.js';
import { householdStore } from '../state/household-store.js';
import { filterStore } from '../state/filter-store.js';
import { householdSync } from '../services/household-sync.js';
import { openDevConsole } from './dev-console.js';

export function appDrawerHTML() {
  return `
    <wa-drawer id="app-nav-drawer" placement="start" style="--size: 310px;" label="GharlyApp" light-dismiss>
      <div class="app-drawer-content" id="app-drawer-content-inner" style="padding: 0.5rem 0 1.5rem 0;">
        <!-- Dynamically rendered on open/mount -->
      </div>
    </wa-drawer>
  `;
}

export function updateAppDrawerContent() {
  const container = document.getElementById('app-drawer-content-inner');
  if (!container) return;

  const authState = authStore.get();
  const storeState = householdStore.get();
  const household = storeState.household || authState.household || {};
  const user = authState.user || {};

  const householdName = household.name || 'My Household';
  const householdId = household.id || 'GH-DEFAULT';
  const currentPlan = (household.plan || 'free').toLowerCase();
  const userName = user.name || 'Household Member';
  const isOwner = household.is_owner !== undefined ? household.is_owner : true;
  const isDevUser = (user.email || '').toLowerCase() === 'amr.shah@gmail.com';
  const activeFilter = filterStore.get();

  let planBadge = 'Free Household';
  let planBadgeClass = 'badge-gray';
  if (currentPlan === 'plus') {
    planBadge = 'Plus Family';
    planBadgeClass = 'badge-emerald';
  } else if (currentPlan === 'vip') {
    planBadge = 'VIP Household';
    planBadgeClass = 'badge-purple';
  }

  container.innerHTML = `
    <!-- Household Profile Card -->
    <div class="drawer-household-card" style="padding: 1rem; border-radius: 12px; background: var(--wa-color-surface-muted, #f8fafc); border: 1px solid var(--wa-color-surface-border, #e2e8f0); margin-bottom: 1.25rem;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
        <span class="wa-tag ${planBadgeClass}" style="font-weight: 700; font-size: 0.72rem;">${planBadge}</span>
        <code style="font-size: 0.72rem; font-weight: 700; background: var(--wa-color-surface-default, #fff); padding: 2px 6px; border-radius: 4px; border: 1px solid var(--wa-color-surface-border, #e2e8f0);">${householdId}</code>
      </div>
      <div style="font-weight: 800; font-size: 1.05rem; color: var(--wa-color-text-normal);">${householdName}</div>
      <div class="text-quiet" style="font-size: 0.8rem; margin-top: 2px; display: flex; justify-content: space-between; align-items: center;">
        <span>${userName}</span>
        <span style="font-size: 0.72rem; font-weight: 600; text-transform: uppercase;">${isOwner ? 'Owner' : 'Member'}</span>
      </div>
      ${
        currentPlan === 'free'
          ? `
        <div style="margin-top: 0.75rem;">
          <a href="#/upgrade" class="drawer-link-action" style="display: block; text-align: center; background: var(--wa-color-brand-fill, #ea580c); color: #fff; text-decoration: none; padding: 7px 12px; border-radius: 8px; font-size: 0.78rem; font-weight: 700;">
            Upgrade to Plus Family &rarr;
          </a>
        </div>
      `
          : ''
      }
    </div>

    <!-- Active Reporting Period Filter Widget -->
    <div class="drawer-timeframe-box" style="padding: 0.85rem; border-radius: 12px; background: var(--wa-color-surface-default, #fff); border: 1px solid var(--wa-color-surface-border, #e2e8f0); margin-bottom: 1.25rem;">
      <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.4rem;">
        <span style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: var(--wa-color-text-quiet);">
          Reporting Period
        </span>
        <span class="wa-tag badge-emerald" style="font-size: 0.68rem; font-weight: 700;">${filterStore.getTimeframeLabel()}</span>
      </div>
      <wa-select id="drawer-timeframe-select" size="s" value="${activeFilter.timeframe}" style="width: 100%;">
        <wa-option value="all">All Time (Default)</wa-option>
        <wa-option value="month">This Month</wa-option>
        <wa-option value="week">This Week</wa-option>
        <wa-option value="today">Today</wa-option>
        <wa-option value="custom">Custom Range</wa-option>
      </wa-select>

      <div id="drawer-custom-date-row" style="display: ${activeFilter.timeframe === 'custom' ? 'flex' : 'none'}; gap: 0.5rem; margin-top: 0.5rem;">
        <wa-input type="date" id="drawer-from-date" size="s" value="${activeFilter.fromDate || ''}" label="From" style="flex:1;"></wa-input>
        <wa-input type="date" id="drawer-to-date" size="s" value="${activeFilter.toDate || ''}" label="To" style="flex:1;"></wa-input>
      </div>
      ${
        activeFilter.timeframe === 'custom'
          ? `
        <wa-button size="s" variant="brand" id="drawer-apply-custom-btn" style="width: 100%; margin-top: 0.5rem;">
          Apply Custom Dates
        </wa-button>
      `
          : ''
      }
    </div>

    <!-- Nav Links Sections -->
    <div class="drawer-nav-sections" style="display: flex; flex-direction: column; gap: 1.25rem;">
      <!-- Section 1: Main Modules -->
      <div>
        <div style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: var(--wa-color-text-quiet); margin-bottom: 0.4rem; padding-left: 0.5rem;">
          Main Modules
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.2rem;">
          <a href="#/home" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('house')}</span>
            <span>Home Dashboard</span>
          </a>
          <a href="#/grocery" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('cart-shopping')}</span>
            <span>${BRAND.modules?.grocery || 'Gharly Sauda'}</span>
          </a>
          <a href="#/hisab" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('wallet')}</span>
            <span>${BRAND.modules?.hisab || 'Gharly Hisab'}</span>
          </a>
          <a href="#/reminders" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('bell')}</span>
            <span>${BRAND.modules?.reminders || 'Gharly Reminders'}</span>
          </a>
        </div>
      </div>

      <!-- Section 2: Analytics & Goals -->
      <div>
        <div style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: var(--wa-color-text-quiet); margin-bottom: 0.4rem; padding-left: 0.5rem;">
          Analytics &amp; Goals
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.2rem;">
          <a href="#/reports" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('chart-pie')}</span>
            <span>Monthly Reports &amp; Spend</span>
          </a>
          <a href="#/hisab?tab=savings" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('bullseye')}</span>
            <span>Savings Goals</span>
          </a>
          <a href="#/activity" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('bolt')}</span>
            <span>Family Activity Log</span>
          </a>
        </div>
      </div>

      <!-- Section 3: Administration & Preferences -->
      <div>
        <div style="font-size: 0.72rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: var(--wa-color-text-quiet); margin-bottom: 0.4rem; padding-left: 0.5rem;">
          Administration
        </div>
        <div style="display: flex; flex-direction: column; gap: 0.2rem;">
          <a href="#/household" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('users')}</span>
            <span>Family Members &amp; Roles</span>
          </a>
          <a href="#/upgrade" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('ticket')}</span>
            <span>Plans, Billing &amp; Vouchers</span>
          </a>
          <a href="#/settings" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('gear')}</span>
            <span>Settings &amp; Theme</span>
          </a>
          <a href="https://wa.me/923001234567" target="_blank" rel="noopener" class="drawer-nav-link">
            <span class="drawer-nav-icon">${icon('comment-dots')}</span>
            <span>WhatsApp Help &amp; Support</span>
          </a>
          ${
            isDevUser
              ? `
          <a href="#/dev-console" class="drawer-nav-link" id="dev-console-drawer-link" style="color: #ea580c; font-weight: 700; background: rgba(234, 88, 12, 0.08); border-radius: 8px;">
            <span class="drawer-nav-icon" style="color: #ea580c;">${icon('code')}</span>
            <span>Developer Console</span>
            <span class="wa-tag" style="background:#ea580c; color:#fff; font-size:0.62rem; margin-left:auto;">DEV</span>
          </a>
          `
              : ''
          }
        </div>
      </div>
    </div>
  `;

  // Timeframe select listener
  const timeframeSelect = container.querySelector('#drawer-timeframe-select');
  const customDateRow = container.querySelector('#drawer-custom-date-row');
  const applyCustomBtn = container.querySelector('#drawer-apply-custom-btn');
  const fromDateInput = container.querySelector('#drawer-from-date');
  const toDateInput = container.querySelector('#drawer-to-date');

  timeframeSelect?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'custom') {
      if (customDateRow) customDateRow.style.display = 'flex';
      updateAppDrawerContent();
    } else {
      filterStore.setTimeframe(val);
      householdSync.sync({ force: true });
      updateAppDrawerContent();
    }
  });

  applyCustomBtn?.addEventListener('click', () => {
    const fromVal = fromDateInput?.value;
    const toVal = toDateInput?.value;
    if (fromVal && toVal) {
      filterStore.setTimeframe('custom', fromVal, toVal);
      householdSync.sync({ force: true });
      updateAppDrawerContent();
    }
  });

  const devConsoleLink = container.querySelector('#dev-console-drawer-link');
  devConsoleLink?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeAppDrawer();
    setTimeout(() => {
      openDevConsole();
    }, 150);
  });

  // Attach click listener to close drawer when navigating
  container.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      closeAppDrawer();
    });
  });
}

export function openAppDrawer() {
  const drawer = document.getElementById('app-nav-drawer');
  if (drawer) {
    updateAppDrawerContent();
    drawer.open = true;
  }
}

export function closeAppDrawer() {
  const drawer = document.getElementById('app-nav-drawer');
  if (drawer) {
    drawer.open = false;
  }
}

export function toggleAppDrawer() {
  const drawer = document.getElementById('app-nav-drawer');
  if (drawer) {
    if (drawer.open) {
      closeAppDrawer();
    } else {
      openAppDrawer();
    }
  }
}

export function mountAppDrawer(root = document) {
  updateAppDrawerContent();

  const drawer = document.getElementById('app-nav-drawer');
  if (drawer) {
    // Prevent click events inside drawer from accidentally bubbling to outside dismissers
    drawer.addEventListener('click', (e) => {
      e.stopPropagation();
    });
  }

  // Re-update drawer when household snapshot syncs
  document.addEventListener('household:synced', () => {
    updateAppDrawerContent();
  });
}
