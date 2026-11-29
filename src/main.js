import { Game } from './core/Game.js';

const canvas = document.getElementById('game');
const screens = {
  start: document.getElementById('start'),
  pause: document.getElementById('pause'),
  gameover: document.getElementById('gameover'),
};
const hud = document.getElementById('hud');
const scoreEl = document.getElementById('score');
const coinsEl = document.getElementById('coins');
const distanceEl = document.getElementById('distance');
const finalScoreEl = document.getElementById('finalScore');
const finalDistanceEl = document.getElementById('finalDistance');
const finalCoinsEl = document.getElementById('finalCoins');

const game = new Game(canvas);

function showScreen(name) {
  for (const key in screens) screens[key].classList.toggle('hidden', key !== name);
  hud.classList.toggle('hidden', name !== null);
}

function begin() {
  if (game.state === 'running') return;
  showScreen(null);
  game.start();
}

game.onScoreChange = (g) => {
  scoreEl.textContent = g.score;
  coinsEl.textContent = g.coins;
  distanceEl.textContent = `${Math.floor(g.distance)}m`;
};

game.onStateChange = (evt, g) => {
  if (evt === 'pause') showScreen('pause');
  else if (evt === 'resume') showScreen(null);
  else if (evt === 'gameover') {
    finalScoreEl.textContent = `Score: ${g.score}`;
    finalDistanceEl.textContent = `Distance: ${Math.floor(g.distance)}m`;
    finalCoinsEl.textContent = `Coins: ${g.coins}`;
    showScreen('gameover');
  }
};

screens.start.addEventListener('pointerdown', begin);
game.input.on('start', begin).on('tap', begin);

document.getElementById('pauseBtn').addEventListener('click', () => game.togglePause());
document.getElementById('resumeBtn').addEventListener('click', () => game.togglePause());
document.getElementById('restartFromPauseBtn').addEventListener('click', begin);
document.getElementById('restartBtn').addEventListener('click', begin);

game.run();
