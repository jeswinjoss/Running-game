import * as THREE from 'three';
import { LANE_WIDTH, TRAP } from '../core/constants.js';

const FW = LANE_WIDTH * 3 + 0.6;
const U = { uTime: { value: 0 } };   // one clock shared by every trap shader

const shader = (vertex, fragment, extra = {}) => {
  const m = new THREE.ShaderMaterial({
    fog: true, transparent: true, depthWrite: false, ...extra,
    uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    vertexShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){ vUv=uv; vec3 p=position; ${vertex}
        vW=(modelMatrix*vec4(p,1.)).xyz; vec4 mvPosition=viewMatrix*vec4(vW,1.); gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW;
      #include <fog_pars_fragment>
      void main(){ ${fragment}
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  m.uniforms.uTime = U.uTime;
  return m;
};

function radial(inner) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, inner); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Shared (pooled) assets: built once, reused by every obstacle instance. */
function build(pool) {
  const g = (x) => pool._g(x), own = (m) => { pool._materials.push(m); return m; };
  const water = own(shader(
    `if(position.y>.49) p.y+=.07*sin(p.x*3.+uTime*4.)+.05*sin(p.z*5.+uTime*6.);`,
    `float w=sin(vW.x*3.+uTime*2.+sin(vW.z*4.-uTime*5.))*sin(vW.z*3.-uTime*6.);
     vec3 v=normalize(cameraPosition-vW); float f=pow(1.-clamp(v.y,0.,1.),3.);
     vec3 col=mix(vec3(.01,.11,.13),vec3(.45,.68,.75),f+.12*w);
     col+=vec3(.8)*smoothstep(.72,.98,w);
     gl_FragColor=vec4(col,.74+.2*f);`));
  const fall = own(shader('p.z+=.06*sin(uTime*9.+uv.y*12.);',
    `float s=sin(vUv.x*38.+sin(vUv.x*11.)*3.)*.5+.5; float d=fract(vUv.y*2.+uTime*2.2+s);
     float a=(.35+.5*s*d)*smoothstep(0.,.15,vUv.x)*smoothstep(1.,.85,vUv.x);
     gl_FragColor=vec4(mix(vec3(.1,.4,.5),vec3(.85,.95,1.),s*d),a);`, { side: THREE.DoubleSide }));
  const flame = (core) => own(shader(
    `float h=uv.y; vec3 o=(modelMatrix*vec4(0.,0.,0.,1.)).xyz;
     p.x+=h*h*.28*sin(uTime*11.+o.x*4.+h*6.); p.z+=h*h*.18*sin(uTime*13.+o.x*7.+h*8.);
     p.xz*=1.+.22*sin(h*14.-uTime*18.+o.x);`,
    `float n=sin(vUv.x*25.+uTime*4.)*sin(vUv.y*17.-uTime*14.);
     float a=(1.-smoothstep(.35,1.,vUv.y+.18*n));
     vec3 col=mix(${core ? 'vec3(1.,.9,.45),vec3(1.,.4,.02)' : 'vec3(1.,.38,.01),vec3(.45,.02,0.)'},vUv.y);
     gl_FragColor=vec4(col,a*.85);`, { side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  const n = 28, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 0.8], i * 3);
  const emberGeo = g(new THREE.BufferGeometry()); emberGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  emberGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 2, 0), 4);
  const embers = own(shader(
    `float k=fract(position.y+uTime*(.5+position.y*.5)); p.y=k*3.8; p.x+=.3*sin(uTime*3.+position.y*40.)*k; gl_PointSize=5.*(1.-k)+1.;`,
    'gl_FragColor=vec4(1.,.55,.1,1.);', { blending: THREE.AdditiveBlending }));
  const tex = (c) => { const t = radial(c); pool._geometries.push(t); return t; };
  return {
    water, fall, outer: flame(false), inner: flame(true), emberGeo, embers,
    smoke: own(new THREE.SpriteMaterial({ map: tex('rgba(45,38,34,.55)'), transparent: true, depthWrite: false })),
    glow: own(new THREE.MeshBasicMaterial({ map: tex('rgba(255,130,30,.85)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })),
    pool: g(new THREE.BoxGeometry(FW - 0.1, 1, TRAP.floodHalfDepth * 2, 24, 1, 10)),
    cone: g(new THREE.ConeGeometry(0.4, 2.9, 12, 10, true)), core: g(new THREE.ConeGeometry(0.22, 2.1, 10, 8, true)),
    sheet: g(new THREE.PlaneGeometry(0.9, 1.5, 4, 6)), floor: g(new THREE.PlaneGeometry(3.2, 3.2)),
    block: g(new THREE.BoxGeometry(1, 1, 1)), rock: g(new THREE.DodecahedronGeometry(0.17, 0)),
    link: g(new THREE.TorusGeometry(0.08, 0.022, 5, 8)),
  };
}

export function dressKingdom(pool, parts) {
  const fx = (pool._fx ||= build(pool));
  const { mat } = pool._kingdom, stone = pool.mat.stone, dark = pool.mat.dark;
  const add = (to, geo, m, x, y, z, s) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); if (s) o.scale.set(...s);
    to.add(o); return o;
  };
  for (const k in parts) {   // broken masonry around every trap so it sits in the ruins
    for (let i = 0; i < 6; i++) {
      const r = add(parts[k], fx.rock, i % 2 ? dark : stone, (i % 2 ? 1 : -1) * (LANE_WIDTH * (k === 'flood' ? 1.5 : 0.46)), 0.07, (i - 2.5) * 0.22);
      r.rotation.set(i, i * 2, 0); r.scale.setScalar(0.5 + (i % 3) * 0.3);
    }
  }
  for (const x of [-0.95, 0.95]) for (let i = 0; i < 6; i++)   // portcullis chains
    add(parts.beam, fx.link, mat.iron, x, 2.82 + i * 0.12, 0.2).rotation.y = i % 2 ? Math.PI / 2 : 0;

  const { fire, spikes, flood } = parts;
  const flames = fire.userData.flames;
  flames.children.forEach((c, i) => { c.geometry = i % 2 ? fx.core : fx.cone; c.material = i % 2 ? fx.inner : fx.outer; });
  const extra = new THREE.Group(), smoke = [];
  add(extra, fx.floor, fx.glow, 0, 0.13, 0).rotation.x = -Math.PI / 2;
  extra.add(new THREE.Points(fx.emberGeo, fx.embers));
  for (let i = 0; i < 4; i++) { const s = new THREE.Sprite(fx.smoke); extra.add(s); smoke.push(s); }
  extra.visible = false; fire.add(extra); Object.assign(fire.userData, { extra, smoke });

  for (const z of [-0.62, 0.62]) add(spikes, fx.block, mat.gold, 0, 0.08, z, [LANE_WIDTH - 0.45, 0.1, 0.08]);
  for (const x of [-1, 1]) add(spikes, fx.block, mat.redEye, x * 0.93, 0.1, 0, [0.07, 0.05, 1.15]);

  flood.userData.water.geometry = fx.pool;
  flood.userData.water.material = fx.water;
  const falls = new THREE.Group();
  for (const s of [-1, 1]) {   // carved spouts pouring into the path from both sides
    const x = s * (FW / 2 + 0.15);
    add(flood, fx.block, stone, x + s * 0.25, 0.9, 0, [0.55, 1.8, 1.2]);
    add(flood, fx.block, dark, x, 1.65, 0, [0.35, 0.28, 1.05]);
    add(falls, fx.sheet, fx.fall, x - s * 0.22, 0.8, 0).rotation.y = Math.PI / 2;
  }
  falls.visible = false; flood.add(falls); flood.userData.falls = falls;
}

/** Cheap per-frame work: move a few transforms; flames, water and embers animate on the GPU. */
export function tickTrapFx(o, time, fxOn) {
  U.uTime.value = time % 600;
  const u = o.parts[o.type].userData;
  const armed = o.state === 2;
  const out = Math.min(1, Math.max(0, (o.group.position.z - o.half - 0.4) / 3));   // 0 -> 1 once safely passed
  if (u.extra) {
    u.extra.visible = armed && fxOn && out < 1;
    u.smoke.forEach((s, i) => {
      const k = (time * 0.7 + i / 4) % 1;
      s.position.set(Math.sin(i * 2.4 + k * 3) * 0.5, 2 + k * 2.4, 0); s.scale.setScalar((0.5 + k * 1.5) * (1 - k * 0.3));
    });
    if (armed) u.flames.scale.y = 1 - out;
    if (out >= 1) u.hot.visible = false;
  }
  if (u.spikes) u.spikes.scale.y = armed ? Math.max(0.001, 1 - out) : 1;
  if (u.falls) {
    u.falls.visible = o.state > 0 && out < 1;
    if (armed && out > 0) { u.water.scale.y *= 1 - 0.92 * out; u.water.position.y = u.water.scale.y / 2 + 0.03; u.foam.visible = false; }
  }
}

export function resetTrapFx(u) {
  if (u.extra) { u.extra.visible = false; u.flames.scale.y = 1; }
  if (u.spikes) u.spikes.scale.y = 1;
  if (u.falls) u.falls.visible = false;
}
