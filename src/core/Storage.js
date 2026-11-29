import { APP_STORAGE_PREFIX } from './constants.js';

const KEY = `${APP_STORAGE_PREFIX}.profile.v1`;
const LEGACY_CHARACTER_KEY = `${APP_STORAGE_PREFIX}.character`;

const DEFAULTS = {
  character: 'explorer',
  wallet: 0,            // lifetime treasure (coins + goal rewards)
  runs: 0,
  totalDistance: 0,
  totalCoins: 0,
  sound: true,
  haptics: true,
  quality: 'auto',      // auto | high | low
  showFps: false,
  lastSeenVersion: null,
  goalsDay: null,
  goalsDone: [],
};

/** Small persistent profile. Every access is guarded: storage can be disabled (private mode). */
export class Profile {
  constructor() {
    this.data = { ...DEFAULTS, ...this._load() };
    if (!this.data.character || this.data.character === DEFAULTS.character) {
      try {
        const legacy = localStorage.getItem(LEGACY_CHARACTER_KEY);
        if (legacy) this.data.character = legacy;
      } catch { /* ignore */ }
    }
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
  }

  get(key) { return this.data[key]; }

  set(key, value) {
    this.data[key] = value;
    this.save();
  }

  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch { /* storage unavailable */ }
  }

  addRun({ coins, distance }) {
    this.data.runs += 1;
    this.data.totalCoins += coins;
    this.data.totalDistance += Math.floor(distance);
    this.data.wallet += coins;
    this.save();
  }

  reset() {
    this.data = { ...DEFAULTS };
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(LEGACY_CHARACTER_KEY);
    } catch { /* ignore */ }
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
    this._rollover();
  }

  _rollover() {
    const day = todayKey();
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
    this._rollover();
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
