/**
 * Developer Diagnostics & Live Trace Console
 * Exclusively active for amr.shah@gmail.com
 * Provides real-time API logs, SSOT store inspection, SW & cache controls, and device environment details.
 */
import { authStore, pushToast } from '../state/store.js';
import { householdStore } from '../state/household-store.js';
import { filterStore } from '../state/filter-store.js';
import { householdSync } from '../services/household-sync.js';
import { icon } from './icon.js';

const DEV_EMAIL = 'amr.shah@gmail.com';

export function isDevAuthorized() {
  const user = authStore.get().user;
  return (user?.email || '').toLowerCase().trim() === DEV_EMAIL;
}

export function devConsoleHTML() {
  return `
    <!-- Floating DEV Pill Badge (strictly gated) -->
    <div id="dev-floating-pill" style="display:none; position:fixed; bottom:74px; right:12px; z-index:9999; cursor:pointer;">
      <div style="background:#ea580c; color:#fff; font-size:0.72rem; font-weight:800; padding:6px 10px; border-radius:999px; box-shadow:0 3px 8px rgba(234,88,12,0.4); display:flex; align-items:center; gap:5px; border:1px solid rgba(255,255,255,0.3);">
        <span style="width:7px; height:7px; border-radius:50%; background:#4ade80; display:inline-block; animation: pulse 1.5s infinite;"></span>
        DEV MODE
      </div>
    </div>

    <!-- Dev Console Bottom Drawer -->
    <wa-drawer id="dev-console-drawer" label="GharlyApp Developer Diagnostics" placement="bottom" style="--size: 85vh;">
      <div class="dev-console-body" style="display:flex; flex-direction:column; height:100%; font-family:var(--wa-font-mono, monospace);">
        
        <!-- Dev Tabs Header -->
        <div style="display:flex; gap:0.4rem; padding-bottom:0.75rem; border-bottom:1px solid var(--wa-color-surface-border, #e2e8f0); overflow-x:auto;">
          <button type="button" class="filter-chip is-active" data-dev-tab="trace" style="font-size:0.75rem; padding:4px 10px;">
            API Trace (<span id="dev-trace-count">0</span>)
          </button>
          <button type="button" class="filter-chip" data-dev-tab="store" style="font-size:0.75rem; padding:4px 10px;">
            SSOT Store
          </button>
          <button type="button" class="filter-chip" data-dev-tab="cache" style="font-size:0.75rem; padding:4px 10px;">
            Cache &amp; SW
          </button>
          <button type="button" class="filter-chip" data-dev-tab="env" style="font-size:0.75rem; padding:4px 10px;">
            Environment
          </button>
        </div>

        <!-- TAB 1: API Trace -->
        <div id="dev-tab-trace" class="dev-tab-panel" style="flex:1; overflow-y:auto; padding-top:0.75rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
            <span style="font-size:0.75rem; font-weight:700; color:var(--wa-color-text-quiet);">Last 50 API Calls</span>
            <wa-button size="s" appearance="text" id="dev-btn-clear-trace" style="font-size:0.72rem; color:#ef4444;">
              Clear Trace
            </wa-button>
          </div>
          <div id="dev-api-trace-list" class="stack" style="gap:0.4rem;">
            <div class="text-quiet" style="font-size:0.8rem; text-align:center; padding:1.5rem 0;">No API calls logged yet.</div>
          </div>
        </div>

        <!-- TAB 2: SSOT Store Inspector -->
        <div id="dev-tab-store" class="dev-tab-panel" style="display:none; flex:1; overflow-y:auto; padding-top:0.75rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.5rem;">
            <span style="font-size:0.75rem; font-weight:700; color:var(--wa-color-text-quiet);">Current SSOT Snapshot State</span>
            <wa-button size="s" appearance="outlined" id="dev-btn-copy-store" style="font-size:0.72rem;">
              Copy JSON
            </wa-button>
          </div>
          <pre id="dev-store-json" style="background:var(--wa-color-surface-muted, #1e293b); color:#f8fafc; padding:0.75rem; border-radius:8px; font-size:0.75rem; max-height:450px; overflow:auto;"></pre>
        </div>

        <!-- TAB 3: Cache & Service Worker Controls -->
        <div id="dev-tab-cache" class="dev-tab-panel" style="display:none; flex:1; overflow-y:auto; padding-top:0.75rem;">
          <div class="stack" style="gap:0.75rem;">
            <div class="card" style="padding:0.85rem; border-radius:10px;">
              <div style="font-weight:700; font-size:0.85rem; margin-bottom:0.25rem;">Household Snapshot Re-sync</div>
              <p class="text-quiet" style="font-size:0.75rem; margin:0 0 0.5rem 0;">Forces authoritative sync from backend disregarding cached revisions.</p>
              <wa-button variant="brand" size="s" id="dev-btn-resync">
                Force Re-sync Now
              </wa-button>
            </div>

            <div class="card" style="padding:0.85rem; border-radius:10px;">
              <div style="font-weight:700; font-size:0.85rem; margin-bottom:0.25rem;">Service Worker Cache Invalidation</div>
              <p class="text-quiet" style="font-size:0.75rem; margin:0 0 0.5rem 0;">Unregisters all active Service Workers, clears cache buckets, and refreshes client.</p>
              <wa-button variant="danger" size="s" id="dev-btn-purge-sw">
                Unregister SW &amp; Purge Cache
              </wa-button>
            </div>

            <div class="card" style="padding:0.85rem; border-radius:10px;">
              <div style="font-weight:700; font-size:0.85rem; margin-bottom:0.25rem;">Hard Reset Local Storage</div>
              <p class="text-quiet" style="font-size:0.75rem; margin:0 0 0.5rem 0;">Wipes localStorage keys and redirects to login.</p>
              <wa-button appearance="outlined" variant="danger" size="s" id="dev-btn-wipe-storage">
                Clear LocalStorage
              </wa-button>
            </div>
          </div>
        </div>

        <!-- TAB 4: Environment & Runtime -->
        <div id="dev-tab-env" class="dev-tab-panel" style="display:none; flex:1; overflow-y:auto; padding-top:0.75rem;">
          <div class="card" style="padding:0.85rem; border-radius:10px;">
            <div id="dev-env-info-target" class="stack" style="gap:0.4rem; font-size:0.78rem;"></div>
          </div>
        </div>

      </div>
    </wa-drawer>
  `;
}

export function openDevConsole() {
  const drawer = document.getElementById('dev-console-drawer');
  if (drawer) {
    refreshDevTrace();
    refreshDevStore();
    refreshDevEnv();
    setTimeout(() => {
      drawer.open = true;
    }, 20);
  }
}

export function closeDevConsole() {
  const drawer = document.getElementById('dev-console-drawer');
  if (drawer) {
    if (typeof drawer.hide === 'function') drawer.hide();
    else drawer.open = false;
  }
}

function refreshDevTrace() {
  const traceList = document.getElementById('dev-api-trace-list');
  const countEl = document.getElementById('dev-trace-count');
  const logs = (typeof window !== 'undefined' && window.__DEV_API_LOGS__) || [];

  if (countEl) countEl.textContent = logs.length;
  if (!traceList) return;

  if (logs.length === 0) {
    traceList.innerHTML = `<div class="text-quiet" style="font-size:0.8rem; text-align:center; padding:1.5rem 0;">No API calls logged yet.</div>`;
    return;
  }

  traceList.innerHTML = logs.map((l, idx) => {
    const isError = l.status >= 400 || l.status === 'FAILED';
    const statusColor = isError ? '#ef4444' : '#16a34a';
    const methodColor = l.method === 'POST' ? '#ea580c' : (l.method === 'PUT' ? '#0284c7' : (l.method === 'DELETE' ? '#dc2626' : '#10b981'));

    return `
      <details class="card" style="padding:0.5rem 0.65rem; border-radius:8px; font-size:0.75rem; background:var(--wa-color-surface-default, #fff); border:1px solid var(--wa-color-surface-border, #e2e8f0);">
        <summary style="cursor:pointer; display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
          <div style="display:flex; align-items:center; gap:0.4rem; overflow:hidden;">
            <span style="background:${methodColor}; color:#fff; font-size:0.65rem; font-weight:800; padding:2px 5px; border-radius:4px;">${l.method}</span>
            <span style="font-weight:700; color:var(--wa-color-text-normal); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:180px;">${l.endpoint}</span>
          </div>
          <div style="display:flex; align-items:center; gap:0.4rem; flex-shrink:0;">
            <span style="color:${statusColor}; font-weight:800;">${l.status}</span>
            <span class="text-quiet" style="font-size:0.68rem;">${l.duration}ms</span>
          </div>
        </summary>
        <div style="margin-top:0.5rem; padding-top:0.4rem; border-top:1px dashed var(--wa-color-surface-border, #e2e8f0); font-size:0.72rem;">
          <div class="text-quiet">Time: ${l.timestamp} | URL: ${l.fullUrl}</div>
          ${l.requestPayload ? `<div style="margin-top:0.3rem;"><strong>Payload:</strong><pre style="margin:2px 0; background:rgba(0,0,0,0.03); padding:4px; border-radius:4px; max-height:100px; overflow:auto;">${JSON.stringify(l.requestPayload, null, 2)}</pre></div>` : ''}
          ${l.response ? `<div style="margin-top:0.3rem;"><strong>Response:</strong><pre style="margin:2px 0; background:rgba(0,0,0,0.03); padding:4px; border-radius:4px; max-height:120px; overflow:auto;">${JSON.stringify(l.response, null, 2)}</pre></div>` : ''}
          ${l.error ? `<div style="color:#ef4444; margin-top:0.3rem;"><strong>Error:</strong> ${l.error}</div>` : ''}
        </div>
      </details>
    `;
  }).join('');
}

function refreshDevStore() {
  const storePre = document.getElementById('dev-store-json');
  if (!storePre) return;
  const snapshot = {
    auth: authStore.get(),
    householdStore: householdStore.get(),
    filterStore: filterStore.get(),
  };
  storePre.textContent = JSON.stringify(snapshot, null, 2);
}

function refreshDevEnv() {
  const target = document.getElementById('dev-env-info-target');
  if (!target) return;

  const isPwa = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  target.innerHTML = `
    <div><strong>Display Mode:</strong> ${isPwa ? 'Standalone PWA (Installed)' : 'Browser Web Window'}</div>
    <div><strong>Viewport Size:</strong> ${window.innerWidth} x ${window.innerHeight} (DPR: ${window.devicePixelRatio || 1})</div>
    <div><strong>Online Status:</strong> ${navigator.onLine ? 'Online' : 'Offline'}</div>
    <div><strong>Service Worker:</strong> ${navigator.serviceWorker && navigator.serviceWorker.controller ? 'Active (Controlled)' : 'None / Inactive'}</div>
    <div><strong>Active User:</strong> ${authStore.get().user?.name || 'Guest'} (${authStore.get().user?.email || 'N/A'})</div>
    <div><strong>Active Timeframe:</strong> ${filterStore.getTimeframeLabel()}</div>
    <div style="word-break:break-all;"><strong>User Agent:</strong> ${navigator.userAgent}</div>
  `;
}

export function mountDevConsole() {
  const checkAuthAndTogglePill = () => {
    const pill = document.getElementById('dev-floating-pill');
    if (pill) {
      pill.style.display = isDevAuthorized() ? 'block' : 'none';
    }
  };

  // Initial check
  checkAuthAndTogglePill();

  // Subscribe to auth changes
  authStore.subscribe(() => {
    checkAuthAndTogglePill();
  });

  // Attach floating pill listener
  document.getElementById('dev-floating-pill')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openDevConsole();
  });

  const devDrawer = document.getElementById('dev-console-drawer');
  devDrawer?.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  // Tab switching
  const tabs = document.querySelectorAll('[data-dev-tab]');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      const targetTab = tab.getAttribute('data-dev-tab');

      document.querySelectorAll('.dev-tab-panel').forEach((p) => (p.style.display = 'none'));
      const activePanel = document.getElementById(`dev-tab-${targetTab}`);
      if (activePanel) activePanel.style.display = 'block';

      if (targetTab === 'trace') refreshDevTrace();
      if (targetTab === 'store') refreshDevStore();
      if (targetTab === 'env') refreshDevEnv();
    });
  });

  // Action: Clear trace
  document.getElementById('dev-btn-clear-trace')?.addEventListener('click', () => {
    if (typeof window !== 'undefined') window.__DEV_API_LOGS__ = [];
    refreshDevTrace();
  });

  // Action: Copy store JSON
  document.getElementById('dev-btn-copy-store')?.addEventListener('click', () => {
    const json = document.getElementById('dev-store-json')?.textContent;
    if (json && navigator.clipboard) {
      navigator.clipboard.writeText(json);
      pushToast({ message: 'Store JSON copied to clipboard!', variant: 'success' });
    }
  });

  // Action: Force re-sync
  document.getElementById('dev-btn-resync')?.addEventListener('click', async () => {
    const btn = document.getElementById('dev-btn-resync');
    if (btn) btn.loading = true;
    try {
      await householdSync.sync({ force: true });
      refreshDevStore();
      pushToast({ message: 'Authoritative snapshot re-synced!', variant: 'success' });
    } catch (e) {
      pushToast({ message: `Sync failed: ${e.message}`, variant: 'danger' });
    } finally {
      if (btn) btn.loading = false;
    }
  });

  // Action: Purge SW
  document.getElementById('dev-btn-purge-sw')?.addEventListener('click', async () => {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (let r of registrations) {
        await r.unregister();
      }
    }
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      for (let c of cacheNames) {
        await caches.delete(c);
      }
    }
    pushToast({ message: 'Caches purged. Reloading app...', variant: 'warning' });
    setTimeout(() => {
      window.location.reload();
    }, 500);
  });

  // Action: Wipe storage
  document.getElementById('dev-btn-wipe-storage')?.addEventListener('click', () => {
    localStorage.clear();
    sessionStorage.clear();
    window.location.hash = '#/login';
    window.location.reload();
  });

  // Listen for live API logging events
  window.addEventListener('dev-api-logged', () => {
    const tracePanel = document.getElementById('dev-tab-trace');
    if (tracePanel && tracePanel.style.display !== 'none') {
      refreshDevTrace();
    }
    const countEl = document.getElementById('dev-trace-count');
    if (countEl && window.__DEV_API_LOGS__) {
      countEl.textContent = window.__DEV_API_LOGS__.length;
    }
  });

  // Listen for hash navigation to #/dev-console
  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#/dev-console') {
      if (isDevAuthorized()) {
        openDevConsole();
      } else {
        pushToast({ message: 'Unauthorized: Dev console is restricted to developer accounts.', variant: 'danger' });
      }
    }
  });
}
