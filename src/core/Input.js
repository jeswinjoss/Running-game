/**
 * Unified keyboard + swipe input.
 * Emits semantic actions: left | right | up | down | start | pause | tap.
 */
export class Input {
  constructor(target) {
    this.target = target;
    this.listeners = new Map();
    this.touch = null;
    this.swipeThreshold = 28; // px

    this._onKey = this._onKey.bind(this);
    this._onTouchStart = this._onTouchStart.bind(this);
    this._onTouchMove = this._onTouchMove.bind(this);
    this._onTouchEnd = this._onTouchEnd.bind(this);

    window.addEventListener('keydown', this._onKey);
    target.addEventListener('touchstart', this._onTouchStart, { passive: false });
    target.addEventListener('touchmove', this._onTouchMove, { passive: false });
    target.addEventListener('touchend', this._onTouchEnd);
    target.addEventListener('touchcancel', this._onTouchEnd);
  }

  on(action, fn) {
    if (!this.listeners.has(action)) this.listeners.set(action, []);
    this.listeners.get(action).push(fn);
    return this;
  }

  emit(action) {
    const fns = this.listeners.get(action);
    if (fns) for (const fn of fns) fn();
  }

  _onKey(e) {
    if (e.repeat) return;
    const map = {
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      ArrowUp: 'up', KeyW: 'up',
      ArrowDown: 'down', KeyS: 'down',
      Space: 'start', Enter: 'start',
      Escape: 'pause', KeyP: 'pause',
    };
    const action = map[e.code];
    if (!action) return;
    e.preventDefault();
    this.emit(action);
  }

  _onTouchStart(e) {
    e.preventDefault();
    const t = e.changedTouches[0];
    this.touch = { id: t.identifier, x: t.clientX, y: t.clientY, fired: false };
    this.emit('tap');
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

  _onTouchEnd() { this.touch = null; }

  dispose() {
    window.removeEventListener('keydown', this._onKey);
    this.target.removeEventListener('touchstart', this._onTouchStart);
    this.target.removeEventListener('touchmove', this._onTouchMove);
    this.target.removeEventListener('touchend', this._onTouchEnd);
    this.target.removeEventListener('touchcancel', this._onTouchEnd);
    this.listeners.clear();
  }
}
