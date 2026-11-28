/**
 * Global Timeframe & Period Filter Store
 * Manages the active reporting period for Hisab, Home KPIs, and Reports.
 * Defaults to 'all' (All-Time) per user requirement.
 */
import { readLocal, writeLocal } from '../services/storage.js';

const STORAGE_KEY = 'gharly_active_timeframe';

const DEFAULT_STATE = {
  timeframe: 'all', // 'all', 'month', 'week', 'today', 'custom'
  fromDate: null,
  toDate: null,
};

function loadInitialState() {
  const saved = readLocal(STORAGE_KEY, null);
  if (saved && typeof saved === 'object' && saved.timeframe) {
    return {
      timeframe: saved.timeframe || 'all',
      fromDate: saved.fromDate || null,
      toDate: saved.toDate || null,
    };
  }
  return { ...DEFAULT_STATE };
}

let currentState = loadInitialState();
const listeners = new Set();

export const filterStore = {
  get() {
    return { ...currentState };
  },

  getTimeframe() {
    return currentState.timeframe;
  },

  getTimeframeLabel() {
    switch (currentState.timeframe) {
      case 'all':
        return 'All Time';
      case 'month':
        return 'This Month';
      case 'week':
        return 'This Week';
      case 'today':
        return 'Today';
      case 'custom':
        if (currentState.fromDate && currentState.toDate) {
          return `${currentState.fromDate} - ${currentState.toDate}`;
        }
        return 'Custom Range';
      default:
        return 'All Time';
    }
  },

  setTimeframe(timeframe, fromDate = null, toDate = null) {
    currentState = {
      timeframe: timeframe || 'all',
      fromDate: timeframe === 'custom' ? fromDate : null,
      toDate: timeframe === 'custom' ? toDate : null,
    };
    writeLocal(STORAGE_KEY, currentState);

    // Notify internal subscribers
    listeners.forEach((fn) => {
      try {
        fn(currentState);
      } catch (e) {
        console.error('[FilterStore] listener error:', e);
      }
    });

    // Fire DOM CustomEvent for screens
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('timeframe:changed', { detail: { ...currentState } })
      );
    }
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
