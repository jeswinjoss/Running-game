import { Game } from './core/Game.js';

const canvas = document.getElementById('game');
const startScreen = document.getElementById('start');
const game = new Game(canvas);

function begin() {
  if (game.state === 'running') return;
  startScreen.classList.add('hidden');
  game.start();
}

startScreen.addEventListener('pointerdown', begin);
game.input.on('start', begin).on('tap', begin);

game.run();
