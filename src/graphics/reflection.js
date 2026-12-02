// Planar reflection at y = 0 rendered into a half-resolution target. The floor shader samples it
// with roughness-dependent blur and normal-map distortion for a wet-asphalt look.
import * as THREE from 'three';

export class PlanarReflection {
  constructor(renderer, type = THREE.HalfFloatType) {
    this.renderer = renderer;
    this.enabled = true;
    this.scale = 0.5;
    this.target = new THREE.WebGLRenderTarget(16, 16, { type, samples: 0 });
    this.target.texture.generateMipmaps = false;
    this.camera = new THREE.PerspectiveCamera();
    this.textureMatrix = new THREE.Matrix4();
    this.hidden = []; // meshes hidden during reflection render (the floors themselves)
    this.uniforms = {
      tReflect: { value: this.target.texture },
      uReflMatrix: { value: this.textureMatrix },
      uReflStrength: { value: 1 },
      uReflTexel: { value: new THREE.Vector2(1 / 16, 1 / 16) },
    };
    this._plane = new THREE.Plane();
    this._clip = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._normal = new THREE.Vector3(0, 1, 0);
    this._camPos = new THREE.Vector3();
    this._rot = new THREE.Matrix4();
    this._look = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._view = new THREE.Vector3();
    this._planePos = new THREE.Vector3(0, 0, 0);
  }

  setSize(w, h) {
    const rw = Math.max(16, Math.floor(w * this.scale));
    const rh = Math.max(16, Math.floor(h * this.scale));
    this.target.setSize(rw, rh);
    this.uniforms.uReflTexel.value.set(1 / rw, 1 / rh);
  }

  update(scene, camera) {
    this.rendered = false;
    if (!this.enabled) {
      this.uniforms.uReflStrength.value = 0;
      return;
    }
    this.uniforms.uReflStrength.value = 1;
    const rc = this.camera;
    const normal = this._normal;
    const planePos = this._planePos;
    this._camPos.setFromMatrixPosition(camera.matrixWorld);
    if (this._camPos.y < planePos.y + 0.05) { this.uniforms.uReflStrength.value = 0; return; }

    this._view.subVectors(planePos, this._camPos);
    this._view.reflect(normal).negate();
    this._view.add(planePos);

    this._rot.extractRotation(camera.matrixWorld);
    this._look.set(0, 0, -1).applyMatrix4(this._rot).add(this._camPos);
    this._target.subVectors(planePos, this._look);
    this._target.reflect(normal).negate();
    this._target.add(planePos);

    rc.position.copy(this._view);
    rc.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(normal);
    rc.lookAt(this._target);
    rc.far = camera.far;
    rc.near = camera.near;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(camera.projectionMatrix);
    rc.projectionMatrix.elements[8] *= -1;
    rc.projectionMatrix.elements[12] *= -1;

    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.textureMatrix.multiply(rc.projectionMatrix);
    this.textureMatrix.multiply(rc.matrixWorldInverse);

    // Oblique near-plane clipping so nothing below the floor leaks into the reflection.
    this._plane.setFromNormalAndCoplanarPoint(normal, planePos);
    this._plane.applyMatrix4(rc.matrixWorldInverse);
    const clip = this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const pm = rc.projectionMatrix;
    const q = this._q;
    q.x = (Math.sign(clip.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clip.multiplyScalar(2.0 / clip.dot(q));
    pm.elements[2] = clip.x;
    pm.elements[6] = clip.y;
    pm.elements[10] = clip.z + 1.0 - 0.003;
    pm.elements[14] = clip.w;

    // Directional shadow maps don't depend on the viewing camera, so this pass also refreshes the
    // shadow map; the main pass then skips it (see Game.renderFrame).
    const r = this.renderer;
    const prevTarget = r.getRenderTarget();
    for (const m of this.hidden) m.visible = false;
    r.setRenderTarget(this.target);
    r.clear();
    r.render(scene, rc);
    for (const m of this.hidden) m.visible = true;
    r.setRenderTarget(prevTarget);
    this.rendered = true;
  }
}

// Patches a MeshStandardMaterial into the arena floor shader: procedural paint markings, neon lines,
// wetness, collapse-zone overlay and planar reflections.
export function makeFloorMaterial(theme, marks, detail, reflection, zoneUniforms, opts = {}) {
  const f = theme.floor;
  const mat = new THREE.MeshStandardMaterial({
    color: f.base,
    roughness: f.rough,
    metalness: 0.15,
    normalMap: detail.normal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    envMapIntensity: 0.9,
  });
  const reflective = opts.reflective !== false && reflection;
  const uniforms = {
    tDetail: { value: detail.detail },
    uBase2: { value: new THREE.Color(f.base2) },
    uPaint: { value: new THREE.Color(f.paint) },
    uNeon: { value: new THREE.Color(f.neon) },
    uNeonI: { value: f.neonI ?? 1 },
    uTile: { value: 1 / f.tile },
    uWet: { value: f.wet },
    uMarkMode: { value: marks.mode },
    uHalf: { value: new THREE.Vector2(marks.halfX || marks.half, marks.half) },
    uInner: { value: marks.inner || 0 },
    uCenters: { value: new THREE.Vector2(...(marks.centers || [0, 0])) },
    uTime: { value: 0 },
    ...zoneUniforms,
  };
  if (reflective) Object.assign(uniforms, reflection.uniforms);
  mat.userData.uniforms = uniforms;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.defines = shader.defines || {};
    if (reflective) shader.defines.USE_PLANAR_REFL = '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        #ifdef USE_PLANAR_REFL
        uniform mat4 uReflMatrix; varying vec4 vReflCoord;
        #endif`)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 wPosF = modelMatrix * vec4(transformed, 1.0);
        vWPos = wPosF.xyz;
        #ifdef USE_PLANAR_REFL
        vReflCoord = uReflMatrix * wPosF;
        #endif`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        uniform sampler2D tDetail; uniform vec3 uBase2; uniform vec3 uPaint; uniform vec3 uNeon; uniform float uNeonI;
        uniform float uTile; uniform float uWet; uniform int uMarkMode; uniform vec2 uHalf; uniform float uInner;
        uniform vec2 uCenters; uniform float uTime;
        uniform vec2 uZoneCenter; uniform float uZoneRadius; uniform float uZoneActive;
        #ifdef USE_PLANAR_REFL
        uniform sampler2D tReflect; uniform float uReflStrength; uniform vec2 uReflTexel; varying vec4 vReflCoord;
        #endif
        float lineAA(float d, float w) { float fw = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - fw, w + fw, abs(d)); }
        float dashAA(float along, float period, float duty) { float f = fract(along / period); return step(f, duty); }
        // returns x: paint mask, y: neon mask
        vec2 markings(vec2 p) {
          float paint = 0.0; float neon = 0.0;
          // subtle panel seams everywhere
          vec2 seam = abs(fract(p / 12.0 + 0.5) - 0.5) * 12.0;
          float seams = max(lineAA(seam.x, 0.04), lineAA(seam.y, 0.04));
          if (uMarkMode == 0) {
            vec2 a = abs(p);
            vec2 e = uHalf - a; // distance to edges
            paint += lineAA(e.x - 5.0, 0.35) * step(e.y, uHalf.y) * step(5.0, e.y);
            paint += lineAA(e.y - 5.0, 0.35) * step(5.0, e.x);
            paint += lineAA(p.x, 0.25) * dashAA(p.y, 9.0, 0.55) * step(6.0, e.y);
            paint += lineAA(p.y, 0.25) * dashAA(p.x, 9.0, 0.55) * step(6.0, e.x);
            float r = length(p);
            paint += lineAA(r - 26.0, 0.35) + lineAA(r - 30.0, 0.18);
            // diagonal hazard hatch near the deck edges
            float edgeZone = step(min(e.x, e.y), 3.6) * step(1.0, min(e.x, e.y));
            paint += edgeZone * step(0.5, fract((p.x + p.y) / 3.0)) * 0.9;
            neon += lineAA(min(e.x, e.y) - 0.5, 0.12);
            neon += lineAA(r - 28.0, 0.08) * 0.6;
          } else if (uMarkMode == 1) {
            float r = length(p);
            float ang = atan(p.y, p.x);
            paint += lineAA(r - (uInner + 5.0), 0.35) + lineAA(uHalf.y - 5.0 - r, 0.35);
            paint += lineAA(r - (uInner + uHalf.y) * 0.5, 0.22) * dashAA(ang * r, 8.0, 0.5);
            float spoke = abs(fract(ang / 6.2831853 * 12.0 + 0.5) - 0.5) * 6.2831853 / 12.0 * r;
            paint += lineAA(spoke, 0.18) * step(uInner + 8.0, r) * step(r, uHalf.y - 8.0) * 0.7;
            neon += lineAA(r - uInner - 0.5, 0.12) + lineAA(uHalf.y - 0.5 - r, 0.12);
            neon += lineAA(r - (uInner + uHalf.y) * 0.5 - 3.0, 0.07) * 0.6;
          } else if (uMarkMode == 2) {
            vec2 a = abs(p);
            paint += lineAA(min(a.x, a.y) - 8.0, 0.3) * step(uHalf.x - 2.0, max(a.x, a.y));
            paint += lineAA(a.x - 13.0, 0.3) * step(uHalf.x, a.y) + lineAA(a.y - 13.0, 0.3) * step(uHalf.x, a.x);
            paint += lineAA(p.x, 0.22) * dashAA(p.y, 8.0, 0.5) * step(uHalf.x + 2.0, a.y);
            paint += lineAA(p.y, 0.22) * dashAA(p.x, 8.0, 0.5) * step(uHalf.x + 2.0, a.x);
            paint += lineAA(max(a.x, a.y) - (uHalf.x - 4.0), 0.35) * step(min(a.x, a.y), uHalf.x - 4.0) * step(17.0, min(a.x, a.y));
            neon += lineAA(max(a.x, a.y) - 16.0, 0.1) * 0.8;
            neon += lineAA(length(p) - 34.0, 0.08) * 0.6;
          } else if (uMarkMode == 3) {
            vec2 g = abs(fract(p / 20.0 + 0.5) - 0.5) * 20.0;
            neon += max(lineAA(g.x, 0.07), lineAA(g.y, 0.07)) * 0.7;
            vec2 a = abs(p); vec2 e = uHalf - a;
            paint += lineAA(min(e.x, e.y) - 4.0, 0.35);
            neon += lineAA(min(e.x, e.y) - 0.5, 0.12);
          } else if (uMarkMode == 4) {
            float r1 = length(p - vec2(uCenters.x, 0.0));
            float r2 = length(p - vec2(uCenters.y, 0.0));
            float r = min(r1, r2);
            paint += lineAA(uHalf.y - 5.0 - r, 0.35) + lineAA(r - 22.0, 0.3);
            neon += lineAA(uHalf.y - 0.5 - r, 0.12) + lineAA(r - 18.0, 0.08) * 0.8;
            float hex = abs(fract(atan(p.y, p.x - (r1 < r2 ? uCenters.x : uCenters.y)) / 6.2831853 * 6.0) - 0.5);
            paint += lineAA(hex * r, 0.2) * step(24.0, r) * step(r, uHalf.y - 8.0) * 0.6;
          } else if (uMarkMode == 6) {
            // city streets: blocks every 70 m, 22 m wide roads with dashed centre lines and zebra crossings
            vec2 c = (fract(p / 70.0 + 0.5) - 0.5) * 70.0;
            float inX = step(abs(c.x), 11.0), inZ = step(abs(c.y), 11.0);
            paint += lineAA(c.x, 0.16) * dashAA(p.y + 1.5, 6.0, 0.5) * (1.0 - inZ);
            paint += lineAA(c.y, 0.16) * dashAA(p.x + 1.5, 6.0, 0.5) * (1.0 - inX);
            paint += (lineAA(abs(c.x) - 10.3, 0.12) * (1.0 - inZ) + lineAA(abs(c.y) - 10.3, 0.12) * (1.0 - inX)) * 0.8;
            float cwz = step(11.8, abs(c.y)) * step(abs(c.y), 16.0) * inX * step(0.5, fract(c.x / 2.2));
            float cwx = step(11.8, abs(c.x)) * step(abs(c.x), 16.0) * inZ * step(0.5, fract(c.y / 2.2));
            paint += (cwz + cwx) * 0.9;
          } else if (uMarkMode == 7) {
            // pinball playfield art: lane arrows, rings around the bumper area, star inserts
            float r = length(p - vec2(0.0, 75.0));
            paint += lineAA(r - 34.0, 0.4) + lineAA(r - 38.0, 0.2);
            vec2 q = vec2(abs(p.x) - 30.0, mod(p.y + 150.0, 24.0) - 12.0);
            float arrow = lineAA(q.y - abs(q.x) * 0.9, 0.5) * step(abs(q.x), 4.5);
            neon += arrow * step(-110.0, p.y) * step(p.y, 40.0);
            vec2 st = (fract(p / 18.0 + 0.5) - 0.5) * 18.0;
            neon += smoothstep(1.3, 0.9, length(st)) * step(0.5, fract(sin(dot(floor(p / 18.0 + 0.5), vec2(12.9, 78.2))) * 43758.5)) * 0.5;
            paint += lineAA(abs(p.x) - 62.0, 0.3) * step(-120.0, p.y) * step(p.y, 100.0);
          } else if (uMarkMode == 8) {
            // countertop tiles with grout
            vec2 g = abs(fract(p / 6.0 + 0.5) - 0.5) * 6.0;
            paint += max(lineAA(g.x, 0.09), lineAA(g.y, 0.09));
          }
          paint = clamp(paint, 0.0, 1.0);
          return vec2(paint, clamp(neon, 0.0, 1.0) + seams * 0.0001);
        }
      `)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec4 det = texture2D(tDetail, vWPos.xz * uTile);
        vec4 det2 = texture2D(tDetail, vWPos.xz * uTile * 0.23 + 0.37);
        vec2 mk = markings(vWPos.xz);
        vec2 seamP = abs(fract(vWPos.xz / 12.0 + 0.5) - 0.5) * 12.0;
        float seam = max(lineAA(seamP.x, 0.035), lineAA(seamP.y, 0.035));
        vec3 baseCol = mix(uBase2, diffuseColor.rgb, clamp(det.r * 1.25 + (det2.r - 0.5) * 0.6, 0.0, 1.0));
        if (uMarkMode == 5) {
          // varnished wood planks
          float plank = floor(vWPos.z / 9.0);
          float off = fract(sin(plank * 12.9898) * 43758.5453) * 60.0;
          float grain = texture2D(tDetail, vec2((vWPos.x + off) * 0.004, vWPos.z * 0.11)).r;
          float rings = sin((vWPos.x + off) * 0.22 + grain * 14.0) * 0.5 + 0.5;
          baseCol = mix(uBase2, diffuseColor.rgb, clamp(grain * 0.9 + rings * 0.35, 0.0, 1.0));
          baseCol *= 0.88 + 0.24 * fract(sin(plank * 78.233) * 43758.5453);
          float pz = abs(fract(vWPos.z / 9.0 + 0.5) - 0.5) * 9.0;
          baseCol *= 1.0 - lineAA(pz, 0.04) * 0.55;
        } else if (uMarkMode == 8 || uMarkMode == 6) {
          baseCol *= 1.0 - seam * 0.1;
        } else {
          baseCol *= 1.0 - seam * 0.45;
        }
        float paintWear = smoothstep(0.25, 0.6, det.r + det2.b * 0.3);
        diffuseColor.rgb = mix(baseCol, uPaint * 0.7, mk.x * paintWear * 0.85);
        float wetMask = clamp(det2.g * 1.2 + det.g * 0.5, 0.0, 1.0) * uWet;
        diffuseColor.rgb *= 1.0 - wetMask * 0.35;
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (det.r - 0.5) * 0.25 + mk.x * 0.25 - wetMask * 0.3, 0.04, 1.0);
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += uNeon * mk.y * 2.2 * uNeonI;
        float zd = length(vWPos.xz - uZoneCenter) - uZoneRadius;
        if (uZoneActive > 0.5) {
          float outside = smoothstep(-0.5, 0.5, zd);
          float grid = max(lineAA(abs(fract(vWPos.x / 4.0) - 0.5) * 4.0, 0.06), lineAA(abs(fract(vWPos.z / 4.0) - 0.5) * 4.0, 0.06));
          float pulse = 0.6 + 0.4 * sin(uTime * 6.0 - zd * 0.4);
          totalEmissiveRadiance += vec3(1.0, 0.08, 0.05) * (outside * (0.25 + grid * 1.8) * pulse + lineAA(zd, 0.4) * 4.0);
          diffuseColor.rgb *= 1.0 - outside * 0.6;
        }
      `)
      .replace('#include <opaque_fragment>', `
        #ifdef USE_PLANAR_REFL
        {
          vec3 nv = normalize(vNormal);
          vec2 dist = (normal.xy - nv.xy) * 0.08 + (det.rg - 0.5) * 0.004;
          vec2 ruv = vReflCoord.xy / vReflCoord.w + dist;
          float blur = mix(1.0, 9.0, clamp(roughnessFactor * 2.2, 0.0, 1.0));
          vec2 o = uReflTexel * blur;
          vec3 refl = texture2D(tReflect, ruv).rgb * 0.36;
          refl += texture2D(tReflect, ruv + vec2(o.x, 0.0)).rgb * 0.16;
          refl += texture2D(tReflect, ruv - vec2(o.x, 0.0)).rgb * 0.16;
          refl += texture2D(tReflect, ruv + vec2(0.0, o.y * 1.6)).rgb * 0.16;
          refl += texture2D(tReflect, ruv - vec2(0.0, o.y * 1.6)).rgb * 0.16;
          vec3 vdir = normalize(vViewPosition);
          float fres = pow(1.0 - clamp(dot(nv, vdir), 0.0, 1.0), 3.0);
          float k = mix(0.12, 0.85, fres) * mix(0.35, 1.0, wetMask + (1.0 - roughnessFactor) * 0.6) * uReflStrength;
          k *= 1.0 - mk.x * 0.5;
          outgoingLight += refl * k;
        }
        #endif
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `floor-${reflective ? 1 : 0}`;
  return mat;
}
