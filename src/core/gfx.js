import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Procedural textures (no image downloads)                           */
/* ------------------------------------------------------------------ */

function canvasTexture(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

export function makeGlowTexture(size = 128) {
  return canvasTexture(size, size, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
}

export function makeStoneTexture(size = 256) {
  return canvasTexture(size, size, (g, s) => {
    g.fillStyle = '#9a9078';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 700; i++) {
      const v = 100 + Math.random() * 80;
      g.fillStyle = `rgba(${v | 0},${(v - 8) | 0},${(v - 30) | 0},${0.1 + Math.random() * 0.18})`;
      g.beginPath();
      g.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 11, 0, 6.2832);
      g.fill();
    }
    // tile grooves (drawn on the border too so the texture tiles seamlessly)
    g.strokeStyle = 'rgba(46,40,28,0.8)';
    g.lineWidth = 5;
    g.strokeRect(0, 0, s, s);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(s / 2, 0); g.lineTo(s / 2, s);
    g.moveTo(0, s / 2); g.lineTo(s, s / 2);
    g.stroke();
    // hairline cracks
    g.strokeStyle = 'rgba(60,52,38,0.55)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 6; i++) {
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 36; y += (Math.random() - 0.5) * 36; g.lineTo(x, y); }
      g.stroke();
    }
    // moss creeping in from the grooves
    for (let i = 0; i < 120; i++) {
      g.fillStyle = `rgba(${60 + Math.random() * 30 | 0},${100 + Math.random() * 40 | 0},50,${0.12 + Math.random() * 0.2})`;
      const onV = Math.random() < 0.5;
      const x = onV ? (Math.random() < 0.5 ? s / 2 : 0) + (Math.random() - 0.5) * 8 : Math.random() * s;
      const y = onV ? Math.random() * s : (Math.random() < 0.5 ? s / 2 : 0) + (Math.random() - 0.5) * 8;
      g.beginPath(); g.arc(x, y, 1 + Math.random() * 4, 0, 6.2832); g.fill();
    }
  }, { repeat: true });
}

export function makeGrassTexture(size = 256) {
  return canvasTexture(size, size, (g, s) => {
    g.fillStyle = '#2f5a2b';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      const l = 30 + Math.random() * 28;
      g.strokeStyle = `hsla(${95 + Math.random() * 30},${40 + Math.random() * 25}%,${l}%,${0.25 + Math.random() * 0.3})`;
      g.lineWidth = 1 + Math.random() * 1.5;
      const x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 6, y - 3 - Math.random() * 8); g.stroke();
    }
  }, { repeat: true });
}

/** Soft vertical shaft of light, used for god rays. */
export function makeRayTexture() {
  return canvasTexture(64, 256, (g, w, h) => {
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const fy = y / (h - 1);
      const vert = Math.pow(1 - fy, 1.4) * Math.min(1, fy * 6);
      for (let x = 0; x < w; x++) {
        const fx = (x - w / 2) / (w / 2);
        const a = Math.exp(-fx * fx * 3.2) * vert;
        const i = (y * w + x) * 4;
        img.data[i] = 255; img.data[i + 1] = 240; img.data[i + 2] = 200; img.data[i + 3] = a * 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}

/** Glowing glyph ring for the lobby dais. */
export function makeRuneTexture(size = 512) {
  return canvasTexture(size, size, (g, s) => {
    const c = s / 2;
    g.clearRect(0, 0, s, s);
    g.strokeStyle = '#7ff5d8';
    g.shadowColor = '#7ff5d8';
    g.shadowBlur = 12;
    g.lineCap = 'round';
    for (const [r, w] of [[s * 0.47, 3], [s * 0.37, 2], [s * 0.3, 2]]) {
      g.lineWidth = w;
      g.beginPath(); g.arc(c, c, r, 0, 6.2832); g.stroke();
    }
    g.lineWidth = 3;
    const n = 28;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832;
      const r0 = s * 0.38, r1 = s * 0.46;
      const t = Math.random();
      g.beginPath();
      if (t < 0.33) { g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); }
      else if (t < 0.66) {
        const mid = (r0 + r1) / 2, d = 0.03;
        g.moveTo(c + Math.cos(a - d) * r0, c + Math.sin(a - d) * r0);
        g.lineTo(c + Math.cos(a) * mid, c + Math.sin(a) * mid);
        g.lineTo(c + Math.cos(a + d) * r1, c + Math.sin(a + d) * r1);
      } else {
        g.arc(c, c, (r0 + r1) / 2, a - 0.04, a + 0.04);
      }
      g.stroke();
    }
    // inner star (a {8/3} star polygon)
    g.lineWidth = 2;
    g.beginPath();
    for (let i = 0; i <= 8; i++) {
      const a = ((i * 3) / 8) * 6.2832;
      const x = c + Math.cos(a) * s * 0.28, y = c + Math.sin(a) * s * 0.28;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  });
}

/* ------------------------------------------------------------------ */
/* Sky + time-of-day                                                  */
/* ------------------------------------------------------------------ */

const C = (h) => new THREE.Color(h);

/** Look of the jungle at the four stages of the day cycle. */
export const PHASES = [
  { name: 'day',   top: C(0x3a8fb0), mid: C(0x8fcfb8), hor: C(0xf3e2b0), glow: C(0xfff2c0), fog: C(0xc4dbb0), hemiSky: C(0xdff3d0), hemiGround: C(0x2a3a22), sun: C(0xfff0c0), sunI: 2.3, hemiI: 0.9,  stars: 0, glowI: 0.5 },
  { name: 'dusk',  top: C(0x3b2f6b), mid: C(0xc4607a), hor: C(0xffa95e), glow: C(0xff9a50), fog: C(0xd69a78), hemiSky: C(0xffd2b0), hemiGround: C(0x2a2230), sun: C(0xffa860), sunI: 1.8, hemiI: 0.65, stars: 0.15, glowI: 0.9 },
  { name: 'night', top: C(0x050b24), mid: C(0x10285a), hor: C(0x2a5a7a), glow: C(0xbcd0ff), fog: C(0x1b3b52), hemiSky: C(0x6f8fd0), hemiGround: C(0x101a20), sun: C(0x8fb4ff), sunI: 0.8, hemiI: 0.55, stars: 1, glowI: 0.6 },
  { name: 'dawn',  top: C(0x4a4a9a), mid: C(0xe08a9a), hor: C(0xffd08a), glow: C(0xffb090), fog: C(0xe0b8a0), hemiSky: C(0xffe0cc), hemiGround: C(0x2a2a30), sun: C(0xffc890), sunI: 1.6, hemiI: 0.65, stars: 0.2, glowI: 0.8 },
];

const COLOR_KEYS = ['top', 'mid', 'hor', 'glow', 'fog', 'hemiSky', 'hemiGround', 'sun'];
const NUM_KEYS = ['sunI', 'hemiI', 'stars', 'glowI'];

export function createPhaseState() {
  const s = {};
  COLOR_KEYS.forEach((k) => { s[k] = new THREE.Color(); });
  NUM_KEYS.forEach((k) => { s[k] = 0; });
  return s;
}

/** t in [0,1): position in the day cycle. Each stage holds for a while, then eases into the next. */
export function samplePhase(t, out) {
  const n = PHASES.length;
  const x = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const f = x - i;
  const g = Math.min(1, Math.max(0, (f - 0.35) / 0.65));
  const e = g * g * (3 - 2 * g);
  const a = PHASES[i % n], b = PHASES[(i + 1) % n];
  COLOR_KEYS.forEach((k) => out[k].lerpColors(a[k], b[k], e));
  NUM_KEYS.forEach((k) => { out[k] = a[k] + (b[k] - a[k]) * e; });
  return out;
}

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const SKY_FRAG = /* glsl */`
  uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHor; uniform vec3 uGlow;
  uniform vec3 uSunDir; uniform float uStars; uniform float uGlowI;
  varying vec3 vDir;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.28, h));
    col = mix(col, uTop, smoothstep(0.22, 0.85, h));
    float s = max(dot(d, normalize(uSunDir)), 0.0);
    col += uGlow * (pow(s, 700.0) * 2.0 + pow(s, 14.0) * 0.4 * uGlowI + pow(s, 3.0) * 0.12 * uGlowI);
    float star = step(0.9968, hash(floor(d * 230.0))) * uStars * smoothstep(0.08, 0.45, h);
    col += vec3(star);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

export function createSky(radius = 200) {
  const uniforms = {
    uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() },
    uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(-0.35, 0.2, -1).normalize() },
    uStars: { value: 0 }, uGlowI: { value: 0.5 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const geometry = new THREE.SphereGeometry(radius, 32, 16);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return {
    mesh,
    apply(p) {
      uniforms.uTop.value.copy(p.top); uniforms.uMid.value.copy(p.mid);
      uniforms.uHor.value.copy(p.hor); uniforms.uGlow.value.copy(p.glow);
      uniforms.uStars.value = p.stars; uniforms.uGlowI.value = p.glowI;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

/* ------------------------------------------------------------------ */
/* God rays + fireflies (shared by lobby and track)                   */
/* ------------------------------------------------------------------ */

export function createRays(texture, specs) {
  const group = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(1, 1);
  const rays = specs.map((s, i) => {
    const material = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, opacity: s.opacity ?? 0.12, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
    const m = new THREE.Mesh(geometry, material);
    m.scale.set(s.w, s.h, 1);
    m.position.set(s.x, s.y, s.z);
    m.rotation.z = s.rot ?? 0.35;
    m.userData = { base: s.opacity ?? 0.12, phase: i * 1.7, rot: s.rot ?? 0.35 };
    m.renderOrder = 2;
    group.add(m);
    return m;
  });
  return {
    group,
    update(time, intensity = 1) {
      for (const r of rays) {
        const u = r.userData;
        r.material.opacity = u.base * intensity * (0.65 + 0.35 * Math.sin(time * 0.6 + u.phase));
        r.rotation.z = u.rot + Math.sin(time * 0.25 + u.phase) * 0.03;
      }
    },
    dispose() { geometry.dispose(); rays.forEach((r) => r.material.dispose()); },
  };
}

/** A drifting cloud of glowing motes. wrapZ > 0 makes them scroll with the world and wrap around. */
export function createFireflies(texture, { count = 90, spread = [30, 9, 80], center = [0, 3, -30], color = 0xd9ff8a, size = 0.45 } = {}) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = center[0] + (Math.random() - 0.5) * spread[0];
    positions[i * 3 + 1] = center[1] + Math.random() * spread[1] - spread[1] * 0.3;
    positions[i * 3 + 2] = center[2] + (Math.random() - 0.5) * spread[2];
    seeds[i * 3] = Math.random() * 6.28; seeds[i * 3 + 1] = Math.random() * 6.28; seeds[i * 3 + 2] = 0.4 + Math.random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map: texture, color, size, transparent: true, opacity: 0.9, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const base = positions.slice();
  const zMin = center[2] - spread[2] / 2, zMax = center[2] + spread[2] / 2;
  return {
    points,
    material,
    update(time, travel = 0) {
      const p = geometry.attributes.position.array;
      for (let i = 0; i < count; i++) {
        const k = i * 3;
        base[k + 2] += travel;
        if (base[k + 2] > zMax) base[k + 2] -= spread[2];
        const sx = seeds[k], sy = seeds[k + 1], sp = seeds[k + 2];
        p[k] = base[k] + Math.sin(time * 0.4 * sp + sx) * 0.9;
        p[k + 1] = base[k + 1] + Math.sin(time * 0.5 * sp + sy) * 0.7;
        p[k + 2] = base[k + 2] + Math.cos(time * 0.3 * sp + sx) * 0.9;
      }
      geometry.attributes.position.needsUpdate = true;
    },
    setVisible(v) { points.visible = v; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
