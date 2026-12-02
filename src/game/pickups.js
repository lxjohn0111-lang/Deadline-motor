// Holographic power-up pickups that spawn at map-defined spots.
import * as THREE from 'three';
import { POWERUPS, POWERUP_IDS } from './catalog.js';
import { glyphTexture } from '../graphics/textures.js';
import { pick, rand } from '../core/utils.js';

const WEIGHTS = { boost: 3, phase: 2, pulse: 2, overdrive: 2, shield: 2, longline: 1.5 };

function weightedType() {
  const total = POWERUP_IDS.reduce((s, k) => s + WEIGHTS[k], 0);
  let r = Math.random() * total;
  for (const k of POWERUP_IDS) { r -= WEIGHTS[k]; if (r <= 0) return k; }
  return 'boost';
}

export class Pickups {
  constructor(scene, arena) {
    this.scene = scene;
    this.arena = arena;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.items = [];
    const coreGeo = new THREE.OctahedronGeometry(0.55, 0);
    const ringGeo = new THREE.TorusGeometry(1.0, 0.04, 6, 48);
    const beamGeo = new THREE.CylinderGeometry(0.6, 1.1, 14, 24, 1, true);
    beamGeo.translate(0, 7, 0);
    const padGeo = new THREE.RingGeometry(1.1, 1.5, 48).rotateX(-Math.PI / 2);
    this.geos = [coreGeo, ringGeo, beamGeo, padGeo];
    for (const spot of arena.def.pickups) {
      const y = arena.groundAt(spot.x, spot.z, (spot.y || 0) + 0.5) ?? (spot.y || 0);
      const g = new THREE.Group();
      g.position.set(spot.x, y, spot.z);
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.y = 1.4;
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring1 = new THREE.Mesh(ringGeo, ringMat);
      ring1.position.y = 1.4;
      const ring2 = new THREE.Mesh(ringGeo, ringMat);
      ring2.position.y = 1.4;
      ring2.scale.setScalar(0.75);
      const beamMat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color() }, uTime: { value: 0 }, uAlpha: { value: 1 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
        fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uAlpha; varying vec2 vUv;
          void main(){ float a = (1.0 - vUv.y) * 0.35 * (0.7 + 0.3*sin(vUv.y*30.0 - uTime*6.0)); gl_FragColor = vec4(uColor * a * 2.0 * uAlpha, 1.0); }`,
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      const pad = new THREE.Mesh(padGeo, ringMat);
      pad.position.y = 0.05;
      const icon = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      icon.position.y = 2.9;
      icon.scale.set(1.3, 1.3, 1);
      g.add(core, ring1, ring2, beam, pad, icon);
      this.group.add(g);
      this.items.push({ g, core, ring1, ring2, beam, pad, icon, coreMat, ringMat, beamMat, x: spot.x, y, z: spot.z, type: null, active: false, timer: rand(0.5, 3) });
    }
  }

  reset() {
    for (const it of this.items) {
      it.active = false;
      it.g.visible = false;
      it.timer = rand(1.5, 5);
    }
  }

  _activate(it) {
    it.type = weightedType();
    const def = POWERUPS[it.type];
    const c = new THREE.Color(def.color);
    it.coreMat.color.copy(c).multiplyScalar(2.5);
    it.ringMat.color.copy(c).multiplyScalar(2);
    it.beamMat.uniforms.uColor.value.copy(c);
    it.icon.material.map = glyphTexture(def.glyph);
    it.icon.material.color.copy(c).multiplyScalar(2);
    it.icon.material.needsUpdate = true;
    it.active = true;
    it.spawnT = 0;
    it.g.visible = true;
  }

  update(dt, time, racing) {
    for (const it of this.items) {
      if (!it.active) {
        if (racing) {
          it.timer -= dt;
          if (it.timer <= 0) this._activate(it);
        }
        continue;
      }
      it.spawnT = Math.min(1, it.spawnT + dt * 2);
      const s = 0.2 + 0.8 * it.spawnT;
      it.g.scale.setScalar(s);
      it.core.rotation.y += dt * 2.2;
      it.core.rotation.x = Math.sin(time * 1.3) * 0.3;
      it.core.position.y = 1.4 + Math.sin(time * 2.4 + it.x) * 0.18;
      it.ring1.rotation.x = time * 1.7;
      it.ring1.rotation.y = time * 0.9;
      it.ring2.rotation.y = -time * 1.4;
      it.ring2.rotation.z = time * 1.1;
      it.icon.position.y = 2.9 + Math.sin(time * 2.4 + it.x) * 0.18;
      it.beamMat.uniforms.uTime.value = time;
    }
  }

  // Returns the collected item type or null.
  tryCollect(bike) {
    for (const it of this.items) {
      if (!it.active) continue;
      const dx = bike.x - it.x, dz = bike.z - it.z, dy = bike.y - it.y;
      if (dx * dx + dz * dz < 2.8 * 2.8 && Math.abs(dy) < 3) {
        it.active = false;
        it.g.visible = false;
        it.timer = rand(6, 11);
        return { type: it.type, x: it.x, y: it.y, z: it.z };
      }
    }
    return null;
  }

  activeList() { return this.items.filter((i) => i.active); }

  dispose() {
    this.scene.remove(this.group);
    for (const it of this.items) {
      it.coreMat.dispose(); it.ringMat.dispose(); it.beamMat.dispose(); it.icon.material.dispose();
    }
    this.geos.forEach((g) => g.dispose());
  }
}

export { pick };
