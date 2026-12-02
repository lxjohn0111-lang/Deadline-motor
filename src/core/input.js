// Unified input: keyboard, gamepad and on-screen touch controls.

const BLOCK_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab']);

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set(); // keys pressed this frame
    this.touch = { left: false, right: false, boost: false, jump: false, brake: false, steer: 0 };
    this.touchJumpEdge = false;
    this.gamepadIndex = -1;
    this.padPrev = [];
    this.padPressed = new Set();
    this.hasInteracted = false;
    this.lastDevice = 'keyboard';
    this.onFirstInteraction = [];
    this.enabled = true;

    window.addEventListener('keydown', (e) => {
      if (BLOCK_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      this.lastDevice = 'keyboard';
      this._interact();
    }, { passive: false });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('pointerdown', () => this._interact());
    window.addEventListener('touchstart', () => { this.lastDevice = 'touch'; this._interact(); }, { passive: true });
    window.addEventListener('gamepadconnected', (e) => { this.gamepadIndex = e.gamepad.index; });
    window.addEventListener('gamepaddisconnected', () => { this.gamepadIndex = -1; });
    // Stop page scrolling inside the CrazyGames iframe.
    window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  }

  _interact() {
    if (!this.hasInteracted) {
      this.hasInteracted = true;
      this.onFirstInteraction.forEach((f) => f());
    }
  }

  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(...codes) { return codes.some((c) => this.pressed.has(c)); }
  padHit(i) { return this.padPressed.has(i); }

  pollGamepad() {
    this.padPressed.clear();
    this.pad = null;
    if (this.noGamepad) return;
    let pads = [];
    try {
      pads = navigator.getGamepads ? navigator.getGamepads() || [] : [];
    } catch (_) {
      this.noGamepad = true; // blocked by the page's permissions policy
      return;
    }
    let gp = null;
    if (this.gamepadIndex >= 0) gp = pads[this.gamepadIndex];
    if (!gp) for (const p of pads) if (p) { gp = p; break; }
    if (!gp) return;
    this.pad = gp;
    gp.buttons.forEach((b, i) => {
      const was = this.padPrev[i] || false;
      if (b.pressed && !was) {
        this.padPressed.add(i);
        this.lastDevice = 'gamepad';
        this._interact();
      }
      this.padPrev[i] = b.pressed;
    });
    if (Math.abs(gp.axes[0] || 0) > 0.3) { this.lastDevice = 'gamepad'; this._interact(); }
  }

  // Steering / driving state for the local rider.
  driving() {
    let steer = 0;
    if (this.down('ArrowLeft', 'KeyA')) steer -= 1;
    if (this.down('ArrowRight', 'KeyD')) steer += 1;
    let boost = this.down('ArrowUp', 'KeyW', 'ShiftLeft', 'ShiftRight');
    let brake = this.down('ArrowDown', 'KeyS');
    let jump = this.hit('Space');
    let lookBack = this.down('KeyC', 'KeyQ');
    let analog = false;

    if (this.pad) {
      const ax = this.pad.axes[0] || 0;
      if (Math.abs(ax) > 0.15) { steer = Math.sign(ax) * Math.min(1, (Math.abs(ax) - 0.15) / 0.8); analog = true; }
      const b = this.pad.buttons;
      if ((b[7] && b[7].value > 0.3) || (b[5] && b[5].pressed) || (b[2] && b[2].pressed)) boost = true;
      if ((b[6] && b[6].value > 0.3) || (b[4] && b[4].pressed)) brake = true;
      if (this.padHit(0)) jump = true;
      if (b[1] && b[1].pressed) lookBack = true;
      if (b[14] && b[14].pressed) steer = -1;
      if (b[15] && b[15].pressed) steer = 1;
    }

    const t = this.touch;
    if (t.left || t.right) steer = (t.right ? 1 : 0) - (t.left ? 1 : 0);
    if (t.steer) { steer = t.steer; analog = true; }
    if (t.boost) boost = true;
    if (t.brake) brake = true;
    if (this.touchJumpEdge) { jump = true; }

    return { steer, boost, brake, jump, lookBack, analog };
  }

  pausePressed() {
    return this.hit('Escape', 'KeyP') || this.padHit(9);
  }

  anySteerActivity() {
    return this.down('ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD', 'ArrowUp', 'KeyW', 'ShiftLeft', 'ArrowDown', 'KeyS', 'Space')
      || this.touch.left || this.touch.right || this.touch.boost || this.touch.jump || !!this.touch.steer
      || (this.pad && (Math.abs(this.pad.axes[0] || 0) > 0.3 || this.pad.buttons.some((b) => b.pressed)));
  }

  endFrame() {
    this.pressed.clear();
    this.touchJumpEdge = false;
  }
}
