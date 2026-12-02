// Builds an arena from a map definition and answers physics queries (ground height, walls, pads).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { THEMES } from './maps.js';
import { WallSet, WALL_H } from './walls.js';
import { makeFloorMaterial } from '../graphics/reflection.js';
import { floorDetail, chevronTexture, softDotTexture } from '../graphics/textures.js';
import { lookMaterials, facadeTextures, cerealTexture, stripeTexture, backboxTexture } from '../graphics/looks.js';
import { clamp, seeded } from '../core/utils.js';

const STEP_UP = 0.9;      // max height a bike snaps up onto
const SLAB = 1.8;         // default slab thickness of decks

function toLocal(s, x, z) {
  const dx = x - s.cx, dz = z - s.cz;
  const r = s.rot || 0;
  const c = Math.cos(r), sn = Math.sin(r);
  return [dx * c - dz * sn, dx * sn + dz * c];
}
function toWorld(cx, cz, rot, lx, lz) {
  const c = Math.cos(rot), sn = Math.sin(rot);
  return [cx + lx * c + lz * sn, cz - lx * sn + lz * c];
}

export class Arena {
  constructor(def, ctx) {
    this.def = def;
    this.theme = THEMES[def.theme];
    this.ctx = ctx; // { renderer, scene, reflection, zoneUniforms, quality }
    this.surfaces = def.surfaces.map((s) => ({ ...s }));
    this.obstacles = (def.obstacles || []).map((o) => ({ ...o }));
    this.gravity = def.gravity || 1;
    this.group = new THREE.Group();
    this.group.name = 'arena';
    this.reflectiveMeshes = [];
    this.animated = [];
    this.disposables = [];

    for (const s of this.surfaces) {
      if (s.type === 'ramp') { s.base = Math.min(s.y0, s.y1); s.top = Math.max(s.y0, s.y1); }
      if (s.type === 'mound') { s.base = s.base || 0; s.topY = s.base + s.h; }
    }

    // Bounds & collapse zone
    let maxR = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of this.surfaces) {
      const ext = this._extent(s);
      minX = Math.min(minX, ext[0]); maxX = Math.max(maxX, ext[1]);
      minZ = Math.min(minZ, ext[2]); maxZ = Math.max(maxZ, ext[3]);
    }
    for (const [x, z] of [[minX, minZ], [maxX, minZ], [minX, maxZ], [maxX, maxZ]]) maxR = Math.max(maxR, Math.hypot(x, z));
    this.bounds = { minX, maxX, minZ, maxZ };
    this.radius = maxR;
    this.zoneStart = Math.min(maxR, Math.max(maxX - minX, maxZ - minZ) * 0.62);
    this.lowest = Math.min(...this.surfaces.map((s) => (s.type === 'ramp' || s.type === 'mound' ? s.base : s.y)));

    // Trail length grows with the arena size so big maps stay dangerous.
    const k = clamp((def.size || 220) / 220, 1, 1.6);
    this.trail = { start: 70 * k, grow: 3 * k, max: 240 * k };

    // Pads (boost strips & launch pads) sit on the highest surface below their spot.
    this.pads = (def.pads || []).map((p) => ({
      ...p, w: p.w || 7, l: p.l || 9,
      y: this.groundAt(p.x, p.z, p.y !== undefined ? p.y + 0.5 : 100) ?? 0,
    }));

    this.walls = new WallSet();
    this.barriers = []; // visual perimeter barrier runs
    this._generateWalls();
    this.walls.build(this.bounds);
  }

  _extent(s) {
    if (s.type === 'circle' || s.type === 'ring') {
      const r = s.type === 'circle' ? s.r : s.r1;
      return [s.cx - r, s.cx + r, s.cz - r, s.cz + r];
    }
    const w = s.w, d = s.type === 'rect' ? s.d : s.len;
    const r = Math.hypot(w, d) / 2;
    return [s.cx - r, s.cx + r, s.cz - r, s.cz + r];
  }

  // Height of surface s at (x,z) or null if outside its footprint.
  surfaceHeight(s, x, z) {
    switch (s.type) {
      case 'rect': {
        const [lx, lz] = toLocal(s, x, z);
        return Math.abs(lx) <= s.w / 2 && Math.abs(lz) <= s.d / 2 ? s.y : null;
      }
      case 'circle': {
        const dx = x - s.cx, dz = z - s.cz;
        return dx * dx + dz * dz <= s.r * s.r ? s.y : null;
      }
      case 'ring': {
        const dx = x - s.cx, dz = z - s.cz;
        const d2 = dx * dx + dz * dz;
        return d2 <= s.r1 * s.r1 && d2 >= s.r0 * s.r0 ? s.y : null;
      }
      case 'ramp': {
        const [lx, lz] = toLocal(s, x, z);
        if (Math.abs(lx) > s.w / 2 || Math.abs(lz) > s.len / 2) return null;
        const t = (lz + s.len / 2) / s.len;
        return s.y0 + (s.y1 - s.y0) * t;
      }
      case 'mound': {
        const [lx, lz] = toLocal(s, x, z);
        if (Math.abs(lx) > s.w / 2 || Math.abs(lz) > s.len / 2) return null;
        const a = (s.len - s.top) / 2;
        const along = Math.abs(lz) - s.top / 2;
        const fz = along <= 0 ? 1 : clamp(1 - along / a, 0, 1);
        const fx = clamp((s.w / 2 - Math.abs(lx)) / 1.6, 0, 1);
        const sx = fx * fx * (3 - 2 * fx);
        return s.base + s.h * fz * sx;
      }
      default: return null;
    }
  }

  surfaceThickness(s) {
    if (s.type === 'ramp') return s.top - s.base + 0.01;
    if (s.type === 'mound') return s.h + 0.01;
    return s.thick || SLAB;
  }

  // Highest surface at (x,z) that is not above refY + step tolerance. null => void.
  groundAt(x, z, refY) {
    let best = null;
    const lim = refY + STEP_UP;
    for (let i = 0; i < this.surfaces.length; i++) {
      const h = this.surfaceHeight(this.surfaces[i], x, z);
      if (h !== null && h <= lim && (best === null || h > best)) best = h;
    }
    return best;
  }

  // Wall check at a point (kept for spawn/garage placement and simple queries).
  solidAt(x, z, y) {
    return this.walls.intersect(x - 0.4, z, x + 0.4, z, y + 0.2, y + 1.3) || this.walls.intersect(x, z - 0.4, x, z + 0.4, y + 0.2, y + 1.3)
      ? 'wall' : null;
  }

  padAt(x, z, y) {
    for (const p of this.pads) {
      if (Math.abs(y - p.y) > 0.7) continue;
      const [lx, lz] = toLocal({ cx: p.x, cz: p.z, rot: p.rot }, x, z);
      if (Math.abs(lx) <= p.w / 2 && Math.abs(lz) <= p.l / 2) return p;
    }
    return null;
  }

  // ---------- Wall generation ----------
  _outlines(s) {
    const rectPts = (cx, cz, w, d, rot) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
      .map(([lx, lz]) => toWorld(cx, cz, rot, lx, lz));
    const circlePts = (cx, cz, r, n) => Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
    });
    switch (s.type) {
      case 'rect': return [rectPts(s.cx, s.cz, s.w, s.d, s.rot || 0)];
      case 'ramp': return [rectPts(s.cx, s.cz, s.w, s.len, s.rot || 0)];
      case 'circle': return [circlePts(s.cx, s.cz, s.r, 64)];
      case 'ring': return [circlePts(s.cx, s.cz, s.r1, 128), circlePts(s.cx, s.cz, s.r0, 48)];
      default: return [];
    }
  }

  _generateWalls() {
    const STEP = 2.5;
    const open = this.def.noWalls || [];
    const inOpen = (x, z) => open.some((o) => (x - o.x) ** 2 + (z - o.z) ** 2 < o.r * o.r);
    for (const s of this.surfaces) {
      if (s.type === 'mound') continue;
      const thick = this.surfaceThickness(s);
      for (const poly of this._outlines(s)) {
        const n = poly.length;
        for (let i = 0; i < n; i++) {
          const [ax, az] = poly[i];
          const [bx, bz] = poly[(i + 1) % n];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.01) continue;
          const ex = (bx - ax) / len, ez = (bz - az) / len;
          let nx = ez, nz = -ex;
          const mx = (ax + bx) / 2, mz = (az + bz) / 2;
          if (this.surfaceHeight(s, mx + nx * 0.3, mz + nz * 0.3) !== null) { nx = -nx; nz = -nz; }
          const chunks = Math.max(1, Math.ceil(len / STEP));
          let run = null;
          const flush = () => {
            if (!run) return;
            this.walls.add(run.ax, run.az, run.bx, run.bz, run.y0, run.y1, run.kind);
            if (run.kind === 'void') this.barriers.push({ ...run, nx, nz });
            run = null;
          };
          for (let k = 0; k < chunks; k++) {
            const x0 = ax + (bx - ax) * (k / chunks), z0 = az + (bz - az) * (k / chunks);
            const x1 = ax + (bx - ax) * ((k + 1) / chunks), z1 = az + (bz - az) * ((k + 1) / chunks);
            const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
            const hin = this.surfaceHeight(s, cx - nx * 0.4, cz - nz * 0.4) ?? (s.y ?? s.base ?? 0);
            const go = this.groundAt(cx + nx * 1.0, cz + nz * 1.0, hin + 0.4);
            let kind = null, y0 = 0, y1 = 0;
            if (go !== null && go > hin - 0.9) kind = null; // connected to a neighbour surface
            else if (go !== null) {
              kind = 'cliff'; y0 = Math.max(go, hin - thick); y1 = hin;
              if (y1 - y0 < 0.3) kind = null;
            } else if (!inOpen(cx, cz)) {
              kind = 'void'; y0 = hin - thick; y1 = hin + 60; // force field: visible 3.2 m, blocks flights too
            }
            if (run && kind === run.kind && Math.abs(y0 - run.y0) < 0.05 && Math.abs(y1 - run.y1) < 0.05) {
              run.bx = x1; run.bz = z1;
            } else {
              flush();
              if (kind) run = { kind, y0, y1, ax: x0, az: z0, bx: x1, bz: z1 };
            }
          }
          flush();
        }
      }
    }
    // obstacles: box edges
    for (const o of this.obstacles) {
      const kind = o.style === 'bumper' || o.style === 'sling' ? 'bumper' : 'obstacle';
      const pts = o.r
        ? Array.from({ length: 12 }, (_, i) => [o.x + Math.sin((i / 12) * Math.PI * 2) * o.r, o.z + Math.cos((i / 12) * Math.PI * 2) * o.r])
        : [[-o.w / 2, -o.d / 2], [o.w / 2, -o.d / 2], [o.w / 2, o.d / 2], [-o.w / 2, o.d / 2]].map(([lx, lz]) => toWorld(o.x, o.z, o.rot || 0, lx, lz));
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        this.walls.add(a[0], a[1], b[0], b[1], o.y || 0, (o.y || 0) + o.h, kind);
      }
    }
    // low barriers
    this.lowWalls = (this.def.walls || []).map((w) => {
      const y = this.groundAt((w.x1 + w.x2) / 2, (w.z1 + w.z2) / 2, (w.y || 0) + 0.5) ?? 0;
      this.walls.add(w.x1, w.z1, w.x2, w.z2, y, y + w.h, 'low');
      return { ...w, y };
    });
  }

  // ---------- Mesh construction ----------
  build() {
    const t = this.theme;
    const detail = floorDetail(512, 7);
    const { reflection, zoneUniforms } = this.ctx;
    const reflOn = this.ctx.quality.reflections;

    this.floorMatRefl = makeFloorMaterial(t, this.def.marks, detail, reflOn ? reflection : null, zoneUniforms, { reflective: reflOn });
    this.floorMat = makeFloorMaterial(t, this.def.marks, detail, null, zoneUniforms, { reflective: false });
    this.sideMat = new THREE.MeshStandardMaterial({ color: t.side, roughness: 0.55, metalness: 0.45, envMapIntensity: 0.9 });
    this.underMat = new THREE.MeshStandardMaterial({ color: t.under, roughness: 0.7, metalness: 0.4 });
    this.edgeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(t.edge).multiplyScalar(1.15) });
    this.edgeMat.side = THREE.DoubleSide;
    const chev = chevronTexture();
    this.rampMat = new THREE.MeshStandardMaterial({
      color: 0x24262c, roughness: 0.55, metalness: 0.35, emissive: new THREE.Color(t.edge), emissiveIntensity: 0.45, emissiveMap: chev,
      envMapIntensity: 0.8,
    });
    this.disposables.push(this.floorMatRefl, this.floorMat, this.sideMat, this.underMat, this.edgeMat, this.rampMat);

    for (const s of this.surfaces) {
      if (s.type === 'rect' || s.type === 'circle' || s.type === 'ring') this._buildSlab(s);
      else if (s.type === 'ramp') this._heightMesh(s, 2, 8);
      else if (s.type === 'mound') this._heightMesh(s, 10, 16);
    }
    this._buildObstacles();
    this._buildBarriers();
    this._buildLowWalls();
    this._buildPads();
    this._buildProps();
    this._buildSupports();
    return this.group;
  }

  _shapeFor(s) {
    const shape = new THREE.Shape();
    if (s.type === 'rect') {
      const pts = this._outlines(s)[0];
      shape.moveTo(pts[0][0], -pts[0][1]);
      for (let i = 1; i < 4; i++) shape.lineTo(pts[i][0], -pts[i][1]);
      shape.closePath();
    } else if (s.type === 'circle') {
      shape.absarc(s.cx, -s.cz, s.r, 0, Math.PI * 2, false);
    } else if (s.type === 'ring') {
      shape.absarc(s.cx, -s.cz, s.r1, 0, Math.PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(s.cx, -s.cz, s.r0, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }
    return shape;
  }

  _buildSlab(s) {
    if (s.look) { this._buildLookSlab(s); return; }
    const shape = this._shapeFor(s);
    const curveSegs = s.type === 'rect' ? 1 : 96;
    const top = new THREE.ShapeGeometry(shape, curveSegs);
    top.rotateX(-Math.PI / 2);
    top.translate(0, s.y, 0);
    const reflective = Math.abs(s.y) < 0.01 && this.ctx.quality.reflections;
    const topMesh = new THREE.Mesh(top, reflective ? this.floorMatRefl : this.floorMat);
    topMesh.receiveShadow = true;
    this.group.add(topMesh);
    if (reflective) this.reflectiveMeshes.push(topMesh);
    const thick = s.thick || SLAB;
    const body = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: curveSegs });
    body.rotateX(-Math.PI / 2);
    body.translate(0, s.y - thick - 0.01, 0);
    const bodyMesh = new THREE.Mesh(body, [this.underMat, this.sideMat]);
    bodyMesh.castShadow = s.y > 0.5;
    bodyMesh.receiveShadow = true;
    this.group.add(bodyMesh);
    this.disposables.push(top, body);
    // one thin, dim light line just under the deck edge
    const outlines = [[shape.getPoints(curveSegs === 1 ? 1 : 96), 1]];
    for (const h of shape.holes) outlines.push([h.getPoints(96), -1]);
    if (this.theme.edgeGlow === false) return;
    for (const [ol, dir] of outlines) {
      const pts = ol.map((p) => new THREE.Vector2(p.x, -p.y));
      this._edgeStrip(pts, s.y, 0.07, -0.12, this.edgeMat, 0.015 * dir);
    }
  }

  // Slab with its own look (paper, book, laptop, plate, sidewalk...): object-mapped top + plain sides.
  _buildLookSlab(s) {
    const L = lookMaterials(s.look, s);
    const thick = s.thick || SLAB;
    let top, body;
    if (s.type === 'rect') {
      top = new THREE.PlaneGeometry(s.w, s.d);
      top.rotateX(-Math.PI / 2);
      if (L.uv === 'world') {
        const uv = top.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s.w, uv.getY(i) * s.d);
      }
      top.rotateY(s.rot || 0);
      top.translate(s.cx, s.y + 0.005, s.cz);
      body = new THREE.BoxGeometry(s.w, thick, s.d);
      body.rotateY(s.rot || 0);
      body.translate(s.cx, s.y - thick / 2, s.cz);
    } else {
      const r = s.type === 'circle' ? s.r : s.r1;
      top = new THREE.CircleGeometry(r, 64);
      top.rotateX(-Math.PI / 2);
      top.translate(s.cx, s.y + 0.005, s.cz);
      body = new THREE.CylinderGeometry(r, r * 0.92, thick, 64);
      body.translate(s.cx, s.y - thick / 2, s.cz);
    }
    const tm = new THREE.Mesh(top, L.top);
    tm.receiveShadow = true;
    const bm = new THREE.Mesh(body, L.side);
    bm.castShadow = s.y > 0.3;
    bm.receiveShadow = true;
    this.group.add(tm, bm);
    this.disposables.push(top, body);
  }

  // Vertical ribbon following a closed outline.
  _edgeStrip(pts, y, height, yOffset, mat, outward = 0.015) {
    const n = pts.length;
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p.x; cz += p.y; }
    cx /= n; cz /= n;
    const pos = [];
    const idx = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
      let nx = next.y - prev.y, nz = -(next.x - prev.x);
      const len = Math.hypot(nx, nz) || 1;
      nx /= len; nz /= len;
      if ((p.x - cx) * nx + (p.y - cz) * nz < 0) { nx = -nx; nz = -nz; }
      const x = p.x + nx * outward, z = p.y + nz * outward;
      pos.push(x, y + yOffset, z, x, y + yOffset - height, z);
      const a = i * 2, b = ((i + 1) % n) * 2;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    this.group.add(new THREE.Mesh(g, mat));
    this.disposables.push(g);
  }

  // Heightfield mesh used for ramps and mounds (in local surface space).
  _heightMesh(s, segX, segZ) {
    const w = s.w, L = s.len;
    const verts = [];
    const uvs = [];
    const idx = [];
    const rot = s.rot || 0;
    for (let j = 0; j <= segZ; j++) {
      for (let i = 0; i <= segX; i++) {
        const lx = -w / 2 + (i / segX) * w;
        const lz = -L / 2 + (j / segZ) * L;
        const [x, z] = toWorld(s.cx, s.cz, rot, lx * 0.999, lz * 0.999);
        const h = this.surfaceHeight(s, x, z) ?? s.base;
        verts.push(x, h + 0.01, z);
        uvs.push(i / segX, (lz + L / 2) / 10);
      }
    }
    for (let j = 0; j < segZ; j++) for (let i = 0; i < segX; i++) {
      const a = j * (segX + 1) + i, b = a + 1, d = a + segX + 1, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const lookMat = s.look ? lookMaterials(s.look, s) : null;
    const top = new THREE.Mesh(g, lookMat ? lookMat.top : this.theme.rampColor ? this._plainRampMat() : this.rampMat);
    top.receiveShadow = true;
    top.castShadow = true;
    this.group.add(top);
    const skirt = [];
    const sIdx = [];
    const edge = (list) => {
      const start = skirt.length / 3;
      for (const [i, j] of list) {
        const k = (j * (segX + 1) + i) * 3;
        skirt.push(verts[k], verts[k + 1], verts[k + 2], verts[k], s.base - 0.02, verts[k + 2]);
      }
      for (let q = 0; q < list.length - 1; q++) {
        const a = start + q * 2;
        sIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
      }
    };
    const l1 = [], l2 = [], l3 = [], l4 = [];
    for (let i = 0; i <= segX; i++) { l1.push([i, 0]); l2.push([i, segZ]); }
    for (let j = 0; j <= segZ; j++) { l3.push([0, j]); l4.push([segX, j]); }
    edge(l1); edge(l2); edge(l3); edge(l4);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3));
    sg.setIndex(sIdx);
    sg.computeVertexNormals();
    if (!this.skirtMat) {
      this.skirtMat = this.sideMat.clone();
      this.skirtMat.side = THREE.DoubleSide;
      this.disposables.push(this.skirtMat);
    }
    const sm = new THREE.Mesh(sg, this.skirtMat);
    sm.castShadow = true;
    this.group.add(sm);
    this.disposables.push(g, sg);
    if (s.look || this.theme.edgeGlow === false) return;
    // thin side rails
    for (const sign of [1, -1]) {
      const pts = [];
      for (let j = 0; j <= segZ; j++) {
        const k = (j * (segX + 1) + (sign > 0 ? segX : 0)) * 3;
        pts.push(new THREE.Vector3(verts[k], verts[k + 1] + 0.04, verts[k + 2]));
      }
      const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segZ * 2, 0.04, 4, false);
      this.group.add(new THREE.Mesh(tg, this.edgeMat));
      this.disposables.push(tg);
    }
  }

  _plainRampMat() {
    if (!this.plainRamp) {
      this.plainRamp = new THREE.MeshStandardMaterial({ color: this.theme.rampColor, roughness: 0.6, metalness: 0.2 });
      this.disposables.push(this.plainRamp);
    }
    return this.plainRamp;
  }

  // ---------- Obstacles by style ----------
  _buildObstacles() {
    const t = this.theme;
    const rnd = seeded(this.def.id.length * 131 + 7);
    const mats = {};
    const mat = (key, make) => {
      if (!mats[key]) { mats[key] = make(); this.disposables.push(mats[key]); }
      return mats[key];
    };
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const crateColors = [0x7a2a20, 0x1f4a7a, 0x2a5e38, 0x5a5a60, 0x9a6420, 0x6a2a5a];
    const carColors = [0x8a1a1a, 0x1a3a7a, 0xd0d0d0, 0x1a1a1e, 0x5a6a2a, 0xc89a2a, 0x3a6a8a];
    this.bumpers = [];
    for (const o of this.obstacles) {
      const y = o.y || 0;
      const style = o.style || 'block';
      const g = new THREE.Group();
      const add = (geometry, material, cast = true) => {
        this.disposables.push(geometry);
        const m = new THREE.Mesh(geometry, material);
        m.castShadow = cast;
        m.receiveShadow = true;
        g.add(m);
        return m;
      };
      if (style === 'rock' || style === 'ice') {
        const ico = new THREE.IcosahedronGeometry(1, 1);
        const p = ico.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const k = 0.8 + rnd() * 0.35;
          p.setXYZ(i, p.getX(i) * k, p.getY(i) * (0.85 + rnd() * 0.25), p.getZ(i) * k);
        }
        ico.computeVertexNormals();
        ico.scale(o.w * 0.62, o.h / 2, o.d * 0.62);
        ico.translate(0, o.h / 2 - 0.2, 0);
        add(ico, style === 'rock'
          ? mat('rock', () => std({ color: new THREE.Color(t.side).multiplyScalar(1.25), roughness: 0.95, flatShading: true }))
          : mat('ice', () => new THREE.MeshPhysicalMaterial({ color: 0x8fc8e8, roughness: 0.12, clearcoat: 1, flatShading: true, emissive: 0x0a2a44, emissiveIntensity: 0.6 })));
      } else if (style === 'container') {
        const c = crateColors[Math.floor(rnd() * crateColors.length)];
        add(new THREE.BoxGeometry(o.w, o.h, o.d).translate(0, o.h / 2, 0), mat('crate' + c, () => std({ color: c, roughness: 0.6, metalness: 0.5, map: corrugatedTexture() })));
        add(new THREE.BoxGeometry(o.w + 0.04, 0.12, o.d + 0.04).translate(0, o.h - 0.1, 0), mat('crateBand', () => std({ color: 0x1a1a1a, roughness: 0.5, metalness: 0.6 })));
      } else if (style === 'ac') {
        add(new THREE.BoxGeometry(o.w, o.h, o.d).translate(0, o.h / 2, 0), mat('ac', () => std({ color: 0x5a5e66, roughness: 0.5, metalness: 0.7 })));
        add(new THREE.CylinderGeometry(Math.min(o.w, o.d) * 0.32, Math.min(o.w, o.d) * 0.32, 0.06, 20).translate(0, o.h + 0.03, 0), mat('fan', () => std({ color: 0x15171a, roughness: 0.8 })));
      } else if (style === 'building') {
        const box = new THREE.BoxGeometry(o.w, o.h, o.d);
        worldUV(box, o.w, o.h, o.d, 16);
        box.translate(0, o.h / 2, 0);
        const ft = facadeTextures();
        add(box, mat('facade', () => std({ map: ft.map, emissiveMap: ft.emissive, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.55, metalness: 0.35 })));
        const cap = mat('roofcap', () => std({ color: 0x3a3c42, roughness: 0.7 }));
        add(new THREE.BoxGeometry(o.w + 0.6, 0.8, o.d + 0.6).translate(0, o.h + 0.4, 0), cap);
        add(new THREE.BoxGeometry(o.w * 0.3, 3, o.d * 0.3).translate(o.w * 0.15, o.h + 2.3, -o.d * 0.1), cap);
        add(new THREE.BoxGeometry(o.w + 0.3, 4, o.d + 0.3).translate(0, 2, 0), mat('lobby', () => std({ color: 0x1c2026, roughness: 0.2, metalness: 0.6, emissive: 0xffd8a0, emissiveIntensity: 0.18 })));
      } else if (style === 'car') {
        const c = carColors[Math.floor(rnd() * carColors.length)];
        const paint = mat('car' + c, () => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.3, metalness: 0.6, clearcoat: 1 }));
        add(new THREE.BoxGeometry(o.w, o.h * 0.5, o.d).translate(0, o.h * 0.42, 0), paint);
        add(new THREE.BoxGeometry(o.w * 0.86, o.h * 0.42, o.d * 0.55).translate(0, o.h * 0.86, -o.d * 0.05), mat('carglass', () => std({ color: 0x14181e, roughness: 0.1, metalness: 0.8 })));
        for (const [wx, wz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const w = add(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14).rotateZ(Math.PI / 2), mat('tire', () => std({ color: 0x111111, roughness: 0.9 })));
          w.position.set(wx * o.w * 0.46, 0.34, wz * o.d * 0.32);
        }
        add(new THREE.BoxGeometry(o.w * 0.8, 0.12, 0.05).translate(0, o.h * 0.5, o.d / 2 + 0.01), mat('headl', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.3) })), false);
        add(new THREE.BoxGeometry(o.w * 0.8, 0.1, 0.05).translate(0, o.h * 0.5, -o.d / 2 - 0.01), mat('taill', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.1, 0.08) })), false);
      } else if (style === 'tree') {
        add(new THREE.CylinderGeometry(o.r * 0.35, o.r * 0.5, o.h * 0.45, 8).translate(0, o.h * 0.22, 0), mat('trunk', () => std({ color: 0x4a3426, roughness: 0.9 })));
        const leaf = mat('leaf', () => std({ color: 0x2f5a2a, roughness: 0.85, flatShading: true }));
        for (let i = 0; i < 3; i++) {
          add(new THREE.IcosahedronGeometry(o.r * (2.2 - i * 0.45), 0).translate((rnd() - 0.5) * 1.2, o.h * (0.55 + i * 0.16), (rnd() - 0.5) * 1.2), leaf);
        }
      } else if (style === 'fountain') {
        const stone = mat('stone', () => std({ color: 0x9a9088, roughness: 0.8, side: THREE.DoubleSide }));
        add(new THREE.CylinderGeometry(o.r, o.r * 1.05, o.h, 40, 1, true).translate(0, o.h / 2, 0), stone);
        add(new THREE.TorusGeometry(o.r, 0.35, 8, 40).rotateX(Math.PI / 2).translate(0, o.h, 0), stone);
        add(new THREE.CircleGeometry(o.r - 0.2, 40).rotateX(-Math.PI / 2).translate(0, o.h - 0.5, 0), mat('water', () => new THREE.MeshPhysicalMaterial({ color: 0x1a4a5a, roughness: 0.05, clearcoat: 1 })), false);
        add(new THREE.CylinderGeometry(0.6, 1, 5, 16).translate(0, o.h + 1.5, 0), stone);
        add(new THREE.ConeGeometry(2.2, 5, 16, 1, true).translate(0, o.h + 5.5, 0), mat('spray', () => new THREE.MeshBasicMaterial({ color: 0x6a8aa0, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false })), false);
      } else if (['mug', 'cup', 'shaker', 'roll', 'lampbase'].includes(style)) {
        let m;
        if (style === 'mug') m = mat('mug', () => new THREE.MeshPhysicalMaterial({ color: 0x2a5a8a, roughness: 0.2, clearcoat: 1, side: THREE.DoubleSide }));
        else if (style === 'shaker') m = mat('shaker', () => new THREE.MeshPhysicalMaterial({ color: 0xc8d4dc, roughness: 0.05, transparent: true, opacity: 0.75 }));
        else m = mat('cyl' + style, () => std({ color: { cup: 0x2a2c30, roll: 0xcfc8bc, lampbase: 0x24262a }[style], roughness: style === 'roll' ? 0.95 : 0.4, metalness: style === 'lampbase' ? 0.8 : 0.1 }));
        add(new THREE.CylinderGeometry(o.r, o.r * (style === 'mug' ? 0.92 : 1), o.h, 48, 1, style === 'mug').translate(0, o.h / 2, 0), m);
        if (style === 'mug') {
          add(new THREE.CircleGeometry(o.r - 0.3, 40).rotateX(-Math.PI / 2).translate(0, o.h - 2, 0), mat('coffee', () => std({ color: 0x2a160c, roughness: 0.1 })), false);
          add(new THREE.TorusGeometry(o.h * 0.26, o.r * 0.13, 12, 32, Math.PI).rotateZ(-Math.PI / 2).translate(o.r + 0.2, o.h * 0.52, 0), m);
        } else if (style === 'cup') {
          const penCols = [0x2a4aa8, 0xb82a2a, 0x1a1a1a, 0xd8a82a];
          for (let i = 0; i < 4; i++) {
            const pen = new THREE.CylinderGeometry(0.55, 0.55, o.h * 1.5, 8);
            pen.rotateZ((rnd() - 0.5) * 0.4); pen.rotateX((rnd() - 0.5) * 0.4);
            pen.translate((rnd() - 0.5) * o.r, o.h * 0.8, (rnd() - 0.5) * o.r);
            add(pen, mat('pen' + i, () => std({ color: penCols[i], roughness: 0.4 })));
          }
        } else if (style === 'shaker') {
          add(new THREE.CylinderGeometry(o.r * 1.02, o.r * 1.02, o.h * 0.18, 32).translate(0, o.h, 0), mat('chrome', () => std({ color: 0xd0d4da, roughness: 0.15, metalness: 1 })));
        } else if (style === 'roll') {
          add(new THREE.CylinderGeometry(o.r * 0.35, o.r * 0.35, o.h + 0.1, 24).translate(0, o.h / 2, 0), mat('core', () => std({ color: 0x8a6a4a, roughness: 0.9 })));
        }
      } else if (style === 'bowl') {
        const pts = [];
        for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI / 2; pts.push(new THREE.Vector2(Math.sin(a) * o.r, o.h - Math.cos(a) * o.h)); }
        add(new THREE.LatheGeometry(pts, 48), mat('bowl', () => new THREE.MeshPhysicalMaterial({ color: 0x3a6a5a, roughness: 0.25, clearcoat: 1, side: THREE.DoubleSide })));
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const ap = add(new THREE.SphereGeometry(o.r * 0.32, 20, 14), mat('apple' + (i % 2), () => new THREE.MeshPhysicalMaterial({ color: i % 2 ? 0x8a1a12 : 0x6a8a1a, roughness: 0.3, clearcoat: 0.8 })));
          ap.position.set(Math.sin(a) * o.r * 0.45, o.h * 0.75 + (i % 2) * 1.2, Math.cos(a) * o.r * 0.45);
        }
      } else if (style === 'stapler') {
        add(new THREE.BoxGeometry(o.w, o.h * 0.35, o.d).translate(0, o.h * 0.17, 0), mat('stapB', () => std({ color: 0x1c1d20, roughness: 0.5, metalness: 0.5 })));
        add(new THREE.BoxGeometry(o.w * 0.85, o.h * 0.45, o.d * 0.95).translate(0, o.h * 0.6, 0), mat('stapT', () => std({ color: 0x8a1a1a, roughness: 0.35, metalness: 0.3 })));
      } else if (style === 'eraser') {
        add(new THREE.BoxGeometry(o.w, o.h, o.d).translate(0, o.h / 2, 0), mat('eraser', () => std({ color: 0xd88a9a, roughness: 0.95 })));
        add(new THREE.BoxGeometry(o.w * 0.45, o.h + 0.05, o.d + 0.05).translate(o.w * 0.18, o.h / 2, 0), mat('sleeve', () => std({ color: 0x2a5ab8, roughness: 0.6 })));
      } else if (style === 'cereal') {
        const side = mat('cerealSide', () => std({ color: 0xc8582a, roughness: 0.7 }));
        const front = mat('cerealFront', () => std({ map: cerealTexture(), roughness: 0.7 }));
        add(new THREE.BoxGeometry(o.w, o.h, o.d).translate(0, o.h / 2, 0), [side, side, side, side, front, front]);
      } else if (style === 'toaster') {
        add(new THREE.BoxGeometry(o.w, o.h, o.d).translate(0, o.h / 2, 0), mat('toaster', () => std({ color: 0xc8ccd2, roughness: 0.18, metalness: 1 })));
        for (const sx of [-0.22, 0.22]) add(new THREE.BoxGeometry(o.w * 0.6, 0.2, o.d * 0.14).translate(0, o.h + 0.05, sx * o.d), mat('slot', () => std({ color: 0x111111 })), false);
        add(new THREE.BoxGeometry(1.2, 2, 3).translate(o.w / 2 + 0.6, o.h * 0.7, 0), mat('lever', () => std({ color: 0x1a1a1a })));
      } else if (style === 'bumper' || style === 'sling') {
        const ring = new THREE.MeshBasicMaterial({ color: new THREE.Color(t.edge).multiplyScalar(1.3) });
        this.disposables.push(ring);
        if (style === 'bumper') {
          add(new THREE.CylinderGeometry(o.r * 0.85, o.r, o.h * 0.7, 32).translate(0, o.h * 0.35, 0), mat('bumpBody', () => std({ color: 0xd8d8e4, roughness: 0.3, metalness: 0.2 })));
          add(new THREE.CylinderGeometry(o.r * 1.02, o.r * 1.02, o.h * 0.22, 32).translate(0, o.h * 0.8, 0), ring, false);
          add(new THREE.CylinderGeometry(o.r * 0.7, o.r * 0.8, o.h * 0.2, 32).translate(0, o.h, 0), mat('bumpCap', () => std({ color: 0x2a6ae8, roughness: 0.3, emissive: 0x1a3a9a, emissiveIntensity: 0.5 })));
        } else {
          add(new THREE.BoxGeometry(o.w, o.h, o.d).translate(0, o.h / 2, 0), mat('sling', () => std({ color: 0xd8d8e4, roughness: 0.4 })));
          add(new THREE.BoxGeometry(o.w + 0.2, 0.4, o.d + 0.2).translate(0, o.h * 0.6, 0), ring, false);
        }
        this.bumpers.push({ x: o.x, z: o.z, ring, base: ring.color.clone(), flash: 0 });
      } else {
        add(new THREE.BoxGeometry(o.w, o.h, o.d).translate(0, o.h / 2, 0), this.sideMat);
        if (style === 'pylon') {
          for (const hy of [0.4, o.h * 0.5, o.h - 0.4]) add(new THREE.BoxGeometry(o.w + 0.08, 0.14, o.d + 0.08).translate(0, hy, 0), this.edgeMat, false);
        }
      }
      g.position.set(o.x, y, o.z);
      g.rotation.y = o.rot || 0;
      this.group.add(g);
    }
  }

  flashBumper(x, z) {
    let best = null, bd = 1e9;
    for (const b of this.bumpers || []) {
      const d = (b.x - x) ** 2 + (b.z - z) ** 2;
      if (d < bd) { bd = d; best = b; }
    }
    if (best && bd < 400) best.flash = 1;
  }

  // ---------- Perimeter barriers (glass panels on a metal kerb) ----------
  _buildBarriers() {
    if (!this.barriers.length) return;
    const style = this.theme.barrier || 'glass';
    if (style === 'glass') { this._glassBarriers(); return; }
    const parts = [];
    const tmp = new THREE.Object3D();
    const place = (g, x, y, z, ang) => {
      tmp.position.set(x, y, z);
      tmp.rotation.set(0, ang, 0);
      tmp.updateMatrix();
      g.applyMatrix4(tmp.matrix);
      parts.push(g.index ? g.toNonIndexed() : g);
    };
    for (const b of this.barriers) {
      const L = Math.hypot(b.bx - b.ax, b.bz - b.az);
      const deck = b.y1 - 60;
      const ang = Math.atan2(b.bx - b.ax, b.bz - b.az) + Math.PI / 2;
      const off = style === 'curb' ? 0.6 : 0.45;
      const mx = (b.ax + b.bx) / 2 + b.nx * off, mz = (b.az + b.bz) / 2 + b.nz * off;
      if (style === 'concrete') {
        place(new THREE.BoxGeometry(L + 0.2, 0.75, 0.9), mx, deck + 0.375, mz, ang);
        place(new THREE.BoxGeometry(L + 0.2, 0.5, 0.45), mx, deck + 1.0, mz, ang);
      } else if (style === 'curb') {
        const g = new THREE.BoxGeometry(L + 0.4, 1.0, 1.3);
        const uv = g.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (L / 4));
        place(g, mx, deck + 0.5, mz, ang);
      } else if (style === 'chrome') {
        for (const hy of [0.75, 1.45]) place(new THREE.CylinderGeometry(0.17, 0.17, L + 0.3, 10).rotateZ(Math.PI / 2), mx, deck + hy, mz, ang);
        const posts = Math.max(1, Math.round(L / 7));
        for (let i = 0; i <= posts; i++) {
          const k = i / posts;
          place(new THREE.CylinderGeometry(0.13, 0.13, 1.5, 8), b.ax + (b.bx - b.ax) * k + b.nx * off, deck + 0.75, b.az + (b.bz - b.az) * k + b.nz * off, ang);
        }
      }
    }
    const mat = style === 'concrete' ? new THREE.MeshStandardMaterial({ color: 0x8e8c86, roughness: 0.9 })
      : style === 'curb' ? new THREE.MeshStandardMaterial({ map: stripeTexture('#b8282a', '#dcd8d0'), roughness: 0.7 })
        : new THREE.MeshStandardMaterial({ color: 0xd8dce2, roughness: 0.15, metalness: 1 });
    const merged = mergeGeometries(parts);
    parts.forEach((g) => g.dispose());
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    this.disposables.push(merged, mat);
  }

  _glassBarriers() {
    const t = this.theme;
    const frame = [];
    const rail = [];
    const glassPos = [];
    const glassUv = [];
    const glassIdx = [];
    const tmp = new THREE.Object3D();
    const place = (g, x, y, z, ang) => {
      tmp.position.set(x, y, z);
      tmp.rotation.set(0, ang, 0);
      tmp.updateMatrix();
      g.applyMatrix4(tmp.matrix);
      return g;
    };
    for (const b of this.barriers) {
      const L = Math.hypot(b.bx - b.ax, b.bz - b.az);
      const deck = b.y1 - 60;
      const top = deck + WALL_H;
      const ang = Math.atan2(b.bx - b.ax, b.bz - b.az) + Math.PI / 2;
      const off = 0.25;
      const mx = (b.ax + b.bx) / 2 + b.nx * off, mz = (b.az + b.bz) / 2 + b.nz * off;
      frame.push(place(new THREE.BoxGeometry(L + 0.3, 0.55, 0.45), mx, deck + 0.27, mz, ang));
      rail.push(place(new THREE.BoxGeometry(L + 0.3, 0.09, 0.12), mx, top, mz, ang));
      const posts = Math.max(1, Math.round(L / 12));
      for (let i = 0; i <= posts; i++) {
        const k = i / posts;
        const px = b.ax + (b.bx - b.ax) * k + b.nx * off, pz = b.az + (b.bz - b.az) * k + b.nz * off;
        frame.push(place(new THREE.BoxGeometry(0.28, WALL_H, 0.28), px, deck + WALL_H / 2, pz, ang));
      }
      const base = glassPos.length / 3;
      const ax = b.ax + b.nx * off, az = b.az + b.nz * off, bx = b.bx + b.nx * off, bz = b.bz + b.nz * off;
      glassPos.push(ax, deck + 0.55, az, ax, top, az, bx, deck + 0.55, bz, bx, top, bz);
      glassUv.push(0, 0, 0, 1, L, 0, L, 1);
      glassIdx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
    }
    const frameG = mergeGeometries(frame.map((g) => g.toNonIndexed()));
    const railG = mergeGeometries(rail.map((g) => g.toNonIndexed()));
    frame.forEach((g) => g.dispose());
    rail.forEach((g) => g.dispose());
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.45, metalness: 0.8 });
    const railMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(t.edge).multiplyScalar(0.9) });
    const fm = new THREE.Mesh(frameG, frameMat);
    fm.castShadow = true;
    fm.receiveShadow = true;
    this.group.add(fm, new THREE.Mesh(railG, railMat));
    const gg = new THREE.BufferGeometry();
    gg.setAttribute('position', new THREE.Float32BufferAttribute(glassPos, 3));
    gg.setAttribute('uv', new THREE.Float32BufferAttribute(glassUv, 2));
    gg.setIndex(glassIdx);
    this.glassMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(t.edge) }, uTime: { value: 0 } },
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`uniform vec3 uColor; uniform float uTime; varying vec2 vUv;
        void main(){
          float topBand = smoothstep(0.82, 1.0, vUv.y) * 0.22;
          float lines = step(0.96, fract(vUv.y * 7.0)) * 0.05;
          float scan = smoothstep(0.0, 1.0, 1.0 - abs(fract(vUv.x * 0.02 - uTime * 0.05) - 0.5) * 2.0) * 0.04;
          float a = 0.035 + topBand + lines + scan * vUv.y;
          gl_FragColor = vec4(uColor * a, 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const glass = new THREE.Mesh(gg, this.glassMat);
    glass.renderOrder = 2;
    this.group.add(glass);
    this.disposables.push(frameG, railG, gg, frameMat, railMat, this.glassMat);
  }

  _buildLowWalls() {
    if (!this.lowWalls.length) return;
    const t = this.theme;
    const mats = {};
    const mat = (key, make) => {
      if (!mats[key]) { mats[key] = make(); this.disposables.push(mats[key]); }
      return mats[key];
    };
    const std = (o) => new THREE.MeshStandardMaterial(o);
    for (const w of this.lowWalls) {
      const L = Math.hypot(w.x2 - w.x1, w.z2 - w.z1);
      const ang = Math.atan2(w.x2 - w.x1, w.z2 - w.z1) + Math.PI / 2;
      const g = new THREE.Group();
      const add = (geometry, material) => {
        this.disposables.push(geometry);
        const m = new THREE.Mesh(geometry, material);
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
        return m;
      };
      const r = w.h / 2;
      const along = (geometry) => geometry.rotateZ(Math.PI / 2);
      if (w.style === 'pencil') {
        add(along(new THREE.CylinderGeometry(r, r, L * 0.8, 6)).translate(-L * 0.05, r, 0), mat('pencil', () => std({ color: 0xd8a420, roughness: 0.5 })));
        add(along(new THREE.CylinderGeometry(0.05, r, L * 0.12, 6)).translate(L * 0.41, r, 0), mat('wood', () => std({ color: 0xc8986a, roughness: 0.8 })));
        add(along(new THREE.CylinderGeometry(r * 1.02, r * 1.02, L * 0.04, 12)).translate(-L * 0.47, r, 0), mat('ferrule', () => std({ color: 0xb8b8bc, roughness: 0.3, metalness: 1 })));
        add(along(new THREE.CylinderGeometry(r, r, L * 0.05, 12)).translate(-L * 0.515, r, 0), mat('pinkrub', () => std({ color: 0xd88a9a, roughness: 0.9 })));
      } else if (w.style === 'pen') {
        add(along(new THREE.CylinderGeometry(r, r, L, 16)).translate(0, r, 0), mat('pen', () => new THREE.MeshPhysicalMaterial({ color: 0x1a3a9a, roughness: 0.2, clearcoat: 1 })));
        add(along(new THREE.CylinderGeometry(r * 1.08, r * 1.08, L * 0.25, 16)).translate(-L * 0.36, r, 0), mat('cap', () => std({ color: 0x14141a, roughness: 0.3 })));
      } else if (w.style === 'chopstick') {
        add(along(new THREE.CylinderGeometry(r * 0.6, r, L, 10)).translate(0, r, 0), mat('chop', () => std({ color: 0xa87a4a, roughness: 0.7 })));
      } else if (w.style === 'flipper') {
        add(along(new THREE.CylinderGeometry(r * 0.55, r, L, 16)).translate(0, r, 0), mat('flip', () => std({ color: 0xe8e8ee, roughness: 0.3 })));
        add(along(new THREE.CylinderGeometry(r * 0.6, r * 1.05, L * 0.98, 16)).scale(1, 0.35, 1).translate(0, r, 0), mat('fliprub', () => std({ color: 0xc82a3a, roughness: 0.6 })));
      } else if (w.style === 'rail') {
        add(new THREE.BoxGeometry(L, w.h, 0.5).translate(0, w.h / 2, 0), mat('rail', () => std({ color: 0xc8ccd4, roughness: 0.2, metalness: 1 })));
      } else {
        add(new THREE.BoxGeometry(L, w.h, 0.6).translate(0, w.h / 2, 0), mat('block', () => std({ color: 0x4a4d55, roughness: 0.7, metalness: 0.2 })));
        add(new THREE.BoxGeometry(L + 0.02, 0.22, 0.62).translate(0, w.h - 0.2, 0), mat('stripe', () => std({
          color: 0x1a1a1a, roughness: 0.5, emissive: new THREE.Color(t.edge), emissiveIntensity: 0.55, emissiveMap: chevronTexture(),
        })));
      }
      g.position.set((w.x1 + w.x2) / 2, w.y, (w.z1 + w.z2) / 2);
      g.rotation.y = ang;
      this.group.add(g);
    }
  }

  // ---------- Decorative props (no collision) ----------
  _buildProps() {
    const props = this.def.props || [];
    if (!props.length) return;
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const keep = (x) => { this.disposables.push(x); return x; };
    const lamps = props.filter((p) => p.type === 'streetlight');
    if (lamps.length) {
      const metal = keep(std({ color: 0x2a2c30, roughness: 0.5, metalness: 0.7 }));
      const bulb = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 1.4, 0.9) }));
      const pool = keep(new THREE.MeshBasicMaterial({ map: softDotTexture(), color: new THREE.Color(0.55, 0.38, 0.18), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      const poleG = [], bulbG = [], poolG = [];
      for (const p of lamps) {
        const y = this.groundAt(p.x, p.z, 1) ?? 0;
        const fx = Math.sin(p.rot || 0), fz = Math.cos(p.rot || 0);
        poleG.push(new THREE.CylinderGeometry(0.14, 0.2, 9, 8).translate(p.x, y + 4.5, p.z).toNonIndexed());
        const arm = new THREE.BoxGeometry(0.14, 0.14, 2.6);
        arm.rotateY(p.rot || 0);
        poleG.push(arm.translate(p.x + fx * 1.2, y + 8.9, p.z + fz * 1.2).toNonIndexed());
        const head = new THREE.BoxGeometry(0.6, 0.25, 1.1);
        head.rotateY(p.rot || 0);
        poleG.push(head.translate(p.x + fx * 2.5, y + 8.8, p.z + fz * 2.5).toNonIndexed());
        bulbG.push(new THREE.PlaneGeometry(0.5, 0.9).rotateX(Math.PI / 2).rotateY(p.rot || 0).translate(p.x + fx * 2.5, y + 8.66, p.z + fz * 2.5).toNonIndexed());
        poolG.push(new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2).translate(p.x + fx * 2.5, y + 0.05, p.z + fz * 2.5).toNonIndexed());
      }
      for (const [list, m, cast] of [[poleG, metal, true], [bulbG, bulb, false], [poolG, pool, false]]) {
        const g = keep(mergeGeometries(list));
        list.forEach((x) => x.dispose());
        const mesh = new THREE.Mesh(g, m);
        mesh.castShadow = cast;
        if (m === pool) mesh.renderOrder = 1;
        this.group.add(mesh);
      }
    }
    for (const p of props) {
      if (p.type === 'desklamp') {
        const base = (p.y ?? 0) + 4.5;
        const top = new THREE.Vector3(p.x, base + p.h, p.z);
        const headP = new THREE.Vector3(p.tx, base + p.h * 0.82, p.tz);
        const metal = keep(std({ color: 0x24262a, roughness: 0.35, metalness: 0.85 }));
        const seg = (a, b, r) => {
          const d = new THREE.Vector3().subVectors(b, a);
          const g = keep(new THREE.CylinderGeometry(r, r, d.length(), 12));
          const m = new THREE.Mesh(g, metal);
          m.position.copy(a).add(b).multiplyScalar(0.5);
          m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
          m.castShadow = true;
          this.group.add(m);
        };
        seg(new THREE.Vector3(p.x, base, p.z), top, 1.1);
        seg(top, headP, 0.9);
        const shade = new THREE.Mesh(keep(new THREE.ConeGeometry(7, 9, 32, 1, true)), keep(std({ color: 0x8a1a1a, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide })));
        shade.position.copy(headP);
        this.group.add(shade);
        const bulb = new THREE.Mesh(keep(new THREE.SphereGeometry(2.4, 16, 10)), keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.6, 2) })));
        bulb.position.copy(headP).add(new THREE.Vector3(0, -3.5, 0));
        this.group.add(bulb);
        const spot = new THREE.SpotLight(0xffe2b0, p.power || 9000, 0, 0.75, 0.7, 2);
        spot.position.copy(bulb.position);
        spot.target.position.set(p.tx, 0, p.tz);
        this.group.add(spot, spot.target);
      } else if (p.type === 'backbox') {
        const art = backboxTexture();
        const body = keep(std({ color: 0x14101e, roughness: 0.5, metalness: 0.4 }));
        const face = keep(std({ map: art, emissiveMap: art, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.4 }));
        const g = keep(new THREE.BoxGeometry(p.w, p.h, 8));
        const m = new THREE.Mesh(g, [body, body, body, body, body, face]);
        m.position.set(p.x, (p.y ?? 0) + p.h / 2, p.z);
        this.group.add(m);
      } else if (p.type === 'sink') {
        const steel = keep(std({ color: 0xaeb4ba, roughness: 0.25, metalness: 1, side: THREE.DoubleSide }));
        const D = p.depth || 26;
        const box = keep(new THREE.BoxGeometry(p.w, D, p.d, 1, 1, 1));
        const inner = new THREE.Mesh(box, [steel, steel, steel, steel, steel, steel]);
        inner.material = steel;
        inner.position.set(p.x, -D / 2 - 0.2, p.z);
        inner.scale.set(1, 1, 1);
        // render only the inside of the basin
        const basin = keep(steel.clone());
        basin.side = THREE.BackSide;
        inner.material = basin;
        this.group.add(inner);
        const water = new THREE.Mesh(keep(new THREE.PlaneGeometry(p.w, p.d).rotateX(-Math.PI / 2)), keep(new THREE.MeshPhysicalMaterial({ color: 0x2a4a5a, roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.85 })));
        water.position.set(p.x, -D + 4, p.z);
        this.group.add(water);
        const tap = new THREE.Mesh(keep(new THREE.TorusGeometry(8, 0.9, 12, 32, Math.PI)), steel);
        tap.position.set(p.x, 2, p.z + p.d / 2 + 4);
        tap.rotation.y = Math.PI / 2;
        this.group.add(tap);
      }
    }
  }

  // ---------- Boost strips & launch pads ----------
  _buildPads() {
    if (!this.pads.length) return;
    this.padMats = [];
    for (const p of this.pads) {
      const jump = p.type === 'jump';
      const g = new THREE.PlaneGeometry(p.w, p.l);
      g.rotateX(-Math.PI / 2);
      this.disposables.push(g);
      const m = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(jump ? 0xff9a2a : 0x2affc8) }, uTime: { value: 0 }, uKind: { value: jump ? 1 : 0 } },
        vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = vec2(uv.x, 1.0 - uv.y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */`uniform vec3 uColor; uniform float uTime; uniform float uKind; varying vec2 vUv;
          void main(){
            vec2 uv = vUv;
            float edgeD = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
            float border = 1.0 - smoothstep(0.03, 0.07, edgeD);
            float a;
            if (uKind < 0.5) {
              float c = fract(uv.y * 3.0 - abs(uv.x - 0.5) * 1.3 - uTime * 1.8);
              a = smoothstep(0.5, 0.56, c) * (1.0 - smoothstep(0.8, 0.86, c));
            } else {
              float r = length(uv - 0.5) * 2.0;
              float c = fract(r * 2.2 - uTime * 1.3);
              a = smoothstep(0.55, 0.62, c) * (1.0 - smoothstep(0.82, 0.9, c)) * step(r, 1.0);
              a += smoothstep(0.25, 0.0, r) * 0.6;
            }
            gl_FragColor = vec4(uColor * (a * 1.1 + border * 0.7 + 0.06), 1.0);
          }`,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      this.padMats.push(m);
      this.disposables.push(m);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(p.x, p.y + 0.03, p.z);
      mesh.rotation.y = p.rot || 0;
      mesh.renderOrder = 1;
      this.group.add(mesh);
    }
  }

  _buildSupports() {
    // Massive columns under thin decks, fading into the haze.
    if (['ocean', 'room', 'arcade', 'street'].includes(this.theme.scenery?.type)) return;
    const rnd = seeded(this.def.id.length * 977);
    const colMat = new THREE.MeshStandardMaterial({ color: 0x0c0d12, roughness: 0.5, metalness: 0.8 });
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.theme.edge).multiplyScalar(1.2) });
    this.disposables.push(colMat, ringMat);
    const colG = new THREE.CylinderGeometry(3.2, 4.5, 260, 16, 1, true);
    colG.translate(0, -130, 0);
    const ringG = new THREE.TorusGeometry(3.6, 0.1, 6, 32);
    ringG.rotateX(Math.PI / 2);
    this.disposables.push(colG, ringG);
    const placed = [];
    for (const s of this.surfaces) {
      if (s.type === 'ramp' || s.type === 'mound' || s.y > 0.5 || (s.thick || SLAB) > 10) continue;
      const count = s.type === 'rect' ? Math.max(1, Math.min(8, Math.round((s.w * s.d) / 6000))) : 4;
      for (let i = 0; i < count; i++) {
        let x, z;
        for (let tries = 0; tries < 12; tries++) {
          if (s.type === 'rect') { x = s.cx + (rnd() - 0.5) * s.w * 0.7; z = s.cz + (rnd() - 0.5) * s.d * 0.7; }
          else {
            const a = rnd() * Math.PI * 2;
            const rr = s.type === 'ring' ? (s.r0 + s.r1) / 2 : s.r * 0.5;
            x = s.cx + Math.sin(a) * rr; z = s.cz + Math.cos(a) * rr;
          }
          if (placed.every(([px, pz]) => Math.hypot(px - x, pz - z) > 40)) break;
        }
        placed.push([x, z]);
        const col = new THREE.Mesh(colG, colMat);
        col.position.set(x, s.y - (s.thick || SLAB), z);
        this.group.add(col);
        for (let k = 1; k < 6; k++) {
          const r = new THREE.Mesh(ringG, ringMat);
          r.position.set(x, s.y - (s.thick || SLAB) - k * 22, z);
          this.group.add(r);
        }
      }
    }
  }

  update(time) {
    const dt = Math.min(0.1, Math.max(0, time - (this._lastT ?? time)));
    this._lastT = time;
    for (const b of this.bumpers || []) {
      if (b.flash <= 0) continue;
      b.flash = Math.max(0, b.flash - dt * 3);
      b.ring.color.copy(b.base).multiplyScalar(1 + b.flash * 2.5);
    }
    this.floorMatRefl.userData.uniforms.uTime.value = time;
    this.floorMat.userData.uniforms.uTime.value = time;
    this.rampMat.emissiveIntensity = 0.4 + Math.sin(time * 3) * 0.1;
    if (this.glassMat) this.glassMat.uniforms.uTime.value = time;
    if (this.padMats) for (const m of this.padMats) m.uniforms.uTime.value = time;
    for (const f of this.animated) f(time);
  }

  isOnArena(x, z) { return this.groundAt(x, z, 100) !== null; }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const d of this.disposables) d.dispose();
    this.group.traverse((o) => { if (o.geometry && !this.disposables.includes(o.geometry)) o.geometry.dispose(); });
  }
}

// Box UVs in world units so tiled textures (facades) keep their scale on any box size.
function worldUV(geo, w, h, d, scale) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / scale, (uv.getY(i) * dims[f][1]) / scale);
    }
  }
}

let corrugated = null;
function corrugatedTexture() {
  if (corrugated) return corrugated;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 8;
  const g = c.getContext('2d');
  for (let x = 0; x < 64; x++) {
    const v = 150 + Math.sin((x / 64) * Math.PI * 16) * 70;
    g.fillStyle = `rgb(${v},${v},${v})`;
    g.fillRect(x, 0, 1, 8);
  }
  corrugated = new THREE.CanvasTexture(c);
  corrugated.wrapS = corrugated.wrapT = THREE.RepeatWrapping;
  corrugated.repeat.set(3, 1);
  corrugated.colorSpace = THREE.SRGBColorSpace;
  return corrugated;
}
