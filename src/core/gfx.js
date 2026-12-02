import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* Procedural textures (no image downloads)                           */
/* ------------------------------------------------------------------ */

let MAX_ANISO = 4;
/** Called once by the game with the GPU's capability (sharper ground at grazing angles). */
export function setMaxAnisotropy(n) { MAX_ANISO = Math.max(1, n | 0); }

function canvasTexture(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = MAX_ANISO;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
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

/** Draws the stone tile pattern. mode 'color' = painted stone, 'height' = grey height map for bump. */
function drawStone(g, s, mode) {
  const color = mode === 'color';
  g.fillStyle = color ? '#9a9078' : '#808080';
  g.fillRect(0, 0, s, s);
  const h = s / 2;
  // four slabs per tile, each with its own tone so the path looks hand-laid
  for (let qx = 0; qx < 2; qx++) for (let qy = 0; qy < 2; qy++) {
    const v = (Math.random() - 0.5) * (color ? 26 : 30);
    g.fillStyle = color ? `rgba(${v > 0 ? 255 : 30},${v > 0 ? 244 : 24},${v > 0 ? 220 : 12},${Math.abs(v) / 100})` : `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 90})`;
    g.fillRect(qx * h, qy * h, h, h);
  }
  // weathering speckle + soft blotches
  for (let i = 0; i < 1500; i++) {
    const x = Math.random() * s, y = Math.random() * s, r = 0.6 + Math.random() * (i < 300 ? 14 : 2.2);
    const v = 90 + Math.random() * 110;
    g.fillStyle = color ? `rgba(${v | 0},${(v - 8) | 0},${(v - 30) | 0},${0.06 + Math.random() * 0.16})` : `rgba(${v | 0},${v | 0},${v | 0},${0.08 + Math.random() * 0.18})`;
    g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
  }
  // bevelled slab edges: light on the top-left, shadow on the bottom-right, plus a dark groove
  const edge = (x0, y0, x1, y1) => {
    g.lineCap = 'butt';
    g.strokeStyle = color ? 'rgba(40,34,22,0.85)' : 'rgb(10,10,10)'; g.lineWidth = s / 64;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    const vert = x0 === x1;
    g.strokeStyle = color ? 'rgba(255,244,214,0.28)' : 'rgba(255,255,255,0.55)'; g.lineWidth = s / 140;
    g.beginPath(); g.moveTo(x0 + (vert ? s / 90 : 0), y0 + (vert ? 0 : s / 90)); g.lineTo(x1 + (vert ? s / 90 : 0), y1 + (vert ? 0 : s / 90)); g.stroke();
  };
  edge(h, 0, h, s); edge(0, h, s, h); edge(0.5, 0, 0.5, s); edge(0, 0.5, s, 0.5);
  // hairline cracks
  g.strokeStyle = color ? 'rgba(60,52,38,0.6)' : 'rgba(20,20,20,0.7)'; g.lineWidth = s / 220;
  for (let i = 0; i < 9; i++) {
    let x = Math.random() * s, y = Math.random() * s;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * s / 7; y += (Math.random() - 0.5) * s / 7; g.lineTo(x, y); }
    g.stroke();
  }
  if (color) {
    // moss creeping in from the grooves, with a darker core for depth
    for (let i = 0; i < 260; i++) {
      const onV = Math.random() < 0.5;
      const x = onV ? (Math.random() < 0.5 ? h : 0) + (Math.random() - 0.5) * 10 : Math.random() * s;
      const y = onV ? Math.random() * s : (Math.random() < 0.5 ? h : 0) + (Math.random() - 0.5) * 10;
      const r = 1 + Math.random() * 5;
      g.fillStyle = `rgba(${40 + Math.random() * 30 | 0},${80 + Math.random() * 50 | 0},40,${0.14 + Math.random() * 0.24})`;
      g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
      g.fillStyle = 'rgba(190,230,110,0.12)';
      g.beginPath(); g.arc(x - r * 0.25, y - r * 0.25, r * 0.4, 0, 6.2832); g.fill();
    }
  }
}

export function makeStoneTexture(size = 512) {
  return canvasTexture(size, size, (g, s) => drawStone(g, s, 'color'), { repeat: true });
}

/** Height map for the stone (used as bumpMap, so the grooves and slabs catch the light). */
export function makeStoneBump(size = 512) {
  return canvasTexture(size, size, (g, s) => drawStone(g, s, 'height'), { repeat: true, srgb: false });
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

/** Dark crystal tiles with glowing seams (used as both colour map and emissive map). */
export function makeCrystalPathTexture(size = 256) {
  return canvasTexture(size, size, (g, s) => {
    g.fillStyle = '#1a1038'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(${60 + Math.random() * 60 | 0},${40 + Math.random() * 50 | 0},${120 + Math.random() * 100 | 0},${0.06 + Math.random() * 0.12})`;
      g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 9, 0, 6.2832); g.fill();
    }
    g.shadowColor = '#7ff5ff'; g.shadowBlur = 8;
    g.strokeStyle = '#8ff8ff'; g.lineWidth = 4;
    g.strokeRect(0, 0, s, s);
    g.lineWidth = 2.5; g.strokeStyle = '#c28bff';
    g.beginPath();
    g.moveTo(s / 2, 0); g.lineTo(s, s / 2); g.lineTo(s / 2, s); g.lineTo(0, s / 2); g.closePath();   // diamond inlay
    g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(s / 2, s / 2, 4, 0, 6.2832); g.fill();
  }, { repeat: true });
}

/** Soft lavender cloud-sea texture for the ground beside the bridge. */
export function makeCloudTexture(size = 256) {
  return canvasTexture(size, size, (g, s) => {
    g.fillStyle = '#6d5cb0'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 260; i++) {
      const r = 10 + Math.random() * 38;
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
      grad.addColorStop(0, `rgba(255,${200 + Math.random() * 55 | 0},255,${0.1 + Math.random() * 0.14})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.save(); g.translate(Math.random() * s, Math.random() * s); g.fillStyle = grad;
      g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.fill(); g.restore();
    }
  }, { repeat: true });
}

/** Worn sandstone flagstones with gold inlay and faded glyph circles: the royal road of the Ancient Kingdom. */
export function makeAncientPathTexture(size = 512) {
  return canvasTexture(size, size, (g, s) => {
    g.fillStyle = '#a58b62'; g.fillRect(0, 0, s, s);
    const h = s / 2;
    for (let qx = 0; qx < 2; qx++) for (let qy = 0; qy < 2; qy++) {
      const v = (Math.random() - 0.5) * 34;
      g.fillStyle = `rgba(${v > 0 ? 255 : 40},${v > 0 ? 232 : 28},${v > 0 ? 190 : 12},${Math.abs(v) / 100})`;
      g.fillRect(qx * h, qy * h, h, h);
    }
    for (let i = 0; i < 1400; i++) {
      const v = 80 + Math.random() * 120;
      g.fillStyle = `rgba(${v | 0},${(v - 14) | 0},${(v - 44) | 0},${0.05 + Math.random() * 0.14})`;
      g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 0.6 + Math.random() * (i < 260 ? 13 : 2.2), 0, 6.2832); g.fill();
    }
    // faded glyph circle on every slab
    g.strokeStyle = 'rgba(255,205,90,0.55)'; g.lineWidth = s / 150;
    for (let qx = 0; qx < 2; qx++) for (let qy = 0; qy < 2; qy++) {
      const cx = qx * h + h / 2, cy = qy * h + h / 2;
      g.beginPath(); g.arc(cx, cy, h * 0.27, 0, 6.2832); g.stroke();
      g.beginPath();
      for (let i = 0; i <= 6; i++) { const a = (i / 6) * 6.2832; const x = cx + Math.cos(a) * h * 0.18, y = cy + Math.sin(a) * h * 0.18; if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke();
    }
    // dark joints with a thin gold highlight
    const edge = (x0, y0, x1, y1) => {
      g.strokeStyle = 'rgba(38,28,14,0.9)'; g.lineWidth = s / 60;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.strokeStyle = 'rgba(255,215,120,0.4)'; g.lineWidth = s / 170;
      const vert = x0 === x1;
      g.beginPath(); g.moveTo(x0 + (vert ? s / 80 : 0), y0 + (vert ? 0 : s / 80)); g.lineTo(x1 + (vert ? s / 80 : 0), y1 + (vert ? 0 : s / 80)); g.stroke();
    };
    edge(h, 0, h, s); edge(0, h, s, h); edge(0.5, 0, 0.5, s); edge(0, 0.5, s, 0.5);
    g.strokeStyle = 'rgba(50,38,22,0.6)'; g.lineWidth = s / 220;
    for (let i = 0; i < 8; i++) {
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * s / 7; y += (Math.random() - 0.5) * s / 7; g.lineTo(x, y); }
      g.stroke();
    }
    // creeping roots and moss in the joints
    for (let i = 0; i < 200; i++) {
      const onV = Math.random() < 0.5;
      const x = onV ? (Math.random() < 0.5 ? h : 0) + (Math.random() - 0.5) * 9 : Math.random() * s;
      const y = onV ? Math.random() * s : (Math.random() < 0.5 ? h : 0) + (Math.random() - 0.5) * 9;
      g.fillStyle = `rgba(${50 + Math.random() * 30 | 0},${80 + Math.random() * 50 | 0},36,${0.14 + Math.random() * 0.22})`;
      g.beginPath(); g.arc(x, y, 1 + Math.random() * 4.5, 0, 6.2832); g.fill();
    }
  }, { repeat: true });
}

/** Dark forest floor: packed earth, fallen leaves in gold and rust, tiny roots. */
export function makeForestFloorTexture(size = 256) {
  return canvasTexture(size, size, (g, s) => {
    g.fillStyle = '#3a2d1c'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(${40 + Math.random() * 40 | 0},${30 + Math.random() * 36 | 0},${14 + Math.random() * 18 | 0},${0.2 + Math.random() * 0.3})`;
      g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 8, 0, 6.2832); g.fill();
    }
    const leaf = ['#c8962a', '#a8571e', '#6f7a2a', '#d9b04a', '#8a3a1e'];
    for (let i = 0; i < 520; i++) {
      g.save(); g.translate(Math.random() * s, Math.random() * s); g.rotate(Math.random() * 6.28);
      g.fillStyle = leaf[(Math.random() * leaf.length) | 0]; g.globalAlpha = 0.35 + Math.random() * 0.4;
      g.beginPath(); g.ellipse(0, 0, 2 + Math.random() * 3.4, 1 + Math.random() * 1.8, 0, 0, 6.2832); g.fill(); g.restore();
    }
    g.globalAlpha = 1; g.strokeStyle = 'rgba(20,14,8,0.55)'; g.lineWidth = 1.6;
    for (let i = 0; i < 22; i++) {
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 22; y += (Math.random() - 0.5) * 22; g.lineTo(x, y); }
      g.stroke();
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

/**
 * Look of the jungle at the four stages of the day cycle.
 * `expo` is the camera exposure for that stage: the night stages are lifted (brighter moonlight, lighter fog,
 * more ambient light and a higher exposure) so the track and obstacles stay easy to read after dark.
 */
export const PHASES = [
  { name: 'day',   top: C(0x3a8fb0), mid: C(0x8fcfb8), hor: C(0xf3e2b0), glow: C(0xfff2c0), fog: C(0xc4dbb0), hemiSky: C(0xdff3d0), hemiGround: C(0x2a3a22), sun: C(0xfff0c0), sunI: 2.3, hemiI: 0.9,  stars: 0, glowI: 0.5, aurora: 0, expo: 1.05 },
  { name: 'dusk',  top: C(0x3b2f6b), mid: C(0xc4607a), hor: C(0xffa95e), glow: C(0xff9a50), fog: C(0xd69a78), hemiSky: C(0xffd2b0), hemiGround: C(0x2a2230), sun: C(0xffa860), sunI: 1.9, hemiI: 0.85, stars: 0.15, glowI: 0.9, aurora: 0, expo: 1.15 },
  { name: 'night', top: C(0x0b1840), mid: C(0x1d3f80), hor: C(0x4a82a8), glow: C(0xcfdcff), fog: C(0x365f7e), hemiSky: C(0xa4bdf5), hemiGround: C(0x2c3c52), sun: C(0xa9c6ff), sunI: 2.0, hemiI: 1.3, stars: 1, glowI: 0.6, aurora: 0, expo: 1.55 },
  { name: 'dawn',  top: C(0x4a4a9a), mid: C(0xe08a9a), hor: C(0xffd08a), glow: C(0xffb090), fog: C(0xe0b8a0), hemiSky: C(0xffe0cc), hemiGround: C(0x2a2a30), sun: C(0xffc890), sunI: 1.7, hemiI: 0.85, stars: 0.2, glowI: 0.8, aurora: 0, expo: 1.15 },
];

/** The fantasy world (Aurora Realm): same cycle, a completely different palette. */
export const PHASES_AURORA = [
  { name: 'twilight', top: C(0x120a3a), mid: C(0x5a2a9a), hor: C(0xf79ad8), glow: C(0xffc4f0), fog: C(0xb070c0), hemiSky: C(0xc8b0ff), hemiGround: C(0x241448), sun: C(0xd0b0ff), sunI: 1.6, hemiI: 0.85, stars: 0.7, glowI: 0.8, aurora: 1, expo: 1.1 },
  { name: 'emerald',  top: C(0x063a4a), mid: C(0x1aa89a), hor: C(0xbff7d8), glow: C(0xc8ffe8), fog: C(0x70c0b0), hemiSky: C(0xb0ffe8), hemiGround: C(0x0a2a30), sun: C(0xb0fff0), sunI: 1.7, hemiI: 0.85, stars: 0.35, glowI: 0.7, aurora: 1, expo: 1.05 },
  { name: 'deep',     top: C(0x0a0c34), mid: C(0x2a2a8a), hor: C(0x6a4ab8), glow: C(0xa0c8ff), fog: C(0x3a3a98), hemiSky: C(0x94a2f0), hemiGround: C(0x24184a), sun: C(0xaec6ff), sunI: 1.6, hemiI: 1.05, stars: 1, glowI: 0.6, aurora: 1, expo: 1.4 },
  { name: 'rose',     top: C(0x3a2a7a), mid: C(0xd070b0), hor: C(0xffd09a), glow: C(0xffe0b0), fog: C(0xd8a0b8), hemiSky: C(0xffd8e8), hemiGround: C(0x302048), sun: C(0xffc8a0), sunI: 1.8, hemiI: 0.8, stars: 0.4, glowI: 0.9, aurora: 1, expo: 1.1 },
];

/** Ancient Kingdom: golden light through old forest, ember dusk, a torch-lit night and a misty dawn. */
export const PHASES_KINGDOM = [
  { name: 'golden', top: C(0x2f7f9a), mid: C(0xc9c98a), hor: C(0xffd98a), glow: C(0xffe2a0), fog: C(0xd8c88a), hemiSky: C(0xfff0c8), hemiGround: C(0x3a3220), sun: C(0xffd890), sunI: 2.4, hemiI: 0.95, stars: 0, glowI: 0.8, aurora: 0, expo: 1.05 },
  { name: 'ember',  top: C(0x3a2450), mid: C(0xb04a4a), hor: C(0xff8a3a), glow: C(0xff8a40), fog: C(0xc8784a), hemiSky: C(0xffc496), hemiGround: C(0x302018), sun: C(0xff9a50), sunI: 1.9, hemiI: 0.85, stars: 0.2, glowI: 1.0, aurora: 0, expo: 1.15 },
  { name: 'torchlit', top: C(0x0c1a3a), mid: C(0x1e3a58), hor: C(0x5a7a78), glow: C(0xffe0a8), fog: C(0x3a5a58), hemiSky: C(0xa8c0d8), hemiGround: C(0x3a3424), sun: C(0xb4c8ee), sunI: 2.0, hemiI: 1.3, stars: 1, glowI: 0.6, aurora: 0, expo: 1.55 },
  { name: 'mist',   top: C(0x4a6a7a), mid: C(0xa8c4a8), hor: C(0xf0e0b0), glow: C(0xffe8b8), fog: C(0xc4d0b0), hemiSky: C(0xe8f0d0), hemiGround: C(0x303a28), sun: C(0xffe4a8), sunI: 1.8, hemiI: 0.9, stars: 0.15, glowI: 0.7, aurora: 0, expo: 1.1 },
];

const COLOR_KEYS = ['top', 'mid', 'hor', 'glow', 'fog', 'hemiSky', 'hemiGround', 'sun'];
const NUM_KEYS = ['sunI', 'hemiI', 'stars', 'glowI', 'aurora', 'expo'];

export function createPhaseState() {
  const s = {};
  COLOR_KEYS.forEach((k) => { s[k] = new THREE.Color(); });
  NUM_KEYS.forEach((k) => { s[k] = 0; });
  return s;
}

/** t in [0,1): position in the day cycle. Each stage holds for a while, then eases into the next. */
export function samplePhase(t, out, table = PHASES) {
  const n = table.length;
  const x = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const f = x - i;
  const g = Math.min(1, Math.max(0, (f - 0.35) / 0.65));
  const e = g * g * (3 - 2 * g);
  const a = table[i % n], b = table[(i + 1) % n];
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
  uniform float uTime; uniform float uAurora;
  varying vec3 vDir;
  float vhash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(vhash(i), vhash(i + vec2(1.0, 0.0)), f.x), mix(vhash(i + vec2(0.0, 1.0)), vhash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) { float a = 0.5; float t = 0.0; for (int i = 0; i < 3; i++) { t += a * vnoise(p); p *= 2.03; a *= 0.5; } return t; }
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
    if (d.y > 0.02) {
      // soft drifting clouds, lit by the horizon colour and darkened at night
      vec2 cp = d.xz / (d.y + 0.25) * 1.4 + vec2(uTime * 0.012, uTime * 0.006);
      float cov = smoothstep(0.46, 0.78, fbm(cp));
      float fade = smoothstep(0.02, 0.2, d.y) * (1.0 - 0.4 * smoothstep(0.7, 1.0, d.y));
      vec3 cloudCol = mix(mix(uHor, vec3(1.0), 0.5), uMid, uAurora * 0.5);
      float lit = 0.25 + 0.75 * (1.0 - uStars * 0.9);
      cloudCol = cloudCol * lit + uGlow * pow(s, 6.0) * 0.3;
      col = mix(col, cloudCol, cov * fade * (0.78 - uAurora * 0.38));
    }
    if (uAurora > 0.001) {
      // twin moons
      float d1 = dot(d, normalize(vec3(0.55, 0.32, -1.0)));
      float d2 = dot(d, normalize(vec3(-0.7, 0.5, -0.8)));
      col += vec3(0.5, 0.4, 0.9) * pow(max(d1, 0.0), 40.0) * 0.25 * uAurora;
      col = mix(col, vec3(0.92, 0.88, 1.0), smoothstep(0.9975, 0.9982, d1) * uAurora);
      col = mix(col, vec3(1.0, 0.72, 0.92), smoothstep(0.9988, 0.9993, d2) * uAurora);
      // drifting aurora ribbons
      float w = d.x * 5.0 + sin(d.z * 3.0 + uTime * 0.25) * 1.4 + uTime * 0.18;
      float band = pow(0.5 + 0.5 * sin(w), 3.0);
      float env = smoothstep(0.12, 0.38, h) * (1.0 - smoothstep(0.55, 0.95, h));
      vec3 aur = mix(vec3(0.15, 1.0, 0.65), vec3(0.75, 0.3, 1.0), clamp(h * 1.8, 0.0, 1.0));
      col += aur * band * env * uAurora * 0.6;
    }
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`;

export function createSky(radius = 200) {
  const uniforms = {
    uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() },
    uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(-0.35, 0.2, -1).normalize() },
    uStars: { value: 0 }, uGlowI: { value: 0.5 }, uTime: { value: 0 }, uAurora: { value: 0 },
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
      uniforms.uStars.value = p.stars; uniforms.uGlowI.value = p.glowI; uniforms.uAurora.value = p.aurora;
    },
    update(t) { uniforms.uTime.value = t; },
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
