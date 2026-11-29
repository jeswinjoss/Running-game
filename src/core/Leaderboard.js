import { APP_STORAGE_PREFIX } from './constants.js';

const KEY = `${APP_STORAGE_PREFIX}.scores.v1`;
const MAX_ENTRIES = 5;

/** Simple top-N local leaderboard. Runs client-side only; no server involved. */
export class Leaderboard {
  constructor() {
    this.entries = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  _save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.entries)); } catch { /* storage unavailable */ }
  }

  /**
   * Adds a run and returns { rank, isBest }. rank is the 1-based position of THIS run
   * in the list, or 0 if it did not make the cut. (The old version compared scores and
   * could report a new entry when it merely tied an existing one.)
   */
  submit({ score, distance, coins, characterName }) {
    const entry = { score, distance: Math.floor(distance), coins, characterName, date: Date.now() };
    const previousBest = this.best();
    // insert after any equal scores so older runs keep their place on ties
    let idx = this.entries.findIndex((e) => e.score < score);
    if (idx === -1) idx = this.entries.length;
    this.entries.splice(idx, 0, entry);
    this.entries = this.entries.slice(0, MAX_ENTRIES);
    this._save();
    return { rank: idx < MAX_ENTRIES ? idx + 1 : 0, isBest: score > previousBest };
  }

  best() {
    return this.entries[0]?.score ?? 0;
  }

  clear() {
    this.entries = [];
    this._save();
  }
}
