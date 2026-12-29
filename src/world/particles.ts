import * as THREE from 'three';
import { MEDIUM_PARS } from './waterMedium';
import { DECK_Y, POOL_HALF_WIDTH } from './palette';
import { POOL_LENGTH } from '../types';

const MAX = 1800;
/** drop: ballistic water; mist: soft slow spray; bubble: rises; spark: golden drop of a perfect stroke. */
export type ParticleKind = 'drop' | 'mist' | 'bubble' | 'spark';
const KIND: Record<ParticleKind, number> = { drop: 0, mist: 1, bubble: 2, spark: 3 };

/** One pooled point cloud for every kind of spray. */
export class Particles {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  /** size, alpha, kind */
  private look = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private span = new Float32Array(MAX);
  private size = new Float32Array(MAX);
  private next = 0;
  private live = 0;
  private uniforms = {
    uScale: { value: 500 },
    fogColor: { value: new THREE.Color() }, fogNear: { value: 0 }, fogFar: { value: 0 },
  };

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLook', new THREE.BufferAttribute(this.look, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true, uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec3 aLook;
        uniform float uScale;
        varying vec3 vWaterPos;
        varying vec2 vLook;
        void main() {
          vWaterPos = position;
          vLook = aLook.yz;
          vec4 mv = viewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float px = aLook.x * uScale / max(-mv.z, 0.05);
          // Tiny drops fade instead of flickering below a pixel.
          vLook.x *= min(1.0, px / 1.6) * smoothstep(0.15, 0.6, -mv.z);
          gl_PointSize = aLook.y <= 0.0 ? 0.0 : clamp(px, 1.6, 160.0);
          if (aLook.y <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${MEDIUM_PARS}
        varying vec2 vLook;
        void main() {
          vec2 q = gl_PointCoord * 2.0 - 1.0;
          float r = dot(q, q);
          if (r > 1.0) discard;
          float k = vLook.y;
          vec3 col; float a;
          if (k < 0.5) {
            float hi = smoothstep(0.35, 0.0, length(q - vec2(-0.3, -0.35)));
            col = vec3(0.72, 0.9, 0.98) + hi * 1.6; a = 0.55 + 0.45 * hi;
            a *= smoothstep(1.0, 0.7, r);
          } else if (k < 1.5) { col = vec3(1.0, 1.04, 1.06); a = (1.0 - r) * (1.0 - r); }
          else if (k < 2.5) {
            float rim = smoothstep(0.25, 0.95, r) * smoothstep(1.0, 0.92, r);
            float hi = smoothstep(0.3, 0.0, length(q - vec2(-0.3, -0.4)));
            col = vec3(0.75, 0.97, 1.0) * 1.15; a = 0.16 + rim * 0.7 + hi * 0.7;
          } else { col = mix(vec3(1.5, 0.75, 0.12), vec3(3.2, 2.6, 1.4), smoothstep(0.5, 0.0, r)); a = smoothstep(1.0, 0.3, r); }
          gl_FragColor = vec4(waterMedium(col, vWaterPos), a * vLook.x);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  setPixelScale(v: number): void { this.uniforms.uScale.value = v; }

  spawn(
    kind: ParticleKind, x: number, y: number, z: number,
    vx: number, vy: number, vz: number, size: number, life: number,
  ): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    if (this.life[i] <= 0) this.live++;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.look[i * 3 + 2] = KIND[kind];
    this.size[i] = size;
    this.life[i] = this.span[i] = life;
  }

  /** A crown of water: n drops thrown up and outwards, drifting with (dx, dz). */
  burst(x: number, z: number, n: number, up: number, out: number, dx = 0, dz = 0, size = 0.02): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, o = out * (0.3 + Math.random() * 0.9), u = up * (0.35 + Math.random() * 0.75);
      const r = Math.random() * 0.12 * (1 + out);
      this.spawn('drop', x + Math.cos(a) * r, 0.02, z + Math.sin(a) * r,
        Math.cos(a) * o + dx, u, Math.sin(a) * o + dz, size * (0.6 + Math.random() * 0.9), 1.6);
    }
  }

  mist(x: number, y: number, z: number, n: number, spread: number, size: number, alpha = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, o = Math.random() * spread;
      this.spawn('mist', x + Math.cos(a) * o * 0.4, y, z + Math.sin(a) * o * 0.4,
        Math.cos(a) * o, 0.4 + Math.random() * spread, Math.sin(a) * o, size * (0.7 + Math.random() * 0.6), (0.35 + Math.random() * 0.35) * alpha);
    }
  }

  bubbles(x: number, y: number, z: number, n: number, spread: number, vz = 0): void {
    for (let i = 0; i < n; i++) {
      const s = () => (Math.random() - 0.5) * spread;
      this.spawn('bubble', x + s(), Math.min(y + s() * 0.7, -0.05), z + s() * 1.5, s() * 0.8, 0.15, vz + s() * 0.8,
        0.008 + Math.random() ** 3 * 0.035, 0.8 + Math.random() * 1.6);
    }
  }

  clear(): void {
    this.life.fill(0);
    this.live = 0;
    for (let i = 0; i < MAX; i++) this.look[i * 3 + 1] = 0;
    this.flag();
  }

  update(dt: number): void {
    if (this.live === 0) return;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      const p = i * 3;
      this.life[i] -= dt;
      const kind = this.look[p + 2];
      const age = 1 - this.life[i] / this.span[i];
      let alpha = 1, size = this.size[i];
      if (kind === 0 || kind === 3) {
        this.vel[p + 1] -= (kind === 3 ? 5.5 : 9.8) * dt;
        const over = Math.abs(this.pos[p]) < POOL_HALF_WIDTH && this.pos[p + 2] > 0 && this.pos[p + 2] < POOL_LENGTH;
        if (this.pos[p + 1] < (over ? -0.02 : DECK_Y) && this.vel[p + 1] < 0) this.life[i] = 0;
        alpha = kind === 3 ? 1 - age : Math.min(1, (1 - age) * 4);
      } else if (kind === 1) {
        const drag = Math.exp(-dt * 4);
        for (let k = 0; k < 3; k++) this.vel[p + k] *= drag;
        size *= 1 + age * 1.8;
        alpha = 0.34 * (1 - age) * Math.min(1, age * 12 + 0.3);
      } else {
        const drag = Math.exp(-dt * 3);
        this.vel[p] = this.vel[p] * drag + (Math.random() - 0.5) * 2.2 * dt;
        this.vel[p + 2] *= drag;
        this.vel[p + 1] += (0.9 - this.vel[p + 1]) * (1 - drag);
        if (this.pos[p + 1] > -0.02) this.life[i] = 0;
        alpha = Math.min(1, (1 - age) * 3);
      }
      for (let k = 0; k < 3; k++) this.pos[p + k] += this.vel[p + k] * dt;
      if (this.life[i] <= 0) { this.live--; alpha = 0; }
      this.look[p] = size;
      this.look[p + 1] = alpha;
    }
    this.flag();
  }

  private flag(): void {
    this.points.geometry.getAttribute('position').needsUpdate = true;
    this.points.geometry.getAttribute('aLook').needsUpdate = true;
  }
}

const RINGS = 10;

/** Thin gold rings spreading over the water from a perfect stroke. */
export class Rings {
  readonly mesh: THREE.InstancedMesh;
  private age = new Float32Array(RINGS).fill(1);
  private next = 0;
  private attr: THREE.InstancedBufferAttribute;
  private m = new THREE.Matrix4();

  constructor() {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.attr = new THREE.InstancedBufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAge', this.attr);
    this.mesh = new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide,
      vertexShader: `attribute float aAge; varying vec2 vQ; varying float vAge;
        void main(){ vQ = uv * 2.0 - 1.0; vAge = aAge;
          vec3 p = position * (0.25 + 1.35 * sqrt(aAge)); 
          gl_Position = aAge >= 1.0 ? vec4(2.0) : projectionMatrix * viewMatrix * instanceMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec2 vQ; varying float vAge;
        void main(){ float r = length(vQ); float w = mix(0.16, 0.05, vAge);
          float a = smoothstep(w, 0.0, abs(r - 0.88)) + 0.16 * smoothstep(0.2, 0.88, r) * step(r, 0.88);
          gl_FragColor = vec4(vec3(2.6, 1.7, 0.5), a * (1.0 - vAge) * 0.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), RINGS);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  spawn(x: number, z: number): void {
    const i = this.next;
    this.next = (i + 1) % RINGS;
    this.age[i] = 0;
    this.mesh.setMatrixAt(i, this.m.makeTranslation(x, 0.06, z));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void { this.age.fill(1); this.attr.needsUpdate = true; }

  update(dt: number): void {
    let any = false;
    for (let i = 0; i < RINGS; i++) if (this.age[i] < 1) { this.age[i] = Math.min(1, this.age[i] + dt / 0.75); any = true; }
    if (any) this.attr.needsUpdate = true;
    this.mesh.visible = any;
  }
}
