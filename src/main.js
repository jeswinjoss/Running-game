import { Game } from './core/Game.js';
import { CharacterPreview } from './core/CharacterPreview.js';
import { Leaderboard } from './core/Leaderboard.js';
import { CHARACTERS, DEFAULT_CHARACTER_ID, getCharacter } from './core/characters.js';

const canvas = document.getElementById('game');
const lobby = document.getElementById('lobby');
const hud = document.getElementById('hud');
const screens = { pause: document.getElementById('pause'), gameover: document.getElementById('gameover') };

const scoreEl = document.getElementById('score');
const coinsEl = document.getElementById('coins');
const distanceEl = document.getElementById('distance');
const finalScoreEl = document.getElementById('finalScore');
const finalDistanceEl = document.getElementById('finalDistance');
const finalCoinsEl = document.getElementById('finalCoins');
const bestHintEl = document.getElementById('bestHint');

const game = new Game(canvas);
const leaderboard = new Leaderboard();
const preview = new CharacterPreview(document.getElementById('charPreview'));

let selectedId = localStorage.getItem('temple-runner.character') || DEFAULT_CHARACTER_ID;

/* ---------------- lobby tabs ---------------- */
const tabs = [...document.querySelectorAll('.tab')];
const panels = [...document.querySelectorAll('.panel')];

function showTab(name) {
  tabs.forEach((t) => t.classList.toggle('active', t.dataset.panel === name));
  panels.forEach((p) => p.classList.toggle('active', p.id === `panel-${name}`));
  if (name === 'leaderboard') renderLeaderboard();
}
tabs.forEach((t) => t.addEventListener('click', () => showTab(t.dataset.panel)));

/* ---------------- character select ---------------- */
const charGrid = document.getElementById('charGrid');
const previewName = document.getElementById('previewName');

function toHex(n) { return `#${n.toString(16).padStart(6, '0')}`; }

CHARACTERS.forEach((c) => {
  const card = document.createElement('button');
  card.className = 'char-card';
  card.dataset.id = c.id;
  card.innerHTML = `
    <span class="pick">&#10003;</span>
    <div class="char-swatch" style="background:${toHex(c.colors.shirt)}"></div>
    <h3>${c.name}</h3>
    <p>${c.tag}</p>
  `;
  card.addEventListener('click', () => selectCharacter(c.id));
  charGrid.appendChild(card);
});

function selectCharacter(id) {
  selectedId = id;
  localStorage.setItem('temple-runner.character', id);
  const character = getCharacter(id);
  [...charGrid.children].forEach((card) => card.classList.toggle('selected', card.dataset.id === id));
  preview.setSkin(character.colors);
  previewName.textContent = character.name;
}
selectCharacter(selectedId);

/* ---------------- leaderboard ---------------- */
const scoreList = document.getElementById('scoreList');
function renderLeaderboard() {
  scoreList.innerHTML = '';
  if (leaderboard.entries.length === 0) {
    scoreList.innerHTML = '<p class="score-empty">No runs yet &mdash; your first attempt sets the bar.</p>';
    return;
  }
  leaderboard.entries.forEach((e, i) => {
    const li = document.createElement('li');
    const date = new Date(e.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    li.innerHTML = `
      <span class="rank">#${i + 1}</span>
      <span class="meta"><b>${e.score}</b><span>${e.distance}m &middot; ${e.coins} coins &middot; ${e.characterName} &middot; ${date}</span></span>
    `;
    scoreList.appendChild(li);
  });
}
renderLeaderboard();

/* ---------------- flow ---------------- */
function showLobby() {
  game.quitToMenu();
  lobby.classList.remove('hidden');
  screens.pause.classList.add('hidden');
  screens.gameover.classList.add('hidden');
  hud.classList.add('hidden');
  preview.start();
}

function startRun() {
  lobby.classList.add('hidden');
  hud.classList.remove('hidden');
  preview.stop();
  game.setCharacter(getCharacter(selectedId));
  game.start();
}

document.getElementById('playBtn').addEventListener('click', startRun);

game.onScoreChange = (g) => {
  scoreEl.textContent = g.score;
  coinsEl.textContent = g.coins;
  distanceEl.textContent = `${Math.floor(g.distance)}m`;
};

game.onStateChange = (evt, g) => {
  if (evt === 'pause') screens.pause.classList.remove('hidden');
  else if (evt === 'resume') screens.pause.classList.add('hidden');
  else if (evt === 'gameover') {
    finalScoreEl.textContent = `Score: ${g.score}`;
    finalDistanceEl.textContent = `Distance: ${Math.floor(g.distance)}m`;
    finalCoinsEl.textContent = `Coins: ${g.coins}`;
    const madeList = leaderboard.submit({ score: g.score, distance: g.distance, coins: g.coins, characterName: g.characterName });
    bestHintEl.textContent = madeList ? 'New leaderboard entry!' : `Best so far: ${leaderboard.best()}`;
    hud.classList.add('hidden');
    screens.gameover.classList.remove('hidden');
  }
};

document.getElementById('pauseBtn').addEventListener('click', () => game.togglePause());
document.getElementById('resumeBtn').addEventListener('click', () => game.togglePause());
document.getElementById('restartFromPauseBtn').addEventListener('click', startRun);
document.getElementById('restartBtn').addEventListener('click', startRun);
document.getElementById('menuFromPauseBtn').addEventListener('click', showLobby);
document.getElementById('menuFromGameoverBtn').addEventListener('click', showLobby);

window.addEventListener('resize', () => preview.resize());

showLobby();
game.run();
