/**
 * Unified keyboard + swipe input.
 * Emits semantic actions: left | right | up | down | tap | start | pause.
 * `tap` is a short touch / click that did not become a swipe (the vines use it to let go).
 * Touch input is only bound to the game canvas, so UI buttons keep working normally.
 */
export class Input {
  constructor(target) {
    this.target = target;
    this.listeners = new Map();
    this.touch = null;
    this.swipeThreshold = 26; // px
    this.touchHeld = false;   // a finger is down on the canvas
    this.keysHeld = new Set(); // jump keys currently down

    this._onKey = this._onKey.bind(this);
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this.pad = { x: 0, y: 0, btn: [] };   // gamepad edge-detection state

    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = () => { this.keysHeld.clear(); this.touchHeld = false; };
    window.addEventListener('keydown', this._onKey);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    target.addEventListener('touchstart', this._onTouchStart, { passive: false });
    target.addEventListener('touchmove', this._onTouchMove, { passive: false });
    target.addEventListener('touchend', this._onTouchEnd);
    target.addEventListener('touchcancel', this._onTouchEnd);
    // mouse / pen drag = swipe (fingers keep using the touch handlers above, so nothing fires twice)
    target.addEventListener('pointerdown', this._onPointerDown);
    target.addEventListener('pointermove', this._onPointerMove);
    target.addEventListener('pointerup', this._onPointerUp);
    target.addEventListener('pointercancel', this._onPointerUp);
  }

  on(action, fn) {
    if (!this.listeners.has(action)) this.listeners.set(action, []);
    this.listeners.get(action).push(fn);
    return this;
  }

  /** True while a finger is down or a jump key is held. The vines use it: hold to grab and swing, let go to fly. */
  get holding() { return this.touchHeld || this.keysHeld.size > 0; }

  emit(action) {
    const fns = this.listeners.get(action);
    if (fns) for (const fn of fns) fn();
  }

  _onKeyUp(e) {
    if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') this.keysHeld.delete(e.code);
  }

  _onKey(e) {
    if ((e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tg = e.target?.tagName;
      if (tg !== 'INPUT' && tg !== 'TEXTAREA' && tg !== 'BUTTON') this.keysHeld.add(e.code);
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const map = {
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      ArrowUp: 'up', KeyW: 'up', Space: 'up',
      ArrowDown: 'down', KeyS: 'down',
      Enter: 'start',
      Escape: 'pause', KeyP: 'pause',
    };
    const action = map[e.code];
    if (!action) return;
    // don't hijack Space/Enter while a UI button has focus (keyboard users of the menu)
    if ((e.code === 'Space' || e.code === 'Enter') && tag === 'BUTTON') return;
    e.preventDefault();
    this.emit(action);
  }

  _onTouchStart(e) {
    e.preventDefault();
    const t = e.changedTouches[0];
    this.touch = { id: t.identifier, x: t.clientX, y: t.clientY, fired: false, at: performance.now() };
    this.touchHeld = true;
  }

  _onTouchMove(e) {
    e.preventDefault();
    if (!this.touch || this.touch.fired) return;
    for (const t of e.changedTouches) {
      if (t.identifier !== this.touch.id) continue;
      const dx = t.clientX - this.touch.x;
      const dy = t.clientY - this.touch.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < this.swipeThreshold) return;
      this.touch.fired = true; // one action per swipe, fired as soon as it is recognised
      if (Math.abs(dx) > Math.abs(dy)) this.emit(dx > 0 ? 'right' : 'left');
      else this.emit(dy > 0 ? 'down' : 'up');
    }
  }

  _onTouchEnd(e) {
    if (!this.touch) return;
    // only the finger that started the swipe ends it (a second finger lifting must not cancel it)
    for (const t of e.changedTouches) {
      if (t.identifier !== this.touch.id) continue;
      const tap = e.type === 'touchend' && !this.touch.fired && performance.now() - this.touch.at < 260;
      this.touch = null; this.touchHeld = false;
      if (tap) this.emit('tap');
      return;
    }
  }

  _onPointerDown(e) {
    if (e.pointerType === 'touch' || e.button > 0) return;
    this.mouse = { id: e.pointerId, x: e.clientX, y: e.clientY, fired: false, at: performance.now() };
  }

  _onPointerMove(e) {
    const m = this.mouse;
    if (!m || m.fired || e.pointerId !== m.id) return;
    const dx = e.clientX - m.x, dy = e.clientY - m.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < this.swipeThreshold * 1.6) return;
    m.fired = true;
    if (Math.abs(dx) > Math.abs(dy)) this.emit(dx > 0 ? 'right' : 'left');
    else this.emit(dy > 0 ? 'down' : 'up');
  }

  _onPointerUp(e) {
    const m = this.mouse;
    if (!m || e.pointerId !== m.id) return;
    this.mouse = null;
    if (e.type === 'pointerup' && !m.fired && performance.now() - m.at < 260) this.emit('tap');
  }

  /** Gamepad: d-pad or left stick moves, A / Cross jumps, B / Circle slides, Start pauses. Call once per frame. */
  pollGamepad() {
    const pads = navigator.getGamepads?.();
    if (!pads) return;
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) return;
    const st = this.pad;
    const b = (i) => !!gp.buttons[i]?.pressed;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const x = b(14) || ax < -0.55 ? -1 : b(15) || ax > 0.55 ? 1 : 0;
    const y = b(12) || ay < -0.55 ? -1 : b(13) || ay > 0.55 ? 1 : 0;
    if (x !== st.x && x) this.emit(x < 0 ? 'left' : 'right');
    if (y !== st.y && y) this.emit(y < 0 ? 'up' : 'down');
    st.x = x; st.y = y;
    const edge = (i, action) => { const on = b(i); if (on && !st.btn[i]) this.emit(action); st.btn[i] = on; };
    edge(0, 'up'); edge(1, 'down'); edge(9, 'pause');
  }

  dispose() {
    window.removeEventListener('keydown', this._onKey);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this.target.removeEventListener('touchstart', this._onTouchStart);
    this.target.removeEventListener('touchmove', this._onTouchMove);
    this.target.removeEventListener('touchend', this._onTouchEnd);
    this.target.removeEventListener('touchcancel', this._onTouchEnd);
    this.target.removeEventListener('pointerdown', this._onPointerDown);
    this.target.removeEventListener('pointermove', this._onPointerMove);
    this.target.removeEventListener('pointerup', this._onPointerUp);
    this.target.removeEventListener('pointercancel', this._onPointerUp);
    this.listeners.clear();
  }
}
