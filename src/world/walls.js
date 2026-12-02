// Static wall segments (arena barriers, cliff faces, obstacles, low walls). Hitting one never kills:
// the bike slides along it (glancing) or is turned along it (head-on) and loses some speed.

export const WALL_H = 3.2;     // perimeter barrier height above the deck (too tall to jump over)

export class WallSet {
  constructor() {
    this.segs = [];
    this.cell = 8;
    this.stamp = null;
    this.query = 1;
  }

  // kind: void (perimeter barrier), cliff (face below a higher surface), low (jumpable barrier), obstacle
  add(ax, az, bx, bz, y0, y1, kind) {
    if (Math.hypot(bx - ax, bz - az) < 0.05 || y1 - y0 < 0.05) return;
    this.segs.push({ ax, az, bx, bz, y0, y1, kind });
  }

  build(bounds) {
    const m = 40;
    this.minX = bounds.minX - m;
    this.minZ = bounds.minZ - m;
    this.nx = Math.max(1, Math.ceil((bounds.maxX - bounds.minX + 2 * m) / this.cell));
    this.nz = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ + 2 * m) / this.cell));
    this.cells = new Array(this.nx * this.nz);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
    this.stamp = new Uint32Array(this.segs.length + 1);
    this.segs.forEach((s, i) => {
      const x0 = this.cx(Math.min(s.ax, s.bx) - 1), x1 = this.cx(Math.max(s.ax, s.bx) + 1);
      const z0 = this.cz(Math.min(s.az, s.bz) - 1), z1 = this.cz(Math.max(s.az, s.bz) + 1);
      for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) this.cells[gz * this.nx + gx].push(i);
    });
  }

  cx(x) { const c = Math.floor((x - this.minX) / this.cell); return c < 0 ? 0 : c >= this.nx ? this.nx - 1 : c; }
  cz(z) { const c = Math.floor((z - this.minZ) / this.cell); return c < 0 ? 0 : c >= this.nz ? this.nz - 1 : c; }

  _next() {
    this.query = (this.query + 1) >>> 0;
    if (this.query === 0) { this.stamp.fill(0); this.query = 1; }
    return this.query;
  }

  // Visit candidate segments around an AABB.
  _each(x0, z0, x1, z1, fn) {
    const q = this._next();
    const gx0 = this.cx(Math.min(x0, x1)), gx1 = this.cx(Math.max(x0, x1));
    const gz0 = this.cz(Math.min(z0, z1)), gz1 = this.cz(Math.max(z0, z1));
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const c = this.cells[gz * this.nx + gx];
        for (let k = 0; k < c.length; k++) {
          const i = c[k];
          if (this.stamp[i] === q) continue;
          this.stamp[i] = q;
          if (fn(this.segs[i]) === true) return true;
        }
      }
    }
    return false;
  }

  // Does the path p0->p1 cross a wall for a body spanning [yLo, yHi]? (used by the bot AI)
  intersect(x0, z0, x1, z1, yLo, yHi) {
    if (!this.segs.length) return false;
    const rX = x1 - x0, rZ = z1 - z0;
    return this._each(x0, z0, x1, z1, (s) => {
      if (!(yLo < s.y1 && yHi > s.y0)) return false;
      const sX = s.bx - s.ax, sZ = s.bz - s.az;
      const den = rX * sZ - rZ * sX;
      if (den > -1e-9 && den < 1e-9) return false;
      const qx = s.ax - x0, qz = s.az - z0;
      const t = (qx * sZ - qz * sX) / den;
      const u = (qx * rZ - qz * rX) / den;
      return t >= 0 && t <= 1 && u >= 0 && u <= 1;
    });
  }

  // Resolve a bike against walls. Returns null, or { impact (0..1), x, y, z } for effects.
  collide(b) {
    if (!this.segs.length) return null;
    const yLo = b.y + 0.25, yHi = b.y + 1.2;
    const fx = Math.sin(b.h), fz = Math.cos(b.h);
    let best = null;
    // two probe circles: bike centre and front wheel
    for (const [ox, r] of [[0, 0.55], [0.95, 0.45]]) {
      const cx = b.x + fx * ox, cz = b.z + fz * ox;
      const pcx = b.px + Math.sin(b.ph) * ox, pcz = b.pz + Math.cos(b.ph) * ox;
      this._each(Math.min(cx, pcx) - r, Math.min(cz, pcz) - r, Math.max(cx, pcx) + r, Math.max(cz, pcz) + r, (s) => {
        if (!(yLo < s.y1 && yHi > s.y0)) return false;
        const sX = s.bx - s.ax, sZ = s.bz - s.az;
        const l2 = sX * sX + sZ * sZ;
        let t = ((cx - s.ax) * sX + (cz - s.az) * sZ) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = s.ax + sX * t, qz = s.az + sZ * t;
        let nx = cx - qx, nz = cz - qz;
        let d = Math.hypot(nx, nz);
        // swept test: did this probe cross the wall line during the step?
        const rX = cx - pcx, rZ = cz - pcz;
        const den = rX * sZ - rZ * sX;
        let crossed = false;
        if (den < -1e-9 || den > 1e-9) {
          const wx = s.ax - pcx, wz = s.az - pcz;
          const tt = (wx * sZ - wz * sX) / den, uu = (wx * rZ - wz * rX) / den;
          crossed = tt >= 0 && tt <= 1 && uu >= 0 && uu <= 1;
        }
        if (!crossed && d >= r) return false;
        // normal points to the side the bike came from
        let px = -sZ, pz = sX;
        const pl = Math.hypot(px, pz);
        px /= pl; pz /= pl;
        if ((pcx - qx) * px + (pcz - qz) * pz < 0) { px = -px; pz = -pz; }
        let pen;
        if (crossed) pen = r + Math.abs((cx - qx) * px + (cz - qz) * pz);
        else { nx /= d || 1; nz /= d || 1; px = nx; pz = nz; pen = r - d; }
        if (!best || pen > best.pen) best = { pen, nx: px, nz: pz, x: qx, z: qz, y0: s.y0, kind: s.kind };
        return false;
      });
    }
    if (!best) return null;
    // push out of the wall
    b.x += best.nx * (best.pen + 0.02);
    b.z += best.nz * (best.pen + 0.02);
    const dn = fx * best.nx + fz * best.nz;
    let impact = 0;
    if (best.kind === 'bumper' && dn < -0.02) {
      // pinball bumper: real reflection plus a kick, but never straight back into your own trail
      impact = Math.max(0.5, -dn);
      let rx = fx - 2 * dn * best.nx, rz = fz - 2 * dn * best.nz;
      if (-(rx * fx + rz * fz) > 0.55) {
        let tx = -best.nz, tz = best.nx;
        if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
        rx = tx * 0.8 + best.nx * 0.6; rz = tz * 0.8 + best.nz * 0.6;
      }
      b.h = Math.atan2(rx, rz);
      b.speed = Math.max(b.speed * 1.05, 40);
      b.steerSm = 0;
      return { impact, x: best.x, z: best.z, y: Math.max(b.y, best.y0), bumper: true };
    }
    if (dn < -0.02) {
      impact = -dn;
      // tangent direction closest to the current heading (or the way the rider is steering when head-on)
      let tx = -best.nz, tz = best.nx;
      let along = fx * tx + fz * tz;
      if (Math.abs(along) < 0.15) along = (b.steerSm || 0) <= 0 ? 1 : -1;
      if (along < 0) { tx = -tx; tz = -tz; }
      const away = 0.12 + impact * 0.2;
      const dx = tx + best.nx * away, dz = tz + best.nz * away;
      b.h = Math.atan2(dx, dz);
      b.speed *= 1 - impact * 0.5;
      b.steerSm *= 0.3;
    }
    return { impact, x: best.x, z: best.z, y: Math.max(b.y, best.y0) };
  }
}
