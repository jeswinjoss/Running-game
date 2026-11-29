const KEY = 'temple-runner.scores.v1';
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

  /** Adds a run, keeps the list sorted and trimmed, returns whether it made the list. */
  submit({ score, distance, coins, characterName }) {
    this.entries.push({ score, distance: Math.floor(distance), coins, characterName, date: Date.now() });
    this.entries.sort((a, b) => b.score - a.score);
    const made = this.entries.length <= MAX_ENTRIES || this.entries.slice(0, MAX_ENTRIES).some((e) => e.score === score);
    this.entries = this.entries.slice(0, MAX_ENTRIES);
    this._save();
    return made;
  }

  best() {
    return this.entries[0]?.score ?? 0;
  }
}
