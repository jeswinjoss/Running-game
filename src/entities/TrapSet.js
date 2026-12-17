import * as THREE from 'three';
import { LANE_WIDTH } from '../core/constants.js';

/**
 * Extra traps shared by every world, each dressed in the world's own look (jungle / aurora / kingdom).
 * Geometry and materials are built once per world (cached on the pool); every pooled obstacle only gets cheap meshes.
 *
 *  pit      a hole in the floor of one lane                      -> jump
 *  chasm    a gap across the whole path                          -> jump
 *  sweep    a swinging spiked mace / plasma orb on a gantry      -> be in a lane the blade is not in when it passes
 *  boulder  a boulder that rolls towards you, faster than the world -> change lanes (you hear it coming)
 *  crusher  a slab that slams down in a rhythm; three side by side are phased so one is always safe  -> time it / change lanes
 *  laser    (Aurora Realm) a blinking low laser across the path  -> jump while it is on
 */

const W = LANE_WIDTH - 0.3;
const FW = LANE_WIDTH * 3 + 0.6;

export const SWEEP = { pivotY: 4.3, len: 3.7, amp: 0.86, omega: 2.1, hitHalf: 1.05 };
export const CRUSH = { period: 1.7, up: 3.4, lethalBelow: 1.3 };
export const LASER = { period: 1.5, onFrom: 0.5 };
export const ROLL_SPEED = 8;          // extra metres per second a boulder rolls on top of the world's scroll
export const EXTRA_HALF = { sweep: 0.6, boulder: 1.0, crusher: 0.75, laser: 0.55, pit: 0.7, chasm: 0.7 };
export const EXTRA_ALL = new Set(['chasm', 'sweep', 'laser']);   // span every lane
export const EXTRA_NO_NEAR = new Set(['sweep', 'boulder', 'crusher', 'laser']);

const PAL = [
  { void: 0x050a05, glow: 0x6dff9a, accent: 0xffb43c, boulder: 0x7d7a66, metal: 0x565a4c, emissive: 0x000000 },   // jungle
  { void: 0x12001e, glow: 0xff4fd8, accent: 0x7ff5ff, boulder: 0x3a1a5a, metal: 0x2a1a4a, emissive: 0xff4fd8 },   // aurora
  { void: 0x1c0600, glow: 0xff6a1a, accent: 0xffc040, boulder: 0x6a604a, metal: 0x4a4e54, emissive: 0x000000 },   // kingdom
];

function build(pool, theme, body, dark) {
  const g = (x) => pool._g(x);
  const p = PAL[theme];
  const basic = (c, extra = {}) => pool._m(THREE.MeshBasicMaterial, { color: c, ...extra });
  const geo = {
    pit: g(new THREE.PlaneGeometry(1, 2.3)),
    pitGlow: g(new THREE.PlaneGeometry(1, 1.5)),
    rimF: g(new THREE.BoxGeometry(1, 0.16, 0.34)),
    rimS: g(new THREE.BoxGeometry(0.34, 0.16, 2.3)),
    post: g(new THREE.BoxGeometry(0.4, 4.6, 0.4)),
    top: g(new THREE.BoxGeometry(FW + 1.2, 0.4, 0.5)),
    rod: g(new THREE.CylinderGeometry(0.05, 0.05, SWEEP.len, 6)),
    ball: g(new THREE.IcosahedronGeometry(0.62, 1)),
    spike: g(new THREE.ConeGeometry(0.12, 0.4, 5)),
    ring: g(new THREE.TorusGeometry(0.78, 0.05, 6, 20)),
    boulder: g(new THREE.IcosahedronGeometry(1.15, 1)),
    band: g(new THREE.TorusGeometry(1.17, 0.06, 6, 24)),
    slab: g(new THREE.BoxGeometry(W + 0.1, 0.9, 1.3)),
    guide: g(new THREE.BoxGeometry(0.3, 4.6, 0.5)),
    warn: g(new THREE.PlaneGeometry(W, 1.3)),
    pylon: g(new THREE.CylinderGeometry(0.2, 0.3, 1.2, 6)),
    cap: g(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 6)),
    beam: g(new THREE.BoxGeometry(FW - 0.6, 0.07, 0.07)),
    beamWarn: g(new THREE.BoxGeometry(FW - 0.6, 0.02, 0.02)),
  };
  const mat = {
    body, dark,
    void: basic(p.void),
    glow: basic(p.glow, { transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
    accent: basic(p.accent),
    warn: basic(0xff4a3a, { transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false }),
    metal: pool._std({ color: p.metal, metalness: 0.7, roughness: 0.4, flatShading: true }),
    orb: basic(theme === 1 ? 0x7ff5ff : p.accent),
    boulder: pool._std({ color: p.boulder, flatShading: true, emissive: p.emissive, emissiveIntensity: theme === 1 ? 0.7 : 0 }),
    beamOn: basic(0xff3a6a),
    beamWarn: basic(0xff7a9a, { transparent: true, opacity: 0.45, depthWrite: false }),
  };
  return { geo, mat, theme };
}

const mesh = (g, m, x, y, z, shadow = false, rot) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  if (rot) o.rotation.set(rot[0], rot[1], rot[2]);
  o.castShadow = shadow;
  return o;
};

function pitGroup(A, width) {
  const { geo, mat } = A;
  const gr = new THREE.Group();
  const hole = mesh(geo.pit, mat.void, 0, 0.02, 0, false, [-Math.PI / 2, 0, 0]);
  hole.scale.set(width, 1, 1);
  const glow = mesh(geo.pitGlow, mat.glow, 0, 0.03, 0, false, [-Math.PI / 2, 0, 0]);
  glow.scale.set(width * 0.86, 1, 1);
  gr.add(hole, glow);
  for (const s of [-1, 1]) {
    const f = mesh(geo.rimF, mat.body, 0, 0.08, s * 1.15, true);
    f.scale.x = width;
    gr.add(f, mesh(geo.rimS, mat.dark, s * width / 2, 0.08, 0, true));
  }
  return gr;
}

export function extraParts(pool, theme, body, dark) {
  const A = ((pool._ex ||= {})[theme] ||= build(pool, theme, body, dark));
  const { geo, mat } = A;

  const pit = pitGroup(A, W + 0.1);
  const chasm = pitGroup(A, FW - 0.2);

  // swinging mace on a gantry
  const sweep = new THREE.Group();
  for (const s of [-1, 1]) sweep.add(mesh(geo.post, mat.body, s * (FW / 2 + 0.3), 2.3, 0, true));
  sweep.add(mesh(geo.top, mat.dark, 0, 4.55, 0, true));
  const pivot = new THREE.Group();
  pivot.position.y = SWEEP.pivotY;
  pivot.add(mesh(geo.rod, mat.metal, 0, -SWEEP.len / 2, 0));
  const ball = mesh(geo.ball, theme === 1 ? mat.orb : mat.metal, 0, -SWEEP.len, 0, true);
  pivot.add(ball);
  if (theme === 1) {
    pivot.add(mesh(geo.ring, mat.glow, 0, -SWEEP.len, 0, false, [Math.PI / 2, 0, 0]));
  } else {
    // [rotX, rotY, rotZ, dy, dx, dz]
    const sp = [[0, 0, 0, 0.7, 0, 0], [0, 0, Math.PI, -0.7, 0, 0], [0, 0, -Math.PI / 2, 0, 0.7, 0], [0, 0, Math.PI / 2, 0, -0.7, 0], [Math.PI / 2, 0, 0, 0, 0, 0.7], [-Math.PI / 2, 0, 0, 0, 0, -0.7]];
    for (const [rx, ry, rz, dy, dx, dz] of sp) pivot.add(mesh(geo.spike, mat.accent, dx, -SWEEP.len + dy, dz, false, [rx, ry, rz]));
  }
  sweep.add(pivot);
  sweep.userData = { pivot };

  // rolling boulder
  const boulder = new THREE.Group();
  const rock = mesh(geo.boulder, mat.boulder, 0, 1.15, 0, true);
  rock.add(mesh(geo.band, theme === 1 ? mat.orb : mat.accent, 0, 0, 0, false, [0, Math.PI / 2, 0]));
  boulder.add(rock);
  boulder.userData = { ball: rock };

  // crusher
  const crusher = new THREE.Group();
  for (const s of [-1, 1]) crusher.add(mesh(geo.guide, mat.dark, s * (W / 2 + 0.12), 2.3, 0, true));
  const slab = mesh(geo.slab, mat.body, 0, CRUSH.up + 0.45, 0, true);
  slab.add(mesh(geo.warn, mat.accent, 0, -0.455, 0, false, [Math.PI / 2, 0, 0]));   // glowing underside
  const warn = mesh(geo.warn, mat.warn, 0, 0.035, 0, false, [-Math.PI / 2, 0, 0]);
  crusher.add(slab, warn);
  crusher.userData = { slab, warn };

  const parts = { pit, chasm, sweep, boulder, crusher };

  if (theme === 1) {
    // laser gate: two emitters, a bright pair of beams while it fires, a dim pair of lines while it is off
    const laser = new THREE.Group();
    const wx = LANE_WIDTH * 1.5 + 0.2;
    for (const s of [-1, 1]) {
      laser.add(mesh(geo.pylon, mat.body, s * wx, 0.6, 0, true));
      laser.add(mesh(geo.cap, mat.orb, s * wx, 1.24, 0));
    }
    const on = new THREE.Group(), off = new THREE.Group();
    for (const y of [0.28, 0.52]) { on.add(mesh(geo.beam, mat.beamOn, 0, y, 0)); off.add(mesh(geo.beamWarn, mat.beamWarn, 0, y, 0)); }
    on.visible = false;
    laser.add(on, off);
    laser.userData = { on, off };
    parts.laser = laser;
  }
  return parts;
}

/** Called every frame for an active obstacle of one of the extra types. `dz` is how far it moved along z this frame. */
export function animateExtra(o, time, dz) {
  const u = o.parts[o.type].userData;
  if (o.type === 'sweep') {
    const th = Math.sin(time * SWEEP.omega + o.ph * 6.283) * SWEEP.amp;
    u.pivot.rotation.z = th;
    o.bx = SWEEP.len * Math.sin(th);
  } else if (o.type === 'boulder') {
    u.ball.rotation.x += dz / 1.15;
  } else if (o.type === 'crusher') {
    const ph = (time / CRUSH.period + o.ph) % 1;
    let y;
    if (ph < 0.5) y = CRUSH.up;
    else if (ph < 0.62) { const k = (ph - 0.5) / 0.12; y = CRUSH.up * (1 - k * k); }
    else if (ph < 0.84) y = 0;
    else { const k = (ph - 0.84) / 0.16; y = CRUSH.up * k * k * (3 - 2 * k); }
    u.slab.position.y = y + 0.45;
    const w = y < CRUSH.up ? 1 - y / CRUSH.up : 0;
    u.warn.visible = w > 0.03;
    u.warn.scale.set(0.35 + 0.65 * w, 0.35 + 0.65 * w, 1);
    o.on = y < CRUSH.lethalBelow;
    if (o.on && !o.was) o.slam = true;
    o.was = o.on;
  } else if (o.type === 'laser') {
    const ph = (time / LASER.period + o.ph) % 1;
    o.on = ph >= LASER.onFrom;
    u.on.visible = o.on;
    u.off.visible = !o.on && (ph < 0.36 || Math.floor(ph * 36) % 2 === 0);   // flickers just before it fires
  }
}

/** Gentle pulse of the glow materials of the active world. */
export function pulseExtra(pool, time) {
  const A = pool._ex?.[pool.theme];
  if (A) A.mat.glow.opacity = 0.45 + 0.15 * Math.sin(time * 3);
}
