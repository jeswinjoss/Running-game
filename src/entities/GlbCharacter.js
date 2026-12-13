import * as THREE from 'three';

/**
 * Explorer Jay: the game's only runner, a rigged glTF model with idle / walk / run / wave / jump clips.
 * The files load once (GlbCharacter.load()); every instance is a skeleton clone sharing geometry, material and textures.
 * An instance made before the load finishes attaches the model when it arrives (a plain capsule if it cannot be loaded).
 */
const MODEL_URL = `${import.meta.env.BASE_URL}models/jay.glb`;          // lobby: 70k triangles + textures
const MODEL_LO_URL = `${import.meta.env.BASE_URL}models/jay_lo.glb`;    // the run: 28k triangles, borrows the textures
const MODEL_SCALE = 1.45;        // 1.7 m model -> about 2.45 m in the game world

// what each game mode plays. hold: freeze the clip at that time (s). once: play through and stay on the last frame.
const MODES = {
  idle:  { clip: 'idle', speed: 1 },
  run:   { clip: 'run', speed: 1 },
  jump:  { clip: 'jump', speed: 1.6, once: true },
  wave:  { clip: 'wave', speed: 1 },
  cheer: { clip: 'jump', speed: 1.35, once: true },
  slide: { clip: 'run', speed: 0.35 },
  dead:  { clip: 'idle', speed: 0, hold: 0 },
};

// body tilt per mode: x = pitch (negative leans forward, positive back), y = lift (metres)
const TILT = {
  idle: [0, 0], wave: [0, 0], cheer: [0, 0], jump: [-0.12, 0],
  run: [-0.14, 0.05], slide: [1.12, 0.12], dead: [-1.35, 0.1],
};

const assets = { scene: null, lo: null, clips: null, promise: null, ready: false, progress: 0 };
const clamp = THREE.MathUtils.clamp;

/** Say on screen why the runner is a stand-in (phones have no console). */
async function reportModelError(err) {
  let why = String(err?.message || err);
  try { const r = await fetch(MODEL_URL, { cache: 'reload' }); why = `HTTP ${r.status}, ${r.headers.get('content-type')}. ${why}`; } catch { /* offline */ }
  const box = document.createElement('button');
  box.textContent = `Jay's model did not load (${MODEL_URL}): ${why.slice(0, 160)}. Tap to reload.`;
  box.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:99;padding:10px;border:0;border-radius:8px;background:#8a2018;color:#fff;font:13px sans-serif';
  box.onclick = () => location.reload();
  document.body.append(box);
}

export class GlbCharacter {
  static get ready() { return assets.ready; }
  /** 0..1 download / setup progress of the runner model (for the loading screen). */
  static get progress() { return assets.ready ? 1 : assets.progress; }

  /** Load (once) the model and its animations. Resolves to true when the model is usable. Never rejects. */
  static load() {
    if (assets.promise) return assets.promise;
    assets.promise = (async () => {
      try {
        const [{ GLTFLoader }, { clone }] = await Promise.all([
          import('three/examples/jsm/loaders/GLTFLoader.js'),
          import('three/examples/jsm/utils/SkeletonUtils.js'),
        ]);
        assets.clone = clone;
        // both files download at the same time (the light runner used to wait for the detailed one to finish)
        const part = [0, 0];
        const track = (k) => (e) => { if (e.total) { part[k] = e.loaded / e.total; assets.progress = Math.min(0.9, part[0] * 0.75 + part[1] * 0.15); } };
        const loPromise = new GLTFLoader().loadAsync(MODEL_LO_URL, track(1)).catch((err) => { console.warn('Light runner model not available, using the detailed one', err); return null; });
        // retry once on a fresh URL, so a broken copy cached by the browser or host cannot stick
        const gltf = await new GLTFLoader().loadAsync(MODEL_URL, track(0))
          .catch(() => new GLTFLoader().loadAsync(`${MODEL_URL}?retry=${Date.now()}`, track(0)));
        assets.progress = Math.max(assets.progress, 0.9);
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          o.receiveShadow = false;
          o.frustumCulled = false;          // skinned bounds are those of the bind pose
          const m = o.material;
          // the scene has no environment map, so a fully metallic material would render black: shade it as plain cloth / skin
          m.metalness = 0; m.metalnessMap = null;
          m.roughness = 0.85; m.roughnessMap = null;
          // a faint self-glow keeps the runner readable at night and in the dark worlds
          if (m.map) { m.map.anisotropy = 4; m.emissive.set(0xffffff); m.emissiveMap = m.map; m.emissiveIntensity = 0.16; }
          m.side = THREE.FrontSide;          // closed mesh: no need to shade the inside
          m.needsUpdate = true;
        });
        // the jump clip lifts the hips by ~0.4 m: the game's own jump physics already move the runner, so drop that track
        for (const clip of gltf.animations) {
          if (clip.name === 'jump') clip.tracks = clip.tracks.filter((t) => t.name !== 'hips.position');
        }
        // the idle clip sways the legs and hips by a few millimetres, which made the lobby runner look like he was floating:
        // hold the hips and both legs at the first frame (the spine, arms and head keep the gentle breathing)
        const idle = gltf.animations.find((c) => c.name === 'idle');
        if (idle) {
          for (const t of idle.tracks) {
            if (!/^(hips\.position|upperLeg\.|lowerLeg\.|foot\.)/.test(t.name)) continue;
            const n = t.getValueSize();
            for (let i = n; i < t.values.length; i++) t.values[i] = t.values[i % n];
          }
        }
        assets.scene = gltf.scene;
        assets.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
        // the light version: same skeleton and UVs, a quarter of the triangles. It borrows the detailed model's material
        // (so the textures exist once on the GPU). If it cannot be loaded the detailed one is used everywhere.
        const lo = await loPromise;
        if (lo) {
          let mat = null;
          gltf.scene.traverse((o) => { if (o.isMesh && !mat) mat = o.material; });
          lo.scene.traverse((o) => {
            if (!o.isMesh) return;
            o.material.dispose();
            o.material = mat;
            o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
          });
          assets.lo = lo.scene;
        }
        assets.ready = true;   // only now: runners made from here on get the light version
      } catch (err) {
        console.warn('Runner model could not be loaded, using the built-in runner', err);
        reportModelError(err);
      }
      return assets.ready;
    })();
    return assets.promise;
  }

  /** lod: 'hi' (lobby) or 'lo' (the run: cheaper to draw and to shadow). */
  constructor({ lod = 'hi' } = {}) {
    this.root = new THREE.Group();
    this.tilt = new THREE.Group();            // pitch / roll / lift of the whole body (slide, fall, lane lean)
    this.facing = new THREE.Group();          // the model faces +z; the game runs down -z
    this.facing.rotation.y = Math.PI;
    this.tilt.add(this.facing);
    this.root.add(this.tilt);
    this.lod = lod;
    this.model = null;
    this.mixer = null;

    // read by the lobby for its celebration sparkles
    this.m = { accent: { color: new THREE.Color(0x6ee0ff) } };

    this.mode = 'idle';
    this._applied = null;
    this.time = 0;
    this._pitch = 0; this._lift = 0; this._roll = 0;
    this.actions = {};
    this.weights = {};
    this._target = {};
    if (assets.ready) this._attach();
    else GlbCharacter.load().then((ok) => (ok ? this._attach() : this._placeholder()));
  }

  _attach() {
    if (this._disposed) return;
    this.model = assets.clone(this.lod === 'lo' && assets.lo ? assets.lo : assets.scene);
    this.facing.scale.setScalar(MODEL_SCALE);
    this.facing.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const [name, clip] of Object.entries(assets.clips)) {
      const a = this.mixer.clipAction(clip);
      a.play(); a.setEffectiveWeight(0);
      this.actions[name] = a; this.weights[name] = 0;
    }
    this._applied = null;
    this.snap();
  }

  _placeholder() {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.4, 4, 12), new THREE.MeshLambertMaterial({ color: 0xb89a6a }));
    mesh.position.y = 1.1;
    this.facing.add(mesh);
  }


  setMode(mode) {
    if (!MODES[mode]) mode = 'idle';
    if (mode === this.mode && this._applied === mode) return;
    this.mode = mode;
  }

  _enter(mode) {
    const cfg = MODES[mode];
    this._applied = mode;
    const a = this.actions[cfg.clip];
    if (!a) return;
    a.enabled = true;
    a.clampWhenFinished = !!cfg.once;
    a.setLoop(cfg.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    if (cfg.once || cfg.hold !== undefined) { a.reset(); a.play(); }
    if (cfg.hold !== undefined) a.time = cfg.hold;
    a.setEffectiveTimeScale(cfg.speed);
    this._target = { [cfg.clip]: 1 };
  }

  /** Jump straight to the current mode's pose (no blend): used for portraits. */
  snap() {
    if (!this.mixer) return;
    if (this._applied !== this.mode) this._enter(this.mode);
    for (const n in this.actions) { this.weights[n] = this._target[n] || 0; this.actions[n].setEffectiveWeight(this.weights[n]); }
    this.mixer.update(0.0001);
    this._pitch = TILT[this.mode][0]; this._lift = TILT[this.mode][1];
    this.tilt.rotation.set(this._pitch, 0, 0); this.tilt.position.y = this._lift;
  }

  update(dt, ctx = {}) {
    if (!this.mixer) return;
    this.time += dt;
    if (this._applied !== this.mode) this._enter(this.mode);
    const cfg = MODES[this.mode];
    if (this.mode === 'run') this.actions.run?.setEffectiveTimeScale(Math.sqrt(ctx.speed ?? 1));

    // crossfade by weight, quick for action modes, slower for idle
    const k = 1 - Math.exp(-(this.mode === 'idle' || this.mode === 'wave' ? 9 : 16) * dt);
    for (const n in this.actions) {
      const w = this.weights[n] += ((this._target[n] || 0) - this.weights[n]) * k;
      this.actions[n].setEffectiveWeight(w < 0.001 ? 0 : w);
    }
    this.mixer.update(dt);

    // body tilt: lean into the run (lifted a touch so the toes never dip below the floor), lie back for the slide, fall forward when crashed
    let [pitch, lift] = TILT[this.mode];
    if (this.mode === 'run') pitch -= Math.min(0.1, ((ctx.speed ?? 1) - 1) * 0.07);
    const roll = clamp(-(ctx.lateral ?? 0) * 0.035, -0.4, 0.4);
    const tk = 1 - Math.exp(-(this.mode === 'dead' ? 9 : 14) * dt);
    this._pitch += (pitch - this._pitch) * tk;
    this._lift += (lift - this._lift) * tk;
    this._roll += (roll - this._roll) * tk;
    this.tilt.rotation.set(this._pitch, 0, this._roll);
    this.tilt.position.y = this._lift;
    void cfg;
  }

  dispose() {
    this._disposed = true;
    this.mixer?.stopAllAction();
    this.mixer?.uncacheRoot(this.model);
    // geometry, materials and textures are shared by every clone and live as long as the page
  }
}
