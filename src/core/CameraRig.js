import * as THREE from 'three';

/** Smooth third-person chase camera. */
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.offset = new THREE.Vector3(0, 4.4, 8);
    this.lookAhead = new THREE.Vector3(0, 1.6, -9);
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this._targetPos = new THREE.Vector3();
    this._targetLook = new THREE.Vector3();
    this.baseFov = 62;
    this.snap(0);
  }

  snap(playerX) {
    this.pos.set(playerX * 0.6, this.offset.y, this.offset.z);
    this.look.set(playerX * 0.4, this.lookAhead.y, this.lookAhead.z);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  update(dt, player, speedRatio = 1) {
    const k = 1 - Math.exp(-6 * dt);
    this._targetPos.set(player.position.x * 0.6, this.offset.y + player.height * 0.35, this.offset.z);
    this._targetLook.set(player.position.x * 0.4, this.lookAhead.y + player.height * 0.2, this.lookAhead.z);
    this.pos.lerp(this._targetPos, k);
    this.look.lerp(this._targetLook, k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);

    const fov = this.baseFov + (speedRatio - 1) * 8;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * k;
      this.camera.updateProjectionMatrix();
    }
  }
}
