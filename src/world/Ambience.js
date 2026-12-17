import * as THREE from 'three';

/**
 * Atmosphere that makes every world feel alive. Everything here is GPU-driven and costs very few draw calls:
 *   drift     one Points object: falling leaves / pollen (jungle), rising sparkles (aurora), embers (kingdom)
 *   mist      four big translucent sheets that slide over the ground
 *   rain      one LineSegments object, only in the Lost Jungle, during random thunderstorms (with lightning)
 *   curtains  three shimmering aurora ribbons on the horizon (Aurora Realm)
 * No per-frame allocation. `update()` returns { storm, flash } so Environment can dim / flash the lights.
 */

const SPAN = 116;      // metres of track the drift field wraps around
const H = 9.5;         // height of the drift field

const WORLD_LOOK = [
  { drift: 0xc4ee78, mode: 0, size: 0.34, additive: false, mist: 0xe4f3e4, mistOpacity: 0.13 },
  { drift: 0xdcc4ff, mode: 1, size: 0.42, additive: true, mist: 0xd0b8ff, mistOpacity: 0.16 },
  { drift: 0xff9a40, mode: 2, size: 0.3, additive: true, mist: 0xdccdae, mistOpacity: 0.12 },
];

function mistTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 26; i++) {
    const px = Math.random() * 128, py = Math.random() * 128, r = 18 + Math.random() * 30;
    for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) {   // wrap around so the texture tiles
      const g = x.createRadialGradient(px + ox, py + oy, 0, px + ox, py + oy, r);
      g.addColorStop(0, `rgba(255,255,255,${0.16 + Math.random() * 0.14})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g;
      x.fillRect(0, 0, 128, 128);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Ambience {
  constructor(scene, { count = 150, rain = 280, mist = true } = {}) {
    this.scene = scene;
    this.world = 0;
    this.fxOn = true;
    this.time = 0;
    this.scroll = 0;
    this.night = 0;
    this.onThunder = null;   // () => void
    this.out = { storm: 0, flash: 0 };
    this._owned = [];
    this._pr = Math.min(window.devicePixelRatio || 1, 2);
    this._buildDrift(count);
    this._buildMist(mist);
    this._buildRain(rain);
    this._buildCurtains();
    this.reset();
    this.setWorld(0);
  }

  _own(x) { this._owned.push(x); return x; }

  /* ------------------------------ drift ------------------------------ */

  _buildDrift(n) {
    const pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 44;
      pos[i * 3 + 1] = Math.random() * H;
      pos[i * 3 + 2] = Math.random() * SPAN;
      seed[i] = Math.random();
    }
    const geo = this._own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 4, -50), 120);
    this.driftMat = this._own(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        uTime: { value: 0 }, uScroll: { value: 0 }, uScale: { value: 260 * this._pr },
        uSize: { value: 0.34 }, uMode: { value: 0 }, uColor: { value: new THREE.Color(0xc4ee78) },
      },
      vertexShader: `
        uniform float uTime, uScroll, uScale, uSize, uMode; attribute float aSeed; varying float vA;
        void main(){
          vec3 p = position;
          float z = mod(p.z + uScroll, ${SPAN.toFixed(1)}) - 110.0;
          float y;
          if (uMode < 0.5) {            // leaves tumble down, swaying
            y = mod(p.y - uTime * (0.7 + aSeed * 0.6), ${H.toFixed(1)});
            p.x += sin(uTime * (0.8 + aSeed) + aSeed * 20.0) * 1.3;
            z += cos(uTime * 0.7 + aSeed * 13.0) * 0.8;
          } else {                       // sparkles / embers float up
            y = mod(p.y + uTime * (uMode > 1.5 ? 1.6 : 0.55) * (0.6 + aSeed * 0.8), ${H.toFixed(1)});
            p.x += sin(uTime * 0.6 + aSeed * 30.0) * 0.9;
          }
          vec4 mv = modelViewMatrix * vec4(p.x, y, z, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = uSize * uScale * (0.6 + aSeed * 0.8) / max(d, 1.0);
          vA = smoothstep(115.0, 55.0, d) * smoothstep(0.0, 1.2, y) * smoothstep(${H.toFixed(1)}, ${(H - 1.5).toFixed(1)}, y) * smoothstep(0.5, 3.0, d);
        }`,
      fragmentShader: `
        uniform vec3 uColor; varying float vA;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a * 0.85);
        }`,
    }));
    this.drift = new THREE.Points(geo, this.driftMat);
    this.drift.frustumCulled = false;
    this.drift.renderOrder = 2;
    this.scene.add(this.drift);
  }

  /* ------------------------------ mist ------------------------------ */

  _buildMist(enabled) {
    this.mist = new THREE.Group();
    this.mist.visible = enabled;
    this._mistOn = enabled;
    this._mistBase = new THREE.Color(0xe4f3e4);
    this.mistTex = this._own(mistTexture());
    this.mistMat = this._own(new THREE.MeshBasicMaterial({
      map: this.mistTex, color: 0xe4f3e4, transparent: true, opacity: 0.13, depthWrite: false,
    }));
    const geo = this._own(new THREE.PlaneGeometry(70, 46));
    this.sheets = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(geo, this.mistMat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = i * 0.9;
      m.position.set((i % 2 ? 7 : -7), 0.35 + i * 0.4, 30 - i * 40);
      m.frustumCulled = false;
      m.renderOrder = 1;
      this.mist.add(m);
      this.sheets.push(m);
    }
    this.scene.add(this.mist);
  }

  /* ------------------------------ rain ------------------------------ */

  _buildRain(n) {
    const pos = new Float32Array(n * 6), end = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = (Math.random() - 0.5) * 32, y = Math.random() * 22, z = -50 + Math.random() * 58;
      pos.set([x, y, z, x, y, z], i * 6);
      end[i * 2] = 0; end[i * 2 + 1] = 1;
    }
    const geo = this._own(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 8, -20), 70);
    this.rainMat = this._own(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uColor: { value: new THREE.Color(0xb4cde6) } },
      vertexShader: `
        uniform float uTime, uI; attribute float aEnd; varying float vA;
        void main(){
          float y = mod(position.y - uTime * 26.0, 22.0) + aEnd * 0.95;
          vec4 mv = modelViewMatrix * vec4(position.x, y, position.z - aEnd * 0.35, 1.0);
          gl_Position = projectionMatrix * mv;
          vA = uI * mix(0.04, 0.5, aEnd) * smoothstep(70.0, 25.0, -mv.z);
        }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor, vA); }`,
    }));
    this.rain = new THREE.LineSegments(geo, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.rain.renderOrder = 4;
    this.scene.add(this.rain);
  }

  /* ------------------------------ aurora curtains ------------------------------ */

  _buildCurtains() {
    this.curtains = new THREE.Group();
    this.curtains.visible = false;
    this.curtainMat = this._own(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform float uTime; varying vec2 vUv;
        void main(){
          float b = sin(vUv.x * 26.0 + sin(vUv.x * 7.0 + uTime * 0.5) * 2.0 + uTime * 0.4) * 0.5 + 0.5;
          b = pow(b, 2.2);
          float v = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
          vec3 col = mix(vec3(0.2, 1.0, 0.7), vec3(0.8, 0.3, 1.0), clamp(vUv.y + 0.3 * sin(uTime * 0.3 + vUv.x * 3.0), 0.0, 1.0));
          gl_FragColor = vec4(col, b * v * 0.5);
        }`,
    }));
    const geo = this._own(new THREE.PlaneGeometry(130, 46));
    for (const [x, y, z, ry] of [[-70, 40, -150, 0.35], [0, 48, -168, 0], [75, 38, -150, -0.35]]) {
      const m = new THREE.Mesh(geo, this.curtainMat);
      m.position.set(x, y, z); m.rotation.y = ry; m.frustumCulled = false; m.renderOrder = 0;
      this.curtains.add(m);
    }
    this.scene.add(this.curtains);
  }

  /* ------------------------------ control ------------------------------ */

  /** New run: no storm yet, the first one comes after a calm start. */
  reset() {
    this.storm = { active: false, wait: 40 + Math.random() * 30, left: 0, bolt: 0, thunder: -1, I: 0 };
    this.flash = 0;
    this._flashRaw = 0;
    this.rainMat.uniforms.uI.value = 0;
    this.rain.visible = false;
  }

  setWorld(w) {
    this.world = w;
    const look = WORLD_LOOK[w];
    const u = this.driftMat.uniforms;
    u.uColor.value.set(look.drift);
    u.uMode.value = look.mode;
    u.uSize.value = look.size;
    this.driftMat.blending = look.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.mistMat.opacity = look.mistOpacity;
    this._mistBase.set(look.mist);
    this._applyNight();
    this.curtains.visible = this.fxOn && w === 1;
    if (w !== 0) { this.storm.active = false; this.storm.I = 0; this.rain.visible = false; }
  }

  setEffects(on) {
    this.fxOn = on;
    this.drift.visible = on;
    this.mist.visible = on && this._mistOn;
    this.curtains.visible = on && this.world === 1;
    if (!on) this.rain.visible = false;
  }

  setNight(n) {
    if (Math.abs(n - this.night) < 0.01) return;
    this.night = n;
    this._applyNight();
  }

  _applyNight() { this.mistMat.color.copy(this._mistBase).multiplyScalar(1 - 0.62 * this.night); }

  /** @returns { storm: 0..1, flash: 0..1 } */
  update(dt, travel) {
    this.time += dt;
    this.scroll = (this.scroll + travel) % SPAN;
    const u = this.driftMat.uniforms;
    u.uTime.value = this.time % 1000;
    u.uScroll.value = this.scroll;

    if (this.mist.visible) {
      this.mistTex.offset.x = (this.mistTex.offset.x + dt * 0.012) % 1;
      for (const m of this.sheets) {
        m.position.z += travel;
        if (m.position.z > 50) m.position.z -= 160;
      }
    }
    if (this.curtains.visible) this.curtainMat.uniforms.uTime.value = this.time % 1000;

    // thunderstorms: Lost Jungle only
    const s = this.storm;
    if (this.world === 0 && this.fxOn) {
      if (!s.active) {
        s.wait -= dt;
        if (s.wait <= 0) { s.active = true; s.left = 16 + Math.random() * 10; s.bolt = 2 + Math.random() * 3; }
      } else {
        s.left -= dt;
        s.bolt -= dt;
        if (s.bolt <= 0 && s.left > 2) { s.bolt = 3 + Math.random() * 5; this._flashRaw = 1; s.thunder = 0.35; }
        if (s.left <= 0) { s.active = false; s.wait = 50 + Math.random() * 40; }
      }
    } else if (s.active) { s.active = false; }
    s.I += ((s.active ? 1 : 0) - s.I) * (1 - Math.exp(-dt * 1.2));
    if (s.thunder >= 0) { s.thunder -= dt; if (s.thunder < 0) { s.thunder = -1; this.onThunder?.(); } }
    this._flashRaw = Math.max(0, this._flashRaw - dt * 3.2);
    this.flash = this._flashRaw > 0 ? this._flashRaw * (0.65 + 0.35 * Math.sin(this.time * 70)) : 0;

    const rainOn = s.I > 0.02 && this.fxOn;
    this.rain.visible = rainOn;
    if (rainOn) { this.rainMat.uniforms.uTime.value = this.time % 1000; this.rainMat.uniforms.uI.value = s.I; }
    this.out.storm = s.I; this.out.flash = this.flash;
    return this.out;   // reused object: no allocation per frame
  }

  dispose() {
    for (const o of [this.drift, this.mist, this.rain, this.curtains]) this.scene.remove(o);
    this._owned.forEach((o) => o.dispose());
  }
}
