import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/** Smooth third-person chase camera with screen-shake and a speed-driven FOV. */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.offset = new THREE.Vector3(0, 3.8, 6.4);      // a little higher, so the taller runner does not hide the track ahead
    this.lookAhead = new THREE.Vector3(0, 1.7, -9);
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this._targetPos = new THREE.Vector3();
    this._targetLook = new THREE.Vector3();
    this.baseFov = 62;
    this.trauma = 0;      // 0..1, shake strength (squared for a nicer falloff)
    this.yaw = 0;         // corner swing, eases back to 0
    this.fovKick = 0;     // extra degrees that decay back to 0
    this.time = 0;
    this.snap(0);
  }

  snap(playerX) {
    this.pos.set(playerX * 0.6, this.offset.y, this.offset.z);
    this.look.set(playerX * 0.4, this.lookAhead.y, this.lookAhead.z);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    this.trauma = 0;
    this.fovKick = 0;
    this.yaw = 0;
  }

  turn(dir) { this.yaw = dir * Math.PI / 2; }

  shake(amount = 0.5) { this.trauma = Math.min(1, this.trauma + amount); }
  kick(deg = 4) { this.fovKick = Math.min(10, this.fovKick + deg); }

  update(dt, player, speedRatio = 1) {
    this.time += dt;
    const k = 1 - Math.exp(-6 * dt);
    this._targetPos.set(player.position.x * 0.6, this.offset.y + Math.max(0, player.height) * 0.35, this.offset.z);
    this._targetLook.set(player.position.x * 0.4, this.lookAhead.y + Math.max(0, player.height) * 0.2, this.lookAhead.z);
    this.pos.lerp(this._targetPos, k);
    this.look.lerp(this._targetLook, k);
    this.camera.position.copy(this.pos);

    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = this.time * 38;
      this.camera.position.x += Math.sin(t * 1.3) * 0.45 * s;
      this.camera.position.y += Math.sin(t * 1.7 + 2) * 0.35 * s;
      this.trauma = Math.max(0, this.trauma - dt * 1.7);
    }
    this.camera.lookAt(this.look);
    if (this.yaw) {
      this.camera.position.applyAxisAngle(UP, this.yaw);
      this.camera.rotateOnWorldAxis(UP, this.yaw);
      this.yaw *= Math.exp(-9 * dt);
      if (Math.abs(this.yaw) < 0.002) this.yaw = 0;
    }

    this.fovKick *= Math.exp(-5 * dt);
    const fov = this.baseFov + (speedRatio - 1) * 8 + this.fovKick;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, k * 1.6);
      this.camera.updateProjectionMatrix();
    }
  }
}
