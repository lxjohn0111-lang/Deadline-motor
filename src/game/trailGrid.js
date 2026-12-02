// Uniform spatial grid over every trail segment, rebuilt each physics step.
// Used by bike collision, near-miss detection and AI path probing.
import { TRAIL_HEIGHT } from '../entities/trail.js';

const MAX = 12000;

export class TrailGrid {
  constructor(bounds, cell = 6) {
    const margin = 60;
    this.minX = bounds.minX - margin;
    this.minZ = bounds.minZ - margin;
    this.cell = cell;
    this.nx = Math.ceil((bounds.maxX - bounds.minX + margin * 2) / cell);
    this.nz = Math.ceil((bounds.maxZ - bounds.minZ + margin * 2) / cell);
    this.cells = new Array(this.nx * this.nz);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
    this.dirty = [];
    this.ax = new Float32Array(MAX); this.az = new Float32Array(MAX);
    this.bx = new Float32Array(MAX); this.bz = new Float32Array(MAX);
    this.ay = new Float32Array(MAX); this.by = new Float32Array(MAX);
    this.owner = new Int16Array(MAX);
    this.dHead = new Float32Array(MAX);
    this.age = new Float32Array(MAX);
    this.stamp = new Uint32Array(MAX);
    this.query = 1;
    this.count = 0;
  }

  cx(x) { const c = Math.floor((x - this.minX) / this.cell); return c < 0 ? 0 : c >= this.nx ? this.nx - 1 : c; }
  cz(z) { const c = Math.floor((z - this.minZ) / this.cell); return c < 0 ? 0 : c >= this.nz ? this.nz - 1 : c; }

  rebuild(trails) {
    for (const i of this.dirty) this.cells[i].length = 0;
    this.dirty.length = 0;
    let n = 0;
    for (const tr of trails) {
      if (tr.fade < 0.6) continue; // dissolving trails are no longer solid
      const pts = tr.pts;
      const end = pts.length;
      if (end - tr.start < 2) continue;
      const headD = pts[end - 1].d;
      const id = tr.owner.id;
      for (let i = tr.start + 1; i < end && n < MAX; i++) {
        const b = pts[i];
        if (b.gap) continue;
        const a = pts[i - 1];
        this.ax[n] = a.x; this.az[n] = a.z; this.bx[n] = b.x; this.bz[n] = b.z;
        this.ay[n] = a.y; this.by[n] = b.y;
        this.owner[n] = id;
        this.dHead[n] = headD - b.d;
        const x0 = this.cx(Math.min(a.x, b.x)), x1 = this.cx(Math.max(a.x, b.x));
        const z0 = this.cz(Math.min(a.z, b.z)), z1 = this.cz(Math.max(a.z, b.z));
        for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
          const ci = gz * this.nx + gx;
          const c = this.cells[ci];
          if (c.length === 0) this.dirty.push(ci);
          c.push(n);
        }
        n++;
      }
    }
    this.count = n;
  }

  _next() {
    this.query = (this.query + 1) >>> 0;
    if (this.query === 0) { this.stamp.fill(0); this.query = 1; }
    return this.query;
  }

  // First trail crossing along p0->p1 for a body spanning [yLo, yHi].
  // Own trail segments closer than ignoreOwnDist to the head are skipped.
  // Returns segment index or -1. out.t = param along query, out.u = param along segment, out.owner.
  intersect(x0, z0, x1, z1, yLo, yHi, selfId, ignoreOwnDist, out, ignoreHeight = false) {
    const q = this._next();
    const gx0 = this.cx(Math.min(x0, x1)), gx1 = this.cx(Math.max(x0, x1));
    const gz0 = this.cz(Math.min(z0, z1)), gz1 = this.cz(Math.max(z0, z1));
    let best = -1, bestT = 2, bestU = 0;
    const rX = x1 - x0, rZ = z1 - z0;
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const c = this.cells[gz * this.nx + gx];
        for (let k = 0; k < c.length; k++) {
          const s = c[k];
          if (this.stamp[s] === q) continue;
          this.stamp[s] = q;
          if (this.owner[s] === selfId && this.dHead[s] < ignoreOwnDist) continue;
          const cxs = this.ax[s], czs = this.az[s];
          const sX = this.bx[s] - cxs, sZ = this.bz[s] - czs;
          const den = rX * sZ - rZ * sX;
          if (den > -1e-9 && den < 1e-9) continue;
          const qpX = cxs - x0, qpZ = czs - z0;
          const t = (qpX * sZ - qpZ * sX) / den;
          if (t < 0 || t > 1 || t >= bestT) continue;
          const u = (qpX * rZ - qpZ * rX) / den;
          if (u < 0 || u > 1) continue;
          if (!ignoreHeight) {
            const base = this.ay[s] + (this.by[s] - this.ay[s]) * u;
            if (!(yLo < base + TRAIL_HEIGHT && yHi > base)) continue;
          }
          best = s; bestT = t; bestU = u;
        }
      }
    }
    if (out && best >= 0) {
      out.t = bestT; out.u = bestU; out.owner = this.owner[best];
      out.x = x0 + rX * bestT; out.z = z0 + rZ * bestT;
      out.base = this.ay[best] + (this.by[best] - this.ay[best]) * bestU;
    }
    return best;
  }

  // Closest trail distance (2D) within radius r for a body spanning [yLo, yHi], excluding owner.
  nearest(x, z, r, yLo, yHi, excludeOwner, out) {
    const q = this._next();
    const gx0 = this.cx(x - r), gx1 = this.cx(x + r);
    const gz0 = this.cz(z - r), gz1 = this.cz(z + r);
    let bestD2 = r * r, best = -1;
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const c = this.cells[gz * this.nx + gx];
        for (let k = 0; k < c.length; k++) {
          const s = c[k];
          if (this.stamp[s] === q) continue;
          this.stamp[s] = q;
          if (this.owner[s] === excludeOwner) continue;
          const ax = this.ax[s], az = this.az[s];
          const abx = this.bx[s] - ax, abz = this.bz[s] - az;
          const l2 = abx * abx + abz * abz;
          let t = l2 > 1e-9 ? ((x - ax) * abx + (z - az) * abz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + abx * t, pz = az + abz * t;
          const d2 = (px - x) * (px - x) + (pz - z) * (pz - z);
          if (d2 >= bestD2) continue;
          const base = this.ay[s] + (this.by[s] - this.ay[s]) * t;
          if (!(yLo < base + TRAIL_HEIGHT && yHi > base)) continue;
          bestD2 = d2; best = s;
          if (out) { out.x = px; out.z = pz; out.owner = this.owner[s]; out.base = base; }
        }
      }
    }
    if (out) out.seg = best;
    return best >= 0 ? Math.sqrt(bestD2) : Infinity;
  }
}
