const DEFAULTS = {
  character: 'wanderer',
  wallet: 0,            // lifetime treasure (coins + goal rewards)
  runs: 0,
  totalDistance: 0,
  totalCoins: 0,
  sound: true,
  music: true,
  haptics: true,
  quality: 'auto',      // auto | high | low
  showFps: false,
  lastSeenVersion: null,
  goalsDay: null,
  goalsDone: [],
  dailyDay: 0,          // next slot in the 7-day reward cycle
  dailyLast: null,      // date of the last claim
  eventSeen: null,
};

/** Coerce whatever was read from localStorage into a valid profile (a corrupted or hand-edited save must never crash the game). */
function sanitize(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [k, def] of Object.entries(DEFAULTS)) {
    const v = src[k];
    if (Array.isArray(def)) out[k] = Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    else if (def === null) out[k] = typeof v === 'string' ? v : null;
    else if (typeof def === 'number') out[k] = Number.isFinite(v) && v >= 0 ? v : def;
    else if (typeof def === 'boolean') out[k] = typeof v === 'boolean' ? v : def;
    else out[k] = typeof v === 'string' ? v : def;
  }
  if (!['auto', 'high', 'low'].includes(out.quality)) out.quality = 'auto';
  return out;
}

/**
 * Persistent player profile. Reads come from memory; every change just marks the shared store dirty
 * (see store.js), which batches all writes into one.
 */
export class Profile {
  constructor(store) {
    this.store = store;
    this.data = sanitize(store.data.profile);
    store.data.profile = this.data;   // same object: edits are persisted automatically on the next flush
  }

  get(key) { return this.data[key]; }

  set(key, value) {
    if (this.data[key] === value) return;   // no change, no write
    this.data[key] = value;
    this.save();
  }

  save() { this.store.touch(); }

  addRun({ coins, distance }) {
    this.data.runs += 1;
    this.data.totalCoins += coins;
    this.data.totalDistance += Math.floor(distance);
    this.data.wallet += coins;
    this.save();
  }

  reset() {
    this.store.reset();
    this.data = sanitize({});
    this.store.data.profile = this.data;
  }
}

/* ------------------------------------------------------------------ */
/* Daily goals                                                        */
/* ------------------------------------------------------------------ */

const GOAL_POOL = [
  { id: 'coins40',  stat: 'coins',       target: 40,   reward: 40, label: 'Collect 40 coins in one run' },
  { id: 'coins80',  stat: 'coins',       target: 80,   reward: 80, label: 'Collect 80 coins in one run' },
  { id: 'dist1000', stat: 'distance',    target: 1000, reward: 50, label: 'Run 1,000 m in one run' },
  { id: 'dist2000', stat: 'distance',    target: 2000, reward: 90, label: 'Run 2,000 m in one run' },
  { id: 'near6',    stat: 'near',        target: 6,    reward: 45, label: 'Make 6 close calls in one run' },
  { id: 'combo3',   stat: 'maxCombo',    target: 3,    reward: 40, label: 'Reach a x3 combo' },
  { id: 'combo5',   stat: 'maxCombo',    target: 5,    reward: 80, label: 'Reach a x5 combo' },
  { id: 'power2',   stat: 'powerups',    target: 2,    reward: 40, label: 'Grab 2 power-ups in one run' },
  { id: 'score3000',stat: 'score',       target: 3000, reward: 70, label: 'Score 3,000 points in one run' },
  { id: 'portal',   stat: 'world',       target: 1,    reward: 150, label: 'Reach the Aurora Realm (10,000 points)' },
  { id: 'kingdom',  stat: 'world',       target: 2,    reward: 250, label: 'Reach the Ancient Kingdom (20,000 points)' },
  { id: 'shield1',  stat: 'shieldSaves', target: 1,    reward: 60, label: 'Survive a crash with a Shield' },
];

function todayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Deterministic pick of three distinct goals for a given day, so everyone on this device sees a stable set. */
function pickGoals(day) {
  let seed = 0;
  for (let i = 0; i < day.length; i++) seed = (seed * 31 + day.charCodeAt(i)) >>> 0;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pool = [...GOAL_POOL];
  const picked = [];
  while (picked.length < 3 && pool.length) {
    const i = Math.floor(rand() * pool.length);
    const g = pool.splice(i, 1)[0];
    // avoid two goals tracking the same stat (e.g. two coin goals)
    if (!picked.some((p) => p.stat === g.stat)) picked.push(g);
  }
  return picked;
}

export class Goals {
  constructor(profile) {
    this.profile = profile;
    this.day = null;
    this.list = [];
    this.refresh();
  }

  /** Cheap: only rebuilds the goal list when the calendar day actually changed. */
  refresh() {
    const day = todayKey();
    if (day === this.day) return;
    this.day = day;
    this.list = pickGoals(day);
    if (this.profile.get('goalsDay') !== day) {
      this.profile.data.goalsDay = day;
      this.profile.data.goalsDone = [];
      this.profile.save();
    }
  }

  isDone(id) { return this.profile.get('goalsDone').includes(id); }

  /** Evaluate a finished run. Returns the goals completed by it (and credits their rewards). */
  evaluate(stats) {
    this.refresh();
    const completed = [];
    for (const g of this.list) {
      if (this.isDone(g.id)) continue;
      if ((stats[g.stat] ?? 0) >= g.target) {
        completed.push(g);
        this.profile.data.goalsDone.push(g.id);
        this.profile.data.wallet += g.reward;
      }
    }
    if (completed.length) this.profile.save();
    return completed;
  }

  /** Live progress ratio 0..1 for display, based on the best value seen so far in the current run. */
  progress(goal, stats) {
    if (this.isDone(goal.id)) return 1;
    return Math.min(1, (stats?.[goal.stat] ?? 0) / goal.target);
  }
}
