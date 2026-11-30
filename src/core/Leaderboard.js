const MAX_ENTRIES = 5;

/** Simple top-N local leaderboard. Runs client-side only; persistence is handled by the shared store. */
export class Leaderboard {
  constructor(store) {
    this.store = store;
    // lives in the shared, batched store; anything malformed in an old / edited save is dropped
    this.entries = store.data.scores
      .filter((e) => e && Number.isFinite(e.score))
      .map((e) => ({
        score: e.score, distance: Math.floor(Number(e.distance) || 0), coins: Number(e.coins) || 0,
        characterName: String(e.characterName || 'Explorer'), date: Number(e.date) || Date.now(),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_ENTRIES);
    store.data.scores = this.entries;
  }

  _save() {
    this.store.data.scores = this.entries;
    this.store.touch();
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
