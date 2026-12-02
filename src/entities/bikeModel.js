// Procedural hubless light-bike + rider. Geometry is merged per material for low draw-call counts.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wheelFaceTexture, suitTexture, flareTexture } from '../graphics/textures.js';

const WHEEL_R = 0.47;
const AXLE = 0.8;

// Body styles: side profile points (forward f, up u), body width, fender coverage, plates.
const STYLES = {
  striker: {
    width: 0.34,
    profile: [[-0.62, 0.6], [-0.76, 0.86], [-0.64, 1.0], [-0.4, 0.98], [-0.18, 0.93], [0.02, 1.06], [0.28, 1.1], [0.5, 1.04], [0.68, 0.9], [0.64, 0.66], [0.38, 0.42], [0.0, 0.36], [-0.38, 0.4]],
    front: [-0.25, 2.45], rear: [0.7, 2.65], plates: 0.62, plateInner: 0.2,
  },
  phantom: {
    width: 0.38,
    profile: [[-0.95, 0.55], [-1.06, 0.8], [-0.86, 0.92], [-0.45, 0.9], [-0.2, 0.86], [0.1, 0.98], [0.45, 1.0], [0.85, 0.88], [1.06, 0.68], [0.9, 0.5], [0.4, 0.36], [-0.4, 0.36]],
    front: [-0.45, 2.7], rear: [0.45, 2.9], plates: 0.4, plateInner: 0.5,
  },
  viper: {
    width: 0.3,
    profile: [[-0.55, 0.62], [-0.92, 1.12], [-0.8, 1.2], [-0.4, 1.0], [-0.15, 0.95], [0.1, 1.12], [0.35, 1.13], [0.62, 0.99], [0.98, 0.8], [0.62, 0.62], [0.3, 0.4], [-0.2, 0.38]],
    front: [0.15, 2.1], rear: [1.0, 2.4], plates: 0, plateInner: 0,
  },
  warden: {
    width: 0.48,
    profile: [[-0.72, 0.5], [-0.84, 0.95], [-0.62, 1.1], [-0.3, 1.05], [-0.1, 1.0], [0.15, 1.17], [0.45, 1.17], [0.72, 1.03], [0.84, 0.75], [0.72, 0.5], [0.3, 0.33], [-0.3, 0.33]],
    front: [-0.35, 2.55], rear: [0.55, 2.75], plates: 0.7, plateInner: 0.12,
  },
};

// Shared (color independent) materials
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  SHARED = {
    rubber: new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.85, metalness: 0.0 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.12, metalness: 1.0 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.45, metalness: 0.7 }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x030304, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x223344, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.35, clearcoat: 1 }),
    head: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(6) }),
    tail: new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.05, 0.04).multiplyScalar(6) }),
  };
  return SHARED;
}

const Y = new THREE.Vector3(0, 1, 0);
const V = (f, u, lat = 0) => new THREE.Vector3(lat, u, f);

function capsule(a, b, r, scaleX = 1) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 4, 12);
  if (scaleX !== 1) g.scale(scaleX, 1, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(Y, dir.normalize());
  g.applyQuaternion(q);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function cylinderBetween(a, b, r) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, 12);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, dir.normalize()));
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function prep(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(k)) ng.deleteAttribute(k);
  if (!ng.attributes.uv) {
    ng.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((ng.attributes.position.count) * 2), 2));
  }
  if (!ng.attributes.normal) ng.computeVertexNormals();
  ng.clearGroups();
  return ng;
}

export class BikeModel {
  constructor({ paint, style = 'striker', quality = {} }) {
    this.styleId = STYLES[style] ? style : 'striker';
    this.quality = quality;
    this.root = new THREE.Group();
    this.lean = new THREE.Group();
    this.root.add(this.lean);
    this._makeMaterials(paint);
    this._build();
    this.wheelSpin = 0;
  }

  _makeMaterials(paint) {
    const accent = new THREE.Color(paint.accent);
    this.color = new THREE.Color(paint.trail);
    this.mats = {
      paint: new THREE.MeshPhysicalMaterial({
        color: paint.paint, roughness: 0.28, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.06,
        side: THREE.DoubleSide, envMapIntensity: 1.4,
      }),
      accent: new THREE.MeshBasicMaterial({ color: accent.clone().multiplyScalar(2.6) }),
      suit: new THREE.MeshStandardMaterial({
        color: 0x0b0b0e, roughness: 0.55, metalness: 0.25, emissive: accent, emissiveMap: suitTexture(), emissiveIntensity: 1.8,
      }),
      wheel: new THREE.MeshStandardMaterial({
        color: 0x060607, roughness: 0.3, metalness: 0.6, emissive: accent, emissiveMap: wheelFaceTexture(), emissiveIntensity: 2.0,
      }),
    };
    this.ghostMat = new THREE.MeshBasicMaterial({
      color: 0x46f0ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false,
    });
  }

  setPaint(paint) {
    const accent = new THREE.Color(paint.accent);
    this.color.set(paint.trail);
    this.mats.paint.color.set(paint.paint);
    this.mats.accent.color.copy(accent).multiplyScalar(2.6);
    this.accentBase = null;
    this.mats.suit.emissive.copy(accent);
    this.mats.wheel.emissive.copy(accent);
    if (this.light) this.light.color.copy(this.color);
  }

  _build() {
    const st = STYLES[this.styleId];
    const S = shared();
    const parts = { paint: [], accent: [], suit: [], trim: [], chrome: [], visor: [], rubber: [], head: [], tail: [] };
    const W = st.width;

    // ---- Main body (extruded side profile) ----
    const shape = new THREE.Shape();
    const pts = st.profile.map(([f, u]) => new THREE.Vector2(f, u));
    shape.moveTo(pts[0].x, pts[0].y);
    shape.splineThru([...pts.slice(1), pts[0]]);
    const bodyG = new THREE.ExtrudeGeometry(shape, {
      depth: W, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.035, bevelSegments: 4, curveSegments: 48, steps: 1,
    });
    bodyG.translate(0, 0, -W / 2);
    bodyG.rotateY(-Math.PI / 2);
    parts.paint.push(bodyG);

    // Neon outline + inner contour on both sides
    const outline = shape.getSpacedPoints(90);
    let cx = 0, cy = 0;
    for (const p of outline) { cx += p.x; cy += p.y; }
    cx /= outline.length; cy /= outline.length;
    for (const side of [-1, 1]) {
      const lat = side * (W / 2 + 0.05 + 0.006);
      const outer = outline.map((p) => V(p.x, p.y, lat));
      parts.accent.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(outer, true), 120, 0.012, 4, true));
      const inner = outline.filter((_, i) => i % 2 === 0).map((p) => V(cx + (p.x - cx) * 0.62, cy + (p.y - cy) * 0.55, lat));
      parts.accent.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(inner, true), 80, 0.009, 4, true));
    }

    // ---- Fenders & side plates ----
    const fender = (center, [t0, t1], width) => {
      const r = WHEEL_R + 0.09;
      const g = new THREE.CylinderGeometry(r, r, width, 36, 1, true, t0, t1 - t0);
      g.rotateZ(Math.PI / 2);
      g.translate(0, center.y, center.z);
      parts.paint.push(g);
      // fender rim accent lines
      for (const side of [-1, 1]) {
        const arc = [];
        for (let i = 0; i <= 30; i++) {
          const th = t0 + (i / 30) * (t1 - t0);
          arc.push(V(center.z + Math.cos(th) * (r + 0.01), center.y + Math.sin(th) * (r + 0.01), side * (width / 2 + 0.004)));
        }
        parts.accent.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 40, 0.011, 4, false));
      }
      if (st.plates > 0) {
        for (const side of [-1, 1]) {
          const inner = WHEEL_R * st.plateInner + (1 - st.plateInner) * (WHEEL_R + 0.005);
          const pg = new THREE.RingGeometry(inner, r, 36, 1, t0, (t1 - t0) * st.plates + 0.3);
          pg.rotateY(-Math.PI / 2);
          pg.translate(side * (width / 2 + 0.002), center.y, center.z);
          parts.paint.push(pg);
          const lg = new THREE.RingGeometry(inner + 0.03, inner + 0.045, 36, 1, t0, (t1 - t0) * st.plates + 0.3);
          lg.rotateY(-Math.PI / 2);
          lg.translate(side * (width / 2 + 0.006), center.y, center.z);
          parts.accent.push(lg);
        }
      }
    };
    const fc = V(AXLE, WHEEL_R), rc = V(-AXLE, WHEEL_R);
    fender(fc, st.front, 0.36);
    fender(rc, st.rear, 0.38);

    // ---- Mechanical parts ----
    const seat = new THREE.CapsuleGeometry(0.085, 0.38, 4, 10);
    seat.rotateX(Math.PI / 2);
    seat.scale(1.7, 1, 1);
    seat.translate(0, 0.99, -0.3);
    parts.trim.push(seat);
    const engine = new THREE.BoxGeometry(0.3, 0.26, 0.56);
    engine.translate(0, 0.42, 0.04);
    parts.trim.push(engine);
    for (let i = 0; i < 5; i++) {
      const fin = new THREE.BoxGeometry(0.36, 0.012, 0.42);
      fin.translate(0, 0.33 + i * 0.045, 0.04);
      parts.chrome.push(fin);
    }
    for (const side of [-1, 1]) {
      parts.chrome.push(cylinderBetween(V(0.58, 1.02, side * 0.11), V(AXLE - 0.04, WHEEL_R + 0.18, side * 0.15), 0.028));
      parts.trim.push(cylinderBetween(V(-0.35, 0.5, side * 0.17), V(-AXLE + 0.1, WHEEL_R + 0.06, side * 0.2), 0.04));
      parts.chrome.push(cylinderBetween(V(-0.2, 0.42, side * 0.13), V(-0.98, 0.62, side * 0.15), 0.035));
      const tip = new THREE.TorusGeometry(0.036, 0.008, 6, 16);
      tip.translate(side * 0.15, 0.62, -0.99);
      parts.accent.push(tip);
      // grips
      parts.trim.push(cylinderBetween(V(0.47, 1.16, side * 0.28), V(0.47, 1.16, side * 0.36), 0.026));
    }
    parts.chrome.push(cylinderBetween(V(0.47, 1.16, -0.29), V(0.47, 1.16, 0.29), 0.016));
    parts.chrome.push(cylinderBetween(V(0.58, 1.02, 0), V(0.5, 1.15, 0), 0.03));

    // Headlight & tail light
    const hlPos = V(AXLE + (WHEEL_R + 0.09) * Math.cos(0.35) + 0.02, WHEEL_R + (WHEEL_R + 0.09) * Math.sin(0.35), 0);
    const hl = new THREE.CircleGeometry(0.07, 24);
    hl.translate(hlPos.x, hlPos.y, hlPos.z + 0.012);
    parts.head.push(hl);
    const bezel = new THREE.TorusGeometry(0.078, 0.014, 8, 24);
    bezel.translate(hlPos.x, hlPos.y, hlPos.z);
    parts.chrome.push(bezel);
    const tlAng = st.rear[1] - 0.15;
    const tlPos = V(-AXLE + (WHEEL_R + 0.1) * Math.cos(tlAng), WHEEL_R + (WHEEL_R + 0.1) * Math.sin(tlAng), 0);
    const tl = new THREE.BoxGeometry(0.26, 0.035, 0.03);
    tl.translate(tlPos.x, tlPos.y, tlPos.z);
    parts.tail.push(tl);

    // ---- Rider ----
    const hip = V(-0.3, 1.02), chest = V(0.08, 1.36);
    parts.suit.push(capsule(hip, chest, 0.15, 1.3));
    for (const side of [-1, 1]) {
      const sh = V(0.08, 1.37, side * 0.21), el = V(0.27, 1.15, side * 0.25), hand = V(0.46, 1.17, side * 0.31);
      parts.suit.push(capsule(sh, el, 0.055));
      parts.suit.push(capsule(el, hand, 0.05));
      const glove = new THREE.SphereGeometry(0.058, 12, 8);
      glove.translate(hand.x, hand.y, hand.z);
      parts.trim.push(glove);
      const pad = new THREE.SphereGeometry(0.085, 14, 10);
      pad.scale(1, 0.8, 1.1);
      pad.translate(sh.x, sh.y + 0.02, sh.z);
      parts.paint.push(pad);
      const hp = V(-0.28, 1.0, side * 0.13), knee = V(0.14, 0.9, side * 0.21), foot = V(-0.12, 0.52, side * 0.18);
      parts.suit.push(capsule(hp, knee, 0.078));
      parts.suit.push(capsule(knee, foot, 0.062));
      const kneePad = new THREE.SphereGeometry(0.07, 12, 8);
      kneePad.translate(knee.x, knee.y + 0.02, knee.z + 0.03);
      parts.paint.push(kneePad);
      const boot = new THREE.BoxGeometry(0.1, 0.09, 0.26);
      boot.translate(foot.x, foot.y - 0.03, foot.z + 0.06);
      parts.trim.push(boot);
    }
    // Helmet + visor + stripe
    const headC = V(0.27, 1.55);
    const helmet = new THREE.SphereGeometry(0.155, 24, 18);
    helmet.scale(1, 0.95, 1.18);
    helmet.translate(headC.x, headC.y, headC.z);
    parts.paint.push(helmet);
    const visor = new THREE.SphereGeometry(0.159, 24, 12, Math.PI * 0.5 - Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.32, Math.PI * 0.3);
    visor.scale(1, 0.95, 1.18);
    visor.translate(headC.x, headC.y, headC.z);
    parts.visor.push(visor);
    const stripe = new THREE.TorusGeometry(0.162, 0.008, 6, 40, Math.PI * 1.15);
    stripe.rotateY(Math.PI / 2);
    stripe.rotateX(-0.25);
    stripe.scale(1, 0.95, 1.18);
    stripe.translate(headC.x, headC.y, headC.z);
    parts.accent.push(stripe);
    // spine light
    parts.accent.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-0.38, 1.08), V(-0.2, 1.24), V(0.0, 1.38), V(0.15, 1.47)]), 16, 0.012, 4, false));

    // ---- Merge per material ----
    const matFor = { paint: this.mats.paint, accent: this.mats.accent, suit: this.mats.suit, trim: S.trim, chrome: S.chrome, visor: S.visor, rubber: S.rubber, head: S.head, tail: S.tail };
    this.meshes = [];
    for (const [k, list] of Object.entries(parts)) {
      if (!list.length) continue;
      const merged = mergeGeometries(list.map(prep), false);
      list.forEach((g) => g.dispose());
      const mesh = new THREE.Mesh(merged, matFor[k]);
      mesh.castShadow = k !== 'accent' && k !== 'head' && k !== 'tail';
      mesh.receiveShadow = k === 'paint' || k === 'suit';
      this.lean.add(mesh);
      this.meshes.push(mesh);
      if (k === 'paint') this.paintMesh = mesh;
    }

    // Windscreen
    const ws = new THREE.SphereGeometry(0.42, 16, 8, -0.5, 1.0, 0.95, 0.45);
    ws.translate(0, 0.62, 0.22);
    this.windscreen = new THREE.Mesh(ws, S.glass);
    this.lean.add(this.windscreen);

    // ---- Wheels ----
    this.frontWheel = this._wheel();
    this.frontWheel.position.copy(fc);
    this.rearWheel = this._wheel();
    this.rearWheel.position.copy(rc);
    this.lean.add(this.frontWheel, this.rearWheel);

    // ---- Lights & FX ----
    this.headPos = hlPos;
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flareTexture(), color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9,
    }));
    flare.scale.set(0.85, 0.85, 1);
    flare.position.copy(hlPos).add(new THREE.Vector3(0, 0, 0.05));
    this.flare = flare;
    this.lean.add(flare);

    this.beam = this._beam();
    this.beam.position.copy(hlPos);
    this.lean.add(this.beam);

    this.flames = [];
    for (const side of [-1, 1]) {
      const fl = new THREE.Sprite(new THREE.SpriteMaterial({
        map: flareTexture(), color: this.color.clone(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0,
      }));
      fl.position.set(side * 0.15, 0.62, -1.05);
      fl.scale.set(0.6, 0.6, 1);
      this.lean.add(fl);
      this.flames.push(fl);
    }

    // Phase ghost shell
    this.ghost = new THREE.Mesh(this.paintMesh.geometry, this.ghostMat);
    this.ghost.scale.setScalar(1.04);
    this.ghost.visible = false;
    this.lean.add(this.ghost);

    // Shield bubble
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.6, 32, 16), new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xdff4ff) } },
      vertexShader: /* glsl */`varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); vP = position; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`uniform float uTime; uniform vec3 uColor; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.5); float hex = step(0.92, fract(vP.y * 6.0 + uTime * 0.6)) * 0.4;
          gl_FragColor = vec4(uColor * (f * 1.6 + hex * f + 0.03), f * 0.8 + 0.05); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.shield.scale.set(0.8, 0.75, 1.3);
    this.shield.position.set(0, 0.85, 0);
    this.shield.visible = false;
    this.root.add(this.shield);

    if (this.quality.bikeLights) {
      this.light = new THREE.PointLight(this.color, 9, 16, 1.6);
      this.light.position.set(0, 0.9, -0.4);
      this.root.add(this.light);
    }
  }

  _wheel() {
    const S = shared();
    const g = new THREE.Group();
    const tire = new THREE.TorusGeometry(WHEEL_R - 0.075, 0.075, 12, 48);
    tire.rotateY(Math.PI / 2);
    tire.scale(1.9, 1, 1);
    const tm = new THREE.Mesh(tire, S.rubber);
    tm.castShadow = true;
    g.add(tm);
    for (const side of [-1, 1]) {
      const rim = new THREE.TorusGeometry(WHEEL_R - 0.155, 0.02, 6, 48);
      rim.rotateY(Math.PI / 2);
      const rm = new THREE.Mesh(rim, this.mats.accent);
      rm.position.x = side * 0.075;
      g.add(rm);
      const face = new THREE.CircleGeometry(WHEEL_R - 0.16, 40);
      face.rotateY(side * Math.PI / 2);
      const fm = new THREE.Mesh(face, this.mats.wheel);
      fm.position.x = side * 0.07;
      g.add(fm);
    }
    const hub = new THREE.TorusGeometry(WHEEL_R - 0.17, 0.025, 6, 40);
    hub.rotateY(Math.PI / 2);
    g.add(new THREE.Mesh(hub, S.chrome));
    return g;
  }

  _beam() {
    const len = 16;
    const g = new THREE.ConeGeometry(3.6, len, 32, 1, true);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, len / 2);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uIntensity: { value: 0.07 }, uColor: { value: new THREE.Color(0xfff2e0) } },
      vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */`uniform float uIntensity; uniform vec3 uColor; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ float along = 1.0 - vUv.y; float a = pow(1.0 - along, 2.2) * pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
          gl_FragColor = vec4(uColor * a * uIntensity, a * uIntensity); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
    }));
    m.rotation.x = 0.1;
    m.renderOrder = 2;
    return m;
  }

  // Visual update. state: { speed, lean, pitch, boost (0..1), time, phase, shield, revving }
  update(dt, s) {
    this.lean.rotation.set(s.pitch, 0, s.lean, 'YXZ');
    this.wheelSpin += (s.speed / WHEEL_R) * dt;
    this.frontWheel.rotation.x = this.wheelSpin;
    this.rearWheel.rotation.x = this.wheelSpin;
    const b = s.boost;
    this.mats.accent.color.copy(this.accentBase || (this.accentBase = this.mats.accent.color.clone())).multiplyScalar(1 + b * 0.6);
    this.mats.wheel.emissiveIntensity = 2.0 + b * 2.0;
    for (const f of this.flames) {
      f.material.opacity = b * (0.5 + Math.random() * 0.25);
      const sc = 0.3 + b * (0.6 + Math.random() * 0.35);
      f.scale.set(sc, sc, 1);
    }
    this.flare.material.opacity = 0.55 + Math.sin(s.time * 31) * 0.04;
    if (s.phase) {
      this.ghost.visible = true;
      this.ghostMat.opacity = 0.25 + Math.sin(s.time * 30) * 0.15;
      for (const m of this.meshes) m.visible = Math.sin(s.time * 47) > -0.3;
    } else if (this.ghost.visible) {
      this.ghost.visible = false;
      for (const m of this.meshes) m.visible = true;
    }
    this.shield.visible = !!s.shield;
    if (s.shield) this.shield.material.uniforms.uTime.value = s.time;
    if (this.light) this.light.intensity = 9 + b * 8;
  }

  setBeamVisible(v) { this.beam.visible = v; }

  dispose() {
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    for (const m of Object.values(this.mats)) m.dispose();
    this.ghostMat.dispose();
    this.beam.material.dispose();
    this.shield.material.dispose();
    this.flare.material.dispose();
    this.flames.forEach((f) => f.material.dispose());
  }
}

export const BIKE_DIMS = { wheelR: WHEEL_R, axle: AXLE };
