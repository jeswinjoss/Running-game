import { APP_STORAGE_PREFIX } from './constants.js';

/**
 * ONE localStorage key for everything (profile + leaderboard).
 *  - read once at startup, then everything lives in memory
 *  - writes are coalesced: any number of changes within a short window = a single JSON.stringify + setItem
 *  - flushed immediately when the tab is hidden / closed, so nothing is lost
 *  - old v1 keys (profile, scores, character) are migrated automatically, then removed
 */
const KEY = `${APP_STORAGE_PREFIX}.save.v2`;
const LEGACY = [`${APP_STORAGE_PREFIX}.profile.v1`, `${APP_STORAGE_PREFIX}.scores.v1`, `${APP_STORAGE_PREFIX}.character`];
const FLUSH_DELAY = 500; // ms

function readJSON(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

class Store {
  constructor() {
    this._timer = 0;
    this._dirty = false;
    this._migrated = false;
    this.data = this._load();
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.flush());
      document.addEventListener('visibilitychange', () => { if (document.hidden) this.flush(); });
    }
  }

  _load() {
    const cur = readJSON(KEY);
    if (cur && typeof cur === 'object') {
      return { profile: cur.profile && typeof cur.profile === 'object' ? cur.profile : {}, scores: Array.isArray(cur.scores) ? cur.scores : [] };
    }
    // first run of the new storage format: pull in anything the old version saved
    const profile = readJSON(LEGACY[0]);
    const scores = readJSON(LEGACY[1]);
    const data = { profile: profile && typeof profile === 'object' ? profile : {}, scores: Array.isArray(scores) ? scores : [] };
    try {
      const character = localStorage.getItem(LEGACY[2]);
      if (character && !data.profile.character) data.profile.character = character;
    } catch { /* ignore */ }
    this._migrated = true;
    this._dirty = true;
    this._timer = setTimeout(() => this.flush(), FLUSH_DELAY);
    return data;
  }

  /** Mark data as changed; the actual write is deferred and batched. */
  touch() {
    this._dirty = true;
    if (!this._timer) this._timer = setTimeout(() => this.flush(), FLUSH_DELAY);
  }

  flush() {
    clearTimeout(this._timer);
    this._timer = 0;
    if (!this._dirty) return;
    this._dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
      if (this._migrated) { LEGACY.forEach((k) => localStorage.removeItem(k)); this._migrated = false; }
    } catch { /* storage unavailable or full: keep playing */ }
  }

  reset() {
    clearTimeout(this._timer);
    this._timer = 0;
    this._dirty = false;
    this.data = { profile: {}, scores: [] };
    try { [KEY, ...LEGACY].forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
  }
}

export const store = new Store();
