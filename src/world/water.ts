import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { LANE_WIDTH, POOL_LENGTH } from '../types';
import { HALL, POOL_HALF_WIDTH } from './palette';
import { rng } from './build';
import { MEDIUM_PARS, SUN_DIR } from './waterMedium';

const SIM_W = 224;
const SIM_H = 300;
const SIM_STEP = 1 / 60;
const MAX_SPLATS = 40;

/** Uniforms and functions for anything that has to follow the moving surface. */
export const WATER_FIELD_GLSL = /* glsl */ `
  uniform sampler2D uField;   // r height, g velocity, b foam
  uniform sampler2D uRipple;  // rg slope, b bubbles, a clouds
  uniform float uTime;

  vec2 fieldUv(vec2 p) {
    return vec2(p.x / ${(POOL_HALF_WIDTH * 2).toFixed(3)} + 0.5, p.y / ${POOL_LENGTH.toFixed(1)});
  }
  float swell(vec2 p) {
    return 0.011 * sin(p.x * 1.7 + p.y * 1.1 + uTime * 1.7)
         + 0.009 * sin(p.y * 2.3 - p.x * 0.9 - uTime * 2.0)
         + 0.006 * sin(p.x * 3.4 - p.y * 2.7 + uTime * 2.7);
  }
  float surfaceHeight(vec2 p) {
    return swell(p) + clamp(texture2D(uField, fieldUv(p)).r, -0.16, 0.2);
  }
  vec2 fieldSlope(vec2 p) {
    vec2 uv = fieldUv(p);
    vec2 e = vec2(1.0 / ${SIM_W}.0, 1.0 / ${SIM_H}.0);
    float l = texture2D(uField, uv - vec2(e.x, 0.0)).r, r = texture2D(uField, uv + vec2(e.x, 0.0)).r;
    float d = texture2D(uField, uv - vec2(0.0, e.y)).r, u = texture2D(uField, uv + vec2(0.0, e.y)).r;
    return clamp(vec2(r - l, u - d) * 6.0, -0.9, 0.9);
  }
  vec2 rippleSlope(vec2 p) {
    vec2 a = texture2D(uRipple, p * 0.21 + uTime * vec2(0.013, 0.021)).rg - 0.5;
    vec2 b = texture2D(uRipple, p.yx * 0.47 - uTime * vec2(0.031, 0.017)).gr - 0.5;
    return a * 0.42 + b * 0.26;
  }
`;

/** Tileable ripple slopes plus two noises for breaking up foam. */
function rippleTexture(): THREE.DataTexture {
  const n = 256;
  const rand = rng(7);
  const waves = Array.from({ length: 34 }, () => {
    const k = 2 + Math.floor(rand() * 11);
    const a = rand() * Math.PI * 2;
    const kx = Math.round(Math.cos(a) * k);
    const ky = Math.round(Math.sin(a) * k);
    return { kx, ky, phase: rand() * 6.283, amp: 1 / (1 + Math.hypot(kx, ky)) ** 1.25 };
  });
  const cells = (count: number) => Array.from({ length: count * count }, () => [rand(), rand()]);
  const grids = [{ c: 14, pts: cells(14) }, { c: 31, pts: cells(31) }];
  const worley = (u: number, v: number, g: (typeof grids)[number]): number => {
    const x = u * g.c, y = v * g.c, ix = Math.floor(x), iy = Math.floor(y);
    let best = 9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = ix + dx, cy = iy + dy;
      const p = g.pts[((cy + g.c) % g.c) * g.c + ((cx + g.c) % g.c)];
      best = Math.min(best, (cx + p[0] - x) ** 2 + (cy + p[1] - y) ** 2);
    }
    return Math.sqrt(best);
  };
  const sx = new Float32Array(n * n), sy = new Float32Array(n * n), h = new Float32Array(n * n);
  let peak = 0, top = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let dx = 0, dy = 0, hh = 0;
    for (const w of waves) {
      const ph = ((w.kx * x + w.ky * y) / n) * Math.PI * 2 + w.phase;
      const c = Math.cos(ph) * w.amp;
      dx += c * w.kx; dy += c * w.ky; hh += Math.sin(ph) * w.amp;
    }
    const i = y * n + x;
    sx[i] = dx; sy[i] = dy; h[i] = hh;
    peak = Math.max(peak, Math.abs(dx), Math.abs(dy)); top = Math.max(top, Math.abs(hh));
  }
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x;
    const bubbles = 0.6 * worley(x / n, y / n, grids[0]) + 0.4 * worley(x / n, y / n, grids[1]);
    data[i * 4] = (sx[i] / peak) * 127 + 128;
    data[i * 4 + 1] = (sy[i] / peak) * 127 + 128;
    data[i * 4 + 2] = Math.min(255, bubbles * 255);
    data[i * 4 + 3] = (h[i] / top) * 127 + 128;
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** The pool surface plus the small wave/foam simulation that the swimmers disturb. */
export class Water {
  readonly mesh: THREE.Mesh;
  /** Shared with the pool floor and the lane ropes. */
  readonly uniforms: { uField: THREE.IUniform; uRipple: THREE.IUniform; uTime: THREE.IUniform };

  private targets: THREE.WebGLRenderTarget[];
  private front = 0;
  private quad: FullScreenQuad;
  private simMaterial: THREE.ShaderMaterial;
  private splats: THREE.Vector4[] = [];
  private foams = new Float32Array(MAX_SPLATS);
  private count = 0;
  private pending = 0;
  private material: THREE.ShaderMaterial;

  constructor() {
    const make = () => new THREE.WebGLRenderTarget(SIM_W, SIM_H, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    this.targets = [make(), make()];
    for (let i = 0; i < MAX_SPLATS; i++) this.splats.push(new THREE.Vector4());

    this.uniforms = {
      uField: { value: this.targets[0].texture },
      uRipple: { value: rippleTexture() },
      uTime: { value: 0 },
    };

    this.simMaterial = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
      uniforms: {
        uPrev: { value: null }, uCount: { value: 0 },
        uSplats: { value: this.splats }, uFoams: { value: this.foams },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform sampler2D uPrev;
        uniform int uCount;
        uniform vec4 uSplats[${MAX_SPLATS}];
        uniform float uFoams[${MAX_SPLATS}];
        void main() {
          vec2 e = vec2(1.0 / ${SIM_W}.0, 1.0 / ${SIM_H}.0);
          vec4 c = texture2D(uPrev, vUv);
          vec4 n = texture2D(uPrev, vUv + vec2(e.x, 0.0)) + texture2D(uPrev, vUv - vec2(e.x, 0.0))
                 + texture2D(uPrev, vUv + vec2(0.0, e.y)) + texture2D(uPrev, vUv - vec2(0.0, e.y));
          n *= 0.25;
          float h = c.r, v = c.g;
          v += (n.r - h) * 0.42;
          v *= 0.982;
          vec2 p = vec2((vUv.x - 0.5) * ${(POOL_HALF_WIDTH * 2).toFixed(3)}, vUv.y * ${POOL_LENGTH.toFixed(1)});
          // The ropes are there to eat waves.
          float rope = abs(fract(p.x / ${LANE_WIDTH.toFixed(2)} + 0.5) - 0.5) * ${LANE_WIDTH.toFixed(2)};
          v *= mix(0.9, 1.0, smoothstep(0.0, 0.16, rope));
          float foam = mix(c.b, n.b, 0.06) * 0.9875 - 0.0008;
          for (int i = 0; i < ${MAX_SPLATS}; i++) {
            if (i >= uCount) break;
            vec4 s = uSplats[i];
            vec2 d = p - s.xy;
            float g = exp(-dot(d, d) / (s.z * s.z));
            v += s.w * g;
            foam = max(foam, uFoams[i] * smoothstep(0.02, 0.9, g));
          }
          h = clamp((h + v) * 0.996, -0.3, 0.35);
          gl_FragColor = vec4(h, clamp(v, -0.2, 0.2), clamp(foam, 0.0, 1.2), 1.0);
        }`,
    });
    this.quad = new FullScreenQuad(this.simMaterial);

    const geo = new THREE.PlaneGeometry(POOL_HALF_WIDTH * 2, POOL_LENGTH, 128, 172);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, POOL_LENGTH / 2);

    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true,
      uniforms: {
        ...this.uniforms,
        uEnv: { value: null },
        fogColor: { value: new THREE.Color() }, fogNear: { value: 0 }, fogFar: { value: 0 },
      },
      vertexShader: /* glsl */ `
        ${WATER_FIELD_GLSL}
        varying vec3 vWaterPos;
        void main() {
          vec3 p = position;
          p.y += surfaceHeight(p.xz);
          vWaterPos = p;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${WATER_FIELD_GLSL}
        ${MEDIUM_PARS}
        uniform samplerCube uEnv;
        const vec3 SUN = vec3(${SUN_DIR.toArray().map((v) => v.toFixed(4)).join(',')});

        // Reflections come from one cube shot of the hall, corrected for where we are in it.
        vec3 hall(vec3 from, vec3 dir) {
          vec3 lo = vec3(-${HALL.halfWidth}.0, -3.0, ${HALL.minZ}.0), hi = vec3(${HALL.halfWidth}.0, 13.0, ${HALL.maxZ}.0);
          vec3 t = max((lo - from) / dir, (hi - from) / dir);
          vec3 hit = from + dir * min(t.x, min(t.y, t.z)) - vec3(0.0, 1.5, ${(POOL_LENGTH / 2).toFixed(1)});
          return textureCube(uEnv, hit).rgb;
        }

        void main() {
          vec2 P = vWaterPos.xz;
          vec3 toEye = cameraPosition - vWaterPos;
          float dist = length(toEye);
          vec3 V = toEye / dist;
          vec4 field = texture2D(uField, fieldUv(P));
          float calm = 1.0 / (1.0 + dist * 0.035);
          vec2 slope = rippleSlope(P) * mix(0.55, 1.0, calm) + fieldSlope(P) * 0.8;
          vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

          float bubbles = texture2D(uRipple, P * 0.42 + slope * 0.05).b;
          float clouds = texture2D(uRipple, P * 0.11 - uTime * 0.006).a;
          float f = field.b * (0.6 + 0.8 * clouds);
          // Thin foam is a lace of bubble walls, thick foam closes up.
          float fine = texture2D(uRipple, P * 1.15 - slope * 0.04).b;
          float web = bubbles * 0.62 + fine * 0.55;
          float foam = smoothstep(0.98 - f * 0.8, 1.42 - f * 0.8, web + 0.2) * smoothstep(0.02, 0.2, f);
          float lace = smoothstep(0.04, 0.8, f) * 0.34;

          vec3 col; float alpha;
          if (cameraPosition.y > vWaterPos.y) {
            vec3 Nr = normalize(vec3(N.x * 0.7, N.y, N.z * 0.7));
            float cosV = max(dot(N, V), 0.03);
            float F = 0.022 + 0.978 * pow(1.0 - cosV, 5.0);
            F = min(F, 0.72);
            vec3 R = reflect(-V, Nr); R.y = abs(R.y) + 0.02;
            vec3 refl = hall(vWaterPos, normalize(R));
            float spec = pow(max(dot(reflect(-V, N), SUN), 0.0), 420.0);
            vec3 body = fogColor * 1.35 + vec3(0.02, 0.09, 0.1) * clamp(field.r * 9.0 + 0.3, 0.0, 1.5);
            alpha = F + 0.055;
            col = mix(body, refl, F / alpha);
            float glint = min(spec * 2.6, 0.9);
            col = mix(col, vec3(4.2, 3.7, 3.0), glint);
            alpha = max(alpha, glint);
          } else {
            // From below: the world above squeezed into a bright window, a mirror of the pool around it.
            vec3 I = -V;
            vec3 T = refract(I, -normalize(vec3(N.x * 0.8, N.y, N.z * 0.8)), 1.333);
            float window = smoothstep(0.0, 0.35, T.y);
            vec3 above = hall(vWaterPos, normalize(T + vec3(0.0, 0.001, 0.0))) * vec3(0.8, 1.0, 1.05) + vec3(0.02, 0.1, 0.12);
            vec3 mirror = fogColor * (1.15 + 1.9 * max(0.0, slope.x * 0.9 + slope.y * 0.6)) + vec3(0.0, 0.05, 0.06);
            col = mix(mirror, above, window);
            alpha = 0.97;
          }
          float w = clamp(foam + lace, 0.0, 1.0);
          vec3 foamCol = cameraPosition.y > vWaterPos.y ? vec3(1.05, 1.1, 1.12) : vec3(0.45, 0.75, 0.8);
          foamCol *= 0.74 + 0.34 * web;
          foamCol *= 0.72 + 0.28 * clamp(N.y + dot(N.xz, SUN.xz) * 1.5, 0.0, 1.3);
          col = mix(col, foamCol, w * 0.92);
          alpha = max(alpha, w * 0.92);
          if (cameraPosition.y < 0.0) col = mix(fogColor, col, exp(-dist * vec3(0.3, 0.062, 0.042)));
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  setEnvironment(cube: THREE.CubeTexture): void {
    this.material.uniforms.uEnv.value = cube;
  }

  /** Push the surface (impulse > 0 lifts it) and lay foam 0..1 there. */
  splat(x: number, z: number, radius: number, impulse: number, foam: number): void {
    if (this.count >= MAX_SPLATS) return;
    this.splats[this.count].set(x, z, radius, impulse);
    this.foams[this.count++] = foam;
  }

  clear(renderer: THREE.WebGLRenderer): void {
    const old = renderer.getRenderTarget();
    const color = renderer.getClearColor(new THREE.Color());
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    for (const t of this.targets) {
      renderer.setRenderTarget(t);
      renderer.clear();
    }
    renderer.setClearColor(color, alpha);
    renderer.setRenderTarget(old);
    this.count = 0;
  }

  update(renderer: THREE.WebGLRenderer, time: number, dt: number): void {
    this.uniforms.uTime.value = time;
    this.pending = Math.min(this.pending + dt, SIM_STEP * 3);
    if (this.pending < SIM_STEP) return;
    const old = renderer.getRenderTarget();
    const u = this.simMaterial.uniforms;
    u.uCount.value = this.count;
    while (this.pending >= SIM_STEP) {
      this.pending -= SIM_STEP;
      u.uPrev.value = this.targets[this.front].texture;
      this.front ^= 1;
      renderer.setRenderTarget(this.targets[this.front]);
      this.quad.render(renderer);
      u.uCount.value = 0;
    }
    this.count = 0;
    renderer.setRenderTarget(old);
    this.uniforms.uField.value = this.targets[this.front].texture;
  }
}
