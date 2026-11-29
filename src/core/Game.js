import * as THREE from 'three';
import { Input } from './Input.js';
import { CameraRig } from './CameraRig.js';
import { Player } from '../entities/Player.js';
import { Environment } from '../world/Environment.js';
import { Spawner } from '../world/Spawner.js';
import { RUN, SCORE } from './constants.js';

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = 'ready'; // ready | running | paused | gameover
    this.speed = RUN.baseSpeed;
    this.distance = 0;
    this.coins = 0;
    this.score = 0;

    this.onScoreChange = null; // set by main.js

    const isMobile = matchMedia('(pointer: coarse)').matches;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = isMobile ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 220);

    this.env = new Environment(this.scene);
    this.spawner = new Spawner(this.scene, this.env.shared);
    this.player = new Player();
    this.characterName = 'Explorer';
    this.scene.add(this.player.group);
    this.cameraRig = new CameraRig(this.camera);

    this.input = new Input(canvas);
    this.input
      .on('left', () => this.state === 'running' && this.player.moveLeft())
      .on('right', () => this.state === 'running' && this.player.moveRight())
      .on('up', () => this.state === 'running' && this.player.jump())
      .on('down', () => this.state === 'running' && this.player.slide())
      .on('pause', () => this.togglePause());

    this.clock = new THREE.Clock();
    this.fpsEl = document.getElementById('fps');
    this._fpsFrames = 0;
    this._fpsTime = 0;

    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    this._onResize();

    this._loop = this._loop.bind(this);
  }

  setCharacter(character) {
    this.characterName = character.name;
    this.player.setSkin(character.colors);
  }

  start() {
    if (this.state === 'running') return;
    if (this.state === 'gameover' || this.state === 'ready') this._reset();
    this.state = 'running';
    this.player.start();
  }

  /** Abandon the current run (used by "back to menu") without counting it as a loss. */
  quitToMenu() {
    this.state = 'ready';
    this._reset();
  }

  togglePause() {
    if (this.state === 'running') { this.state = 'paused'; this._emit('pause'); }
    else if (this.state === 'paused') { this.state = 'running'; this._emit('resume'); }
  }

  _reset() {
    this.distance = 0;
    this.coins = 0;
    this.score = 0;
    this.speed = RUN.baseSpeed;
    this.spawner.reset();
    this.player.group.position.set(0, 0, 0);
    this.player.lane = 0;
    this.player.targetX = 0;
    this.player.sliding = false;
    this.player.grounded = true;
    this._updateScore();
  }

  _die() {
    this.state = 'gameover';
    this._emit('gameover');
  }

  _emit(evt) { if (this.onStateChange) this.onStateChange(evt, this); }

  _updateScore() {
    this.score = Math.floor(this.distance) * SCORE.perMetre + this.coins * SCORE.perCoin;
    if (this.onScoreChange) this.onScoreChange(this);
  }

  run() {
    this.renderer.setAnimationLoop(this._loop);
  }

  _onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // portrait phones: widen vertical FOV so all three lanes stay visible
    this.cameraRig.baseFov = w / h < 0.8 ? 78 : 62;
    this.camera.updateProjectionMatrix();
  }

  _loop() {
    const dt = Math.min(this.clock.getDelta(), 0.05); // clamp tab-switch spikes
    const speedRatio = this.speed / RUN.baseSpeed;
    const isRunning = this.state === 'running';
    const travel = isRunning ? this.speed * dt : 0;

    this.env.update(travel);

    if (isRunning) {
      const { hit, coinsCollected } = this.spawner.update(dt, travel, this.player);
      if (hit) {
        this._die();
      } else {
        this.distance += travel;
        this.coins += coinsCollected;
        this.speed = Math.min(RUN.maxSpeed, RUN.baseSpeed + this.distance * RUN.speedPerDistance);
        this._updateScore();
      }
    }

    if (this.state !== 'paused') {
      this.player.update(dt, speedRatio);
      this.cameraRig.update(dt, this.player, speedRatio);
    }
    this.renderer.render(this.scene, this.camera);

    this._fpsFrames++;
    this._fpsTime += dt;
    if (this._fpsTime >= 0.5) {
      this.fpsEl.textContent = `${Math.round(this._fpsFrames / this._fpsTime)} fps`;
      this._fpsFrames = 0;
      this._fpsTime = 0;
    }
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    this.input.dispose();
    this.player.dispose();
    this.spawner.dispose();
    this.env.dispose();
    this.renderer.dispose();
  }
}
