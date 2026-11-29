import * as THREE from 'three';
import { Player } from '../entities/Player.js';

/** A small, self-contained scene that slowly rotates the currently selected character. */
export class CharacterPreview {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    this.camera.position.set(0, 2.6, 7.2);
    this.camera.lookAt(0, 1.6, 0);

    this.scene.add(new THREE.HemisphereLight(0xcfe9c4, 0x1b2a1e, 1.0));
    const key = new THREE.DirectionalLight(0xffe2a8, 1.6);
    key.position.set(-3, 5, 4);
    this.scene.add(key);

    this.player = new Player();
    this.player.running = false;
    this.scene.add(this.player.group);

    this.running = false;
    this.clock = new THREE.Clock();
    this._loop = this._loop.bind(this);
    this.resize();
  }

  setSkin(colors) { this.player.setSkin(colors); }

  resize() {
    const w = this.canvas.clientWidth || 300;
    const h = this.canvas.clientHeight || 360;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.clock.getDelta(); // flush idle time
    this.renderer.setAnimationLoop(this._loop);
  }

  stop() {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  _loop() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.player.group.rotation.y += dt * 0.5; // slow motion turntable
    this.player._animate(dt, 0, 1); // idle sway, no running gait
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.stop();
    this.player.dispose();
    this.renderer.dispose();
  }
}
