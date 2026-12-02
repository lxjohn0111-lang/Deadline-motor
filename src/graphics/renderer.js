// WebGL renderer, quality presets and the post-processing chain.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);

export const QUALITY = {
  low: { name: 'low', pixelRatio: () => Math.min(dpr(), 1) * 0.75, shadows: false, shadowSize: 512, reflections: false, msaa: 0, fxaa: true, particles: 0.45, bikeLights: false, bloomStrength: 0.85, low: true },
  medium: { name: 'medium', pixelRatio: () => Math.min(dpr(), 1), shadows: true, shadowSize: 1024, reflections: false, msaa: 0, fxaa: true, particles: 0.7, bikeLights: true, bloomStrength: 0.9 },
  high: { name: 'high', pixelRatio: () => Math.min(dpr(), 1.5), shadows: true, shadowSize: 2048, reflections: true, reflScale: 0.5, msaa: 4, fxaa: false, particles: 1, bikeLights: true, bloomStrength: 0.95 },
  ultra: { name: 'ultra', pixelRatio: () => dpr(), shadows: true, shadowSize: 4096, reflections: true, reflScale: 0.7, msaa: 4, fxaa: false, particles: 1.25, bikeLights: true, bloomStrength: 1.0 },
};
export const QUALITY_ORDER = ['low', 'medium', 'high', 'ultra'];

// Removes NaN / Inf pixels (and clamps extreme HDR values) before bloom. A single bad pixel would
// otherwise be smeared by the bloom blur across the whole screen and turn it black on some GPUs.
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      bool bad = any(isnan(c)) || any(isinf(c)) || c.r != c.r || c.g != c.g || c.b != c.b;
      c = bad ? vec3(0.0) : clamp(c, vec3(0.0), vec3(48.0));
      gl_FragColor = vec4(c, 1.0);
    }`,
};

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uCA: { value: 1 },
    uDanger: { value: 0 },
    uFlash: { value: 0 },
    uDesat: { value: 0 },
    uSlowmo: { value: 0 },
    uAspect: { value: 1 },
    uZoneTint: { value: 0 },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uSpeed; uniform float uCA; uniform float uDanger;
    uniform float uFlash; uniform float uDesat; uniform float uSlowmo; uniform float uAspect; uniform float uZoneTint;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 7.31) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r = length(c * vec2(uAspect, 1.0));
      // radial speed blur
      float blur = (uSpeed * 0.035 + uSlowmo * 0.02) * smoothstep(0.15, 0.75, r);
      vec3 col = vec3(0.0);
      const int N = 8;
      for (int i = 0; i < N; i++) {
        float k = float(i) / float(N - 1);
        col += texture2D(tDiffuse, uv - c * blur * k).rgb;
      }
      col /= float(N);
      // chromatic aberration toward the edges
      float ca = uCA * (0.0015 + uSpeed * 0.004 + uSlowmo * 0.003) * r * r * 4.0;
      col.r = mix(col.r, texture2D(tDiffuse, uv - c * ca).r, 0.85);
      col.b = mix(col.b, texture2D(tDiffuse, uv + c * ca).b, 0.85);
      // filmic grade: cool shadows, warm highlights, gentle contrast
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(0.92, 1.0, 1.12), (1.0 - smoothstep(0.0, 0.5, l)) * 0.35);
      col = mix(col, col * vec3(1.06, 1.0, 0.94), smoothstep(0.6, 2.0, l) * 0.3);
      col = mix(vec3(l), col, 1.08 - uDesat * 0.9);
      // vignette
      float vig = smoothstep(0.95, 0.35, r);
      col *= mix(0.55, 1.0, vig);
      // danger / zone tint
      col += vec3(0.5, 0.02, 0.03) * uDanger * smoothstep(0.35, 0.85, r);
      col = mix(col, col * vec3(1.3, 0.7, 0.7), uZoneTint * smoothstep(0.3, 0.9, r));
      // flash
      col += vec3(1.0, 0.95, 0.9) * uFlash;
      // grain
      col += (hash(uv * 913.0) - 0.5) * 0.018 * (0.6 + l);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.r = r;
    // Half-float (HDR) targets need a color-buffer-float extension; without it an HDR target is
    // incomplete and everything renders black, so fall back to 8-bit targets.
    const ext = r.extensions;
    this.hdr = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    this.targetType = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.quality = QUALITY.high;
    this.width = 1; this.height = 1;
  }

  setQuality(q) {
    this.quality = q;
    this.r.shadowMap.enabled = q.shadows;
    this.buildComposer();
    this.resize();
  }

  buildComposer() {
    if (this.composer) {
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
      this.bloom?.dispose();
    }
    const q = this.quality;
    const rt = new THREE.WebGLRenderTarget(16, 16, { type: this.targetType, samples: q.msaa });
    this.composer = new EffectComposer(this.r, rt);
    this.renderPass = new RenderPass(null, null);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(new ShaderPass(SanitizeShader));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), q.bloomStrength * (this.bloomScale ?? 0.55), 0.5, 0.9);
    this.composer.addPass(this.bloom);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());
    if (q.fxaa) {
      this.fxaa = new FXAAPass();
      this.composer.addPass(this.fxaa);
    } else this.fxaa = null;
  }

  // Per-arena bloom (bright themes get less glow so nothing burns the eyes).
  setBloom(scale) {
    this.bloomScale = scale;
    if (this.bloom) this.bloom.strength = this.quality.bloomStrength * scale;
  }

  resize() {
    const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
    this.width = w; this.height = h;
    const pr = this.quality.pixelRatio();
    this.pixelRatio = pr;
    this.r.setPixelRatio(pr);
    this.r.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.final.uniforms.uAspect.value = w / h;
    }
  }

  render(scene, camera) {
    if (this.direct) {
      // compatibility path: no post-processing at all
      this.r.setRenderTarget(null);
      this.r.render(scene, camera);
      return;
    }
    this.renderPass.scene = scene;
    this.renderPass.camera = camera;
    this.composer.render();
  }

  // Samples a 3x3 grid of the frame just drawn. True when everything is (near) black.
  probeBlack() {
    const gl = this.r.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const px = this._px || (this._px = new Uint8Array(4));
    let max = 0;
    for (let i = 1; i <= 3; i++) {
      for (let j = 1; j <= 3; j++) {
        gl.readPixels(Math.floor((w * i) / 4), Math.floor((h * j) / 4), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        max = Math.max(max, px[0], px[1], px[2]);
      }
    }
    return max < 4;
  }

  gpuName() {
    try {
      const gl = this.r.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch (_) { return 'unknown GPU'; }
  }
}
