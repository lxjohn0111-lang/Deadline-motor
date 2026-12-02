// Builds an arena from a map definition and answers physics queries (ground height, solids, void).
import * as THREE from 'three';
import { THEMES } from './maps.js';
import { makeFloorMaterial } from '../graphics/reflection.js';
import { floorDetail, chevronTexture } from '../graphics/textures.js';
import { clamp, seeded } from '../core/utils.js';

const STEP_UP = 0.9;      // max height a bike snaps up onto
const SLAB = 1.8;         // slab thickness of decks

function toLocal(s, x, z) {
  const dx = x - s.cx, dz = z - s.cz;
  const r = s.rot || 0;
  const c = Math.cos(r), sn = Math.sin(r);
  return [dx * c - dz * sn, dx * sn + dz * c];
}

export class Arena {
  constructor(def, ctx) {
    this.def = def;
    this.theme = THEMES[def.theme];
    this.ctx = ctx; // { renderer, scene, reflection, zoneUniforms, quality }
    this.surfaces = def.surfaces.map((s) => ({ ...s }));
    this.obstacles = def.obstacles.map((o) => ({ ...o }));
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

  // Does a rider body spanning [y+0.15, y+1.3] at (x,z) intersect a solid (surface side or obstacle)?
  solidAt(x, z, y, radius = 0.45) {
    const lo = y + 0.2, hi = y + 1.3;
    for (let i = 0; i < this.surfaces.length; i++) {
      const s = this.surfaces[i];
      const h = this.surfaceHeight(s, x, z);
      if (h === null) continue;
      if (h <= y + STEP_UP) continue; // we can be on top of it
      const bottom = h - this.surfaceThickness(s);
      if (hi > bottom && lo < h) return 'wall';
    }
    for (let i = 0; i < this.obstacles.length; i++) {
      const o = this.obstacles[i];
      const dx = x - o.x, dz = z - o.z;
      const r = o.rot || 0;
      const c = Math.cos(r), sn = Math.sin(r);
      const lx = dx * c - dz * sn, lz = dx * sn + dz * c;
      if (Math.abs(lx) < o.w / 2 + radius && Math.abs(lz) < o.d / 2 + radius && lo < o.y + o.h && hi > o.y) return 'pylon';
    }
    return null;
  }

  // ---------- Mesh construction ----------
  build() {
    const t = this.theme;
    const detail = floorDetail(512, 7);
    const { reflection, zoneUniforms } = this.ctx;
    const reflOn = this.ctx.quality.reflections;

    this.floorMatRefl = makeFloorMaterial(t, this.def.marks, detail, reflOn ? reflection : null, zoneUniforms, { reflective: reflOn });
    this.floorMat = makeFloorMaterial(t, this.def.marks, detail, null, zoneUniforms, { reflective: false });
    this.sideMat = new THREE.MeshStandardMaterial({ color: t.side, roughness: 0.35, metalness: 0.75, envMapIntensity: 1.2 });
    this.underMat = new THREE.MeshStandardMaterial({ color: t.under, roughness: 0.6, metalness: 0.6 });
    this.edgeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(t.edge).multiplyScalar(2.4), toneMapped: true });
    this.edgeSoftMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(t.edge).multiplyScalar(1.5), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const chev = chevronTexture();
    this.rampMat = new THREE.MeshStandardMaterial({
      color: 0x1b1d22, roughness: 0.45, metalness: 0.4, emissive: new THREE.Color(t.edge), emissiveIntensity: 0.9, emissiveMap: chev,
      envMapIntensity: 1.0,
    });
    this.disposables.push(this.floorMatRefl, this.floorMat, this.sideMat, this.underMat, this.edgeMat, this.edgeSoftMat, this.rampMat);

    for (const s of this.surfaces) {
      if (s.type === 'rect' || s.type === 'circle' || s.type === 'ring') this._buildSlab(s);
      else if (s.type === 'ramp') this._buildRamp(s);
      else if (s.type === 'mound') this._buildMound(s);
    }
    for (const o of this.obstacles) this._buildPylon(o);
    this._buildSupports();
    return this.group;
  }

  _shapeFor(s) {
    const shape = new THREE.Shape();
    if (s.type === 'rect') {
      const r = s.rot || 0;
      const pts = [[-s.w / 2, -s.d / 2], [s.w / 2, -s.d / 2], [s.w / 2, s.d / 2], [-s.w / 2, s.d / 2]].map(([lx, lz]) => {
        // local -> world (inverse of toLocal)
        const c = Math.cos(r), sn = Math.sin(r);
        return [s.cx + lx * c + lz * sn, s.cz - lx * sn + lz * c];
      });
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
    const shape = this._shapeFor(s);
    const curveSegs = s.type === 'rect' ? 1 : 96;
    // Top surface
    const top = new THREE.ShapeGeometry(shape, curveSegs);
    top.rotateX(-Math.PI / 2);
    top.translate(0, s.y, 0);
    const reflective = Math.abs(s.y) < 0.01 && this.ctx.quality.reflections;
    const topMesh = new THREE.Mesh(top, reflective ? this.floorMatRefl : this.floorMat);
    topMesh.receiveShadow = true;
    this.group.add(topMesh);
    if (reflective) this.reflectiveMeshes.push(topMesh);
    // Body of the slab
    const thick = s.thick || SLAB;
    const body = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: curveSegs });
    body.rotateX(-Math.PI / 2);
    body.translate(0, s.y - thick - 0.01, 0);
    const bodyMesh = new THREE.Mesh(body, [this.underMat, this.sideMat]);
    bodyMesh.castShadow = s.y > 0.5;
    bodyMesh.receiveShadow = true;
    this.group.add(bodyMesh);
    this.disposables.push(top, body);
    // Neon edge strips along the outline (and around holes)
    const outlines = [[shape.getPoints(curveSegs === 1 ? 1 : 96), 1]];
    for (const h of shape.holes) outlines.push([h.getPoints(96), -1]);
    for (const [ol, dir] of outlines) {
      const pts = ol.map((p) => new THREE.Vector2(p.x, -p.y));
      this._edgeStrip(pts, s.y, 0.16, -0.05, this.edgeMat, 0.015 * dir);
      this._edgeStrip(pts, s.y, 0.6, -0.65, this.edgeSoftMat, 0.02 * dir);
      this._edgeStrip(pts, s.y, 0.12, -thick + 0.25, this.edgeMat, 0.01 * dir);
    }
  }

  // Vertical ribbon following a closed outline.
  _edgeStrip(pts, y, height, yOffset, mat, outward = 0.015) {
    const n = pts.length;
    // compute centroid to know which way is "out"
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
    const m = new THREE.Mesh(g, mat);
    m.material.side = THREE.DoubleSide;
    this.group.add(m);
    this.disposables.push(g);
  }

  // Generic heightfield mesh (used for ramps and mounds) in local surface space.
  _heightMesh(s, segX, segZ, sideMat) {
    const w = s.w, L = s.len;
    const verts = [];
    const uvs = [];
    const idx = [];
    const r = s.rot || 0;
    const c = Math.cos(r), sn = Math.sin(r);
    const toWorld = (lx, lz) => [s.cx + lx * c + lz * sn, s.cz - lx * sn + lz * c];
    for (let j = 0; j <= segZ; j++) {
      for (let i = 0; i <= segX; i++) {
        const lx = -w / 2 + (i / segX) * w;
        const lz = -L / 2 + (j / segZ) * L;
        const [x, z] = toWorld(lx * 0.999, lz * 0.999);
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
    const top = new THREE.Mesh(g, this.rampMat);
    top.receiveShadow = true;
    top.castShadow = true;
    this.group.add(top);
    // Skirts on all four sides down to base
    const skirt = [];
    const sIdx = [];
    const edge = (list) => {
      const start = skirt.length / 3;
      for (const [i, j] of list) {
        const k = (j * (segX + 1) + i) * 3;
        skirt.push(verts[k], verts[k + 1], verts[k + 2], verts[k], s.base - (s.type === 'ramp' ? 0.02 : 0.02), verts[k + 2]);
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
    const sm = new THREE.Mesh(sg, sideMat);
    sm.material.side = THREE.DoubleSide;
    sm.castShadow = true;
    this.group.add(sm);
    this.disposables.push(g, sg);
    // neon rails along the long sides
    const rail = (sign) => {
      const pts = [];
      for (let j = 0; j <= segZ; j++) {
        const k = (j * (segX + 1) + (sign > 0 ? segX : 0)) * 3;
        pts.push(new THREE.Vector3(verts[k], verts[k + 1] + 0.05, verts[k + 2]));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tg = new THREE.TubeGeometry(curve, segZ * 2, 0.06, 5, false);
      this.group.add(new THREE.Mesh(tg, this.edgeMat));
      this.disposables.push(tg);
    };
    rail(1); rail(-1);
  }

  _buildRamp(s) {
    this._heightMesh(s, 2, 8, this.sideMat);
  }

  _buildMound(s) {
    this._heightMesh(s, 10, 16, this.sideMat);
  }

  _buildPylon(o) {
    const t = this.theme;
    const g = new THREE.BoxGeometry(o.w, o.h, o.d);
    g.translate(0, o.h / 2, 0);
    const m = new THREE.Mesh(g, this.sideMat);
    m.position.set(o.x, o.y, o.z);
    m.rotation.y = o.rot || 0;
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    // glowing bands
    const bandG = new THREE.BoxGeometry(o.w + 0.08, 0.18, o.d + 0.08);
    for (const hy of [0.4, o.h * 0.5, o.h - 0.4]) {
      const b = new THREE.Mesh(bandG, this.edgeMat);
      b.position.set(0, hy, 0);
      m.add(b);
    }
    // vertical corner light lines
    const lineG = new THREE.BoxGeometry(0.1, o.h, 0.1);
    lineG.translate(0, o.h / 2, 0);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const l = new THREE.Mesh(lineG, this.edgeMat);
      l.position.set(sx * (o.w / 2 + 0.02), 0, sz * (o.d / 2 + 0.02));
      m.add(l);
    }
    // top beacon
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(t.edge).multiplyScalar(6) }));
    beacon.position.set(0, o.h + 0.4, 0);
    m.add(beacon);
    this.animated.push((time) => { beacon.visible = Math.sin(time * 3 + o.x) > -0.2; });
    this.disposables.push(g, bandG, lineG);
  }

  _buildSupports() {
    // Massive columns under the main surfaces, fading into the cloud deck.
    const rnd = seeded(this.def.id.length * 977);
    const colMat = new THREE.MeshStandardMaterial({ color: 0x0c0d12, roughness: 0.5, metalness: 0.8 });
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(this.theme.edge).multiplyScalar(2.5) });
    this.disposables.push(colMat, ringMat);
    const colG = new THREE.CylinderGeometry(3.2, 4.5, 260, 16, 1, true);
    colG.translate(0, -130, 0);
    const ringG = new THREE.TorusGeometry(3.6, 0.12, 6, 32);
    ringG.rotateX(Math.PI / 2);
    this.disposables.push(colG, ringG);
    const placed = [];
    for (const s of this.surfaces) {
      if (s.type === 'ramp' || s.type === 'mound' || s.y > 0.5) continue;
      const count = s.type === 'rect' ? Math.max(1, Math.round((s.w * s.d) / 3600)) : 4;
      for (let i = 0; i < count; i++) {
        let x, z;
        for (let tries = 0; tries < 12; tries++) {
          if (s.type === 'rect') { x = s.cx + (rnd() - 0.5) * s.w * 0.7; z = s.cz + (rnd() - 0.5) * s.d * 0.7; }
          else {
            const a = rnd() * Math.PI * 2;
            const rr = s.type === 'ring' ? (s.r0 + s.r1) / 2 : s.r * 0.5;
            x = s.cx + Math.sin(a) * rr; z = s.cz + Math.cos(a) * rr;
          }
          if (placed.every(([px, pz]) => Math.hypot(px - x, pz - z) > 30)) break;
        }
        placed.push([x, z]);
        const col = new THREE.Mesh(colG, colMat);
        col.position.set(x, s.y - SLAB, z);
        this.group.add(col);
        for (let k = 1; k < 6; k++) {
          const r = new THREE.Mesh(ringG, ringMat);
          r.position.set(x, s.y - SLAB - k * 22, z);
          this.group.add(r);
        }
      }
    }
  }

  update(time) {
    this.floorMatRefl.userData.uniforms.uTime.value = time;
    this.floorMat.userData.uniforms.uTime.value = time;
    this.rampMat.emissiveIntensity = 0.75 + Math.sin(time * 4) * 0.2;
    for (const f of this.animated) f(time);
  }

  // Random point on the arena surface (used to validate pickups etc.)
  isOnArena(x, z) { return this.groundAt(x, z, 100) !== null; }

  dispose() {
    this.group.parent?.remove(this.group);
    for (const d of this.disposables) d.dispose();
    this.group.traverse((o) => { if (o.geometry && !this.disposables.includes(o.geometry)) o.geometry.dispose(); });
  }
}
