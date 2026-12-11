import * as THREE from 'three';
import { Character } from '../entities/Character.js';
import { GlbCharacter } from '../entities/GlbCharacter.js';

/**
 * Renders a portrait of every character, once, using the game's own renderer (no extra WebGL context).
 * Returns one <canvas> per character. The caller must restore the renderer size afterwards.
 */
export function renderCharacterThumbs(renderer, characters, w = 240, h = 300) {
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, w / h, 0.1, 30);
  camera.position.set(0.15, 1.75, 7.6);
  camera.lookAt(0, 1.5, 0);

  scene.add(new THREE.HemisphereLight(0xdff3d0, 0x1b2a1e, 1.0));
  const key = new THREE.DirectionalLight(0xffd7a0, 2.4); key.position.set(-4, 6, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7fb0ff, 2.0); rim.position.set(5, 4, -6); scene.add(rim);

  const avatar = new Character();
  avatar.root.rotation.y = Math.PI - 0.3;      // face the camera, slightly turned
  scene.add(avatar.root);

  let glb = null;
  const out = [];
  const ctxArgs = { speed: 1, lateral: 0, vy: 0 };
  for (const c of characters) {
    let shown = avatar;
    if (c.colors.model && GlbCharacter.ready) {
      if (!glb) { glb = new GlbCharacter(); glb.root.rotation.y = Math.PI - 0.3; scene.add(glb.root); }
      shown = glb;
      glb.setMode('idle'); glb.snap(); glb.update(0.5, ctxArgs);
    } else {
      avatar.setSkin(c.colors);
      avatar.setMode('idle');
      avatar.update(1, ctxArgs);   // dt = 1 s: the damped pose snaps fully to its target
      avatar.update(1, ctxArgs);
    }
    avatar.root.visible = shown === avatar;
    if (glb) glb.root.visible = shown === glb;

    // radial backdrop tinted with the character's accent colour
    const bg = document.createElement('canvas');
    bg.width = 64; bg.height = 80;
    const g = bg.getContext('2d');
    const accent = new THREE.Color(c.colors.accent).getStyle();
    const grad = g.createRadialGradient(32, 46, 2, 32, 46, 52);
    grad.addColorStop(0, accent);
    grad.addColorStop(0.45, '#1e4a35');
    grad.addColorStop(1, '#0a1710');
    g.fillStyle = grad; g.fillRect(0, 0, 64, 80);
    const tex = new THREE.CanvasTexture(bg);
    tex.colorSpace = THREE.SRGBColorSpace;
    scene.background = tex;

    renderer.render(scene, camera);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(renderer.domElement, 0, 0);   // copy immediately, while the frame is still valid
    out.push(cv);
    tex.dispose();
  }
  avatar.dispose();
  glb?.dispose();
  return out;
}
