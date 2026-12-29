import * as THREE from 'three';
import {
  BLOCK_HEIGHT, POOL_LENGTH,
  type CameraMode, type ISwimmerModel, type IWorld, type RaceState, type SimEvent, type SwimmerLook, type SwimmerState,
} from '../types';
import { Arena } from './arena';
import { CameraRig, PREVIEW_SPOT } from './cameraRig';
import { PALETTE } from './palette';
import { Particles, Rings } from './particles';
import { buildPool } from './pool';
import { QualityGovernor } from './quality';
import { SwimmerModel } from './swimmerModel';
import { SUN_DIR, installWaterMedium } from './waterMedium';
import { Water } from './water';

const { clamp, smoothstep } = THREE.MathUtils;
const MAX_PIXEL_RATIO = 1.5;
const LENS_TIME_WRAP = 3600;

export interface WorldOptions {
  createModel?: (look: SwimmerLook) => ISwimmerModel;
  /** Step resolution down when frames are slow. On by default. */
  adaptive?: boolean;
}

export class World implements IWorld {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly quality = new QualityGovernor();

  private rig = new CameraRig();
  private water: Water;
  private arena = new Arena();
  private spray = new Particles();
  private rings = new Rings();
  private sun: THREE.DirectionalLight;
  private fill: THREE.DirectionalLight;
  private fog = new THREE.Fog(new THREE.Color(0.003, 0.13, 0.23), 0, 1);
  private models = new Map<number, ISwimmerModel>();
  private previewModel: ISwimmerModel | null = null;
  private previewStand = new THREE.Group();
  private previewTurned = 0;
  private marker: THREE.Mesh;
  private createModel: (look: SwimmerLook) => ISwimmerModel;
  private time = 0;
  private size = { w: 1280, h: 720, ratio: 1 };
  /** Fractional particles owed per swimmer. */
  private owed = new Map<number, number>();

  constructor(canvas: HTMLCanvasElement, options: WorldOptions = {}) {
    installWaterMedium();
    this.createModel = options.createModel ?? ((look) => new SwimmerModel(look));
    this.quality.enabled = options.adaptive ?? true;

    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.92;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = r;

    this.scene.background = new THREE.Color('#bfe3f2');
    this.scene.fog = this.fog;

    this.scene.add(new THREE.HemisphereLight('#dcecff', '#c2a37a', 1.2));
    this.sun = new THREE.DirectionalLight('#ffe2b4', 3.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.02;
    Object.assign(this.sun.shadow.camera, { left: -6.5, right: 6.5, top: 6.5, bottom: -6.5, near: 1, far: 40 });
    this.fill = new THREE.DirectionalLight('#cfe6ff', 0.8);
    this.fill.position.set(6, 8, -12);
    this.scene.add(this.sun, this.sun.target, this.fill, this.fill.target);

    this.water = new Water();
    this.previewStand.position.copy(PREVIEW_SPOT);
    this.marker = playerMarker();
    this.marker.visible = false;
    this.scene.add(
      this.arena.group, buildPool(this.water), this.water.mesh, this.spray.points, this.rings.mesh, this.marker, this.previewStand);

    this.aimSun(new THREE.Vector3(0, 0, 6));
    this.captureHall();
    this.water.clear(r);
    this.spray.clear();
  }

  get camera(): CameraMode { return this.rig.mode; }
  set camera(m: CameraMode) { this.rig.mode = m; }

  /** One look round the hall from the middle of the pool feeds every reflection. */
  private captureHall(): void {
    const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cam = new THREE.CubeCamera(0.5, 200, target);
    cam.position.set(0, 1.5, POOL_LENGTH / 2);
    this.water.mesh.visible = false;
    cam.update(this.renderer, this.scene);
    this.water.mesh.visible = true;
    this.water.setEnvironment(target.texture);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromCubemap(target.texture).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
  }

  startRace(state: RaceState): void {
    this.dropModels();
    this.previewStand.visible = false;
    for (const s of state.swimmers) {
      const model = this.createModel(s.look);
      this.castShadows(model);
      this.models.set(s.id, model);
      this.scene.add(model.root);
      model.pose(s, 0);
    }
    this.fill.intensity = 0.8;
    this.marker.visible = true;
    this.spray.clear();
    this.rings.clear();
    this.water.clear(this.renderer);
    this.rig.startRace(state);
    this.rig.update(state, 0);
    this.quality.restart();
  }

  showPreview(look: SwimmerLook): void {
    if (this.previewModel && this.previewStand.visible) {
      this.previewModel.setLook(look);
      this.castShadows(this.previewModel);
      return;
    }
    this.dropModels();
    const model = this.createModel(look);
    this.castShadows(model);
    this.previewModel = model;
    this.previewStand.add(model.root);
    this.previewStand.visible = true;
    // Three-quarter view towards the camera, which stands on the wall side.
    this.previewStand.rotation.y = Math.PI - 0.45;
    this.previewTurned = 0;
    model.poseStanding(0);
    this.marker.visible = false;
    this.fill.intensity = 2.1;
    this.spray.clear();
    this.rings.clear();
    this.rig.startPreview();
    this.aimSun(PREVIEW_SPOT);
    this.quality.restart();
  }

  rotatePreview(delta: number): void {
    this.previewStand.rotation.y += delta;
    this.previewTurned = 4;
  }

  update(state: RaceState | null, events: SimEvent[], dt: number): void {
    dt = Math.min(dt, 0.1);
    this.time = (this.time + dt) % LENS_TIME_WRAP;
    this.fog.near = this.time;

    if (state && this.models.size) {
      for (const s of state.swimmers) {
        this.models.get(s.id)?.pose(s, dt);
        this.disturb(s, dt);
      }
      for (const e of events) this.react(e, state);
      const p = state.swimmers.find((s) => s.id === state.playerId)!;
      this.placeMarker(p, state);
      this.rig.update(state, dt);
      this.aimSun(new THREE.Vector3(p.x, 0, p.z + p.heading * 1.2));
    } else if (this.previewModel) {
      // Hold still for a while after the player lets go, then turn again.
      this.previewTurned = Math.max(0, this.previewTurned - dt);
      if (this.previewTurned === 0) this.previewStand.rotation.y += dt * 0.35;
      this.previewModel.poseStanding(this.time);
    }

    this.spray.update(dt);
    this.rings.update(dt);
    this.arena.update(state, this.time, dt);
    this.water.update(this.renderer, this.time, dt);
  }

  render(): void {
    if (this.quality.tick(performance.now())) {
      this.applySize();
      this.sun.castShadow = this.quality.level < 1;
    }
    this.renderer.render(this.scene, this.rig.camera);
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.size = { w: Math.max(1, width), h: Math.max(1, height), ratio: Math.min(pixelRatio, MAX_PIXEL_RATIO) };
    this.applySize();
    this.rig.resize(this.size.w, this.size.h);
  }

  private applySize(): void {
    const { w, h, ratio } = this.size;
    this.renderer.setPixelRatio(ratio * this.quality.scale);
    this.renderer.setSize(w, h, false);
  }

  private dropModels(): void {
    for (const m of this.models.values()) {
      m.root.removeFromParent();
      m.dispose();
    }
    this.models.clear();
    this.owed.clear();
    if (this.previewModel) {
      this.previewModel.root.removeFromParent();
      this.previewModel.dispose();
      this.previewModel = null;
    }
  }

  private castShadows(model: ISwimmerModel): void {
    model.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  }

  private aimSun(at: THREE.Vector3): void {
    // Snapped, so shadow edges don't crawl as the swimmer moves.
    const step = 13 / 1024 * 8;
    const x = Math.round(at.x / step) * step, z = Math.round(at.z / step) * step;
    this.sun.target.position.set(x, 0, z);
    this.sun.position.set(x, 0, z).addScaledVector(SUN_DIR, 18);
  }

  private placeMarker(p: SwimmerState, state: RaceState): void {
    const m = this.marker;
    m.visible = state.stage !== 'done' && p.phase !== 'block';
    const y = Math.max(p.y, -0.1) + 1.02 + Math.sin(this.time * 3) * 0.04;
    m.position.set(p.x, y, p.z);
    m.rotation.y = this.time * 1.4;
    m.scale.setScalar(this.camera === 'top' ? 3.4 : this.camera === 'side' ? 1.25 : 0.85);
  }

  /** Where a hand meets the water: shoulder width out, `ahead` metres in front of the body centre. */
  private hand(s: SwimmerState, arm: 'left' | 'right', ahead: number): [number, number] {
    const side = (arm === 'left' ? 1 : -1) * s.heading;
    return [s.x + side * 0.28, s.z + s.heading * ahead];
  }

  /** Wake, froth and bubbles that a swimmer makes just by moving. */
  private disturb(s: SwimmerState, dt: number): void {
    if (s.phase === 'block' || s.phase === 'flight') return;
    const near = smoothstep(s.y, -0.75, -0.2) * (s.y < 0.6 ? 1 : 0);
    const k = Math.min(dt * 60, 2);
    const go = clamp(s.speed / 1.8, 0, 1.4);
    const h = s.heading;
    const inside = (z: number) => clamp(z, 0.05, POOL_LENGTH - 0.05);

    if (near > 0.02 && s.speed > 0.15) {
      const wob = Math.sin(s.phaseTime * 13 + s.id);
      this.water.splat(s.x, inside(s.z + h * 0.82), 0.24, 0.0085 * go * near * k, 0.34 * go * near);
      this.water.splat(s.x, inside(s.z - h * 0.1), 0.34, -0.0042 * go * near * k, 0.22 * go * near);
      this.water.splat(s.x + wob * 0.12, inside(s.z - h * 0.95), 0.27, 0.013 * wob * go * near * k, clamp(go * 0.95 * near, 0, 0.95));
    } else if (s.phase === 'finished') {
      this.water.splat(s.x, inside(s.z), 0.4, 0.002 * Math.sin(this.time * 3 + s.id) * k, 0.3);
    }

    // Kick froth and trailing bubbles.
    let owed = (this.owed.get(s.id) ?? 0) + dt * go * (s.isPlayer ? 46 : 20);
    while (owed >= 1) {
      owed--;
      const r = Math.random;
      const z = s.z - h * (0.8 + r() * 0.35), x = s.x + (r() - 0.5) * 0.34;
      if (near > 0.4 && s.phase === 'swim') {
        if (r() < 0.72) this.spray.spawn('drop', x, 0.03, z, (r() - 0.5) * 0.9, 0.7 + r() * 1.5 * go, -h * (0.1 + r() * 0.7), 0.008 + r() * 0.014, 1);
        else this.spray.spawn('mist', x, 0.08, z, 0, 0.35, -h * 0.2, 0.11 + r() * 0.1, 0.4);
        if (r() < 0.5) this.spray.bubbles(x, -0.25, z, 1, 0.3);
      } else if (s.y < -0.3) {
        this.spray.bubbles(s.x, s.y, s.z - h * (r() * 1.4 - 0.4), 2, 0.35, h * s.speed * 0.25);
      }
    }
    this.owed.set(s.id, owed);

    // A pulling hand drags air down with it.
    for (const arm of ['left', 'right'] as const) {
      const a = s[arm];
      if (a.phase !== 'pull' || a.t > 0.85 || s.y < -1.5) continue;
      if (Math.random() < dt * (s.isPlayer ? 34 : 9)) {
        const [x, z] = this.hand(s, arm, 0.75 - a.t * 0.95);
        this.spray.bubbles(x, s.y - 0.45 * Math.sin(a.t * Math.PI) - 0.05, z, 1, 0.12);
      }
    }
  }

  private react(e: SimEvent, state: RaceState): void {
    if (!('id' in e)) return;
    const s = state.swimmers.find((q) => q.id === e.id);
    if (!s) return;
    const h = s.heading;
    const me = s.isPlayer ? 1 : 0.5;
    const shallow = s.y > -0.55;
    switch (e.type) {
      case 'dive':
        this.spray.mist(s.x, BLOCK_HEIGHT, -0.1, 3, 0.4, 0.12);
        break;
      case 'splash': {
        const p = clamp(e.strength, 0, 1);
        this.water.splat(e.x, e.z, 0.42 + p * 0.25, -0.05 - p * 0.11, 0.7 + p * 0.5);
        this.water.splat(e.x, e.z + h * 0.55, 0.4, 0.03 + p * 0.05, 0.4 + p * 0.5);
        this.spray.burst(e.x, e.z, Math.round((40 + p * 130) * me), 2 + p * 3.4, 0.7 + p * 1.5, 0, h * 0.9, 0.022);
        this.spray.mist(e.x, 0.15, e.z, Math.round((8 + p * 18) * me), 0.9 + p * 1.6, 0.34 + p * 0.26);
        this.spray.bubbles(e.x, -0.5, e.z + h * 0.4, Math.round((20 + p * 60) * me), 0.9, h * 1.4);
        break;
      }
      case 'catch': {
        if (!shallow) break;
        const [x, z] = this.hand(s, e.arm, 0.98);
        this.water.splat(x, z, 0.15, -0.016, 0.42);
        this.spray.burst(x, z, Math.round(9 * me), 1.1, 0.4, 0, h * 0.4, 0.013);
        break;
      }
      case 'stroke': {
        const [x, z] = this.hand(s, e.arm, -0.25);
        const p = clamp(e.power, 0, 1);
        if (shallow) {
          this.water.splat(x, z, 0.2, 0.012 + p * 0.022, 0.35 + p * 0.45);
          this.spray.burst(x, z, Math.round((6 + p * 20) * me), 1 + p * 1.3, 0.35, 0, -h * p * 0.9, 0.014);
        }
        if (s.isPlayer && e.grade === 'perfect') {
          if (shallow) this.rings.spawn(x, z);
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * 6.283;
            this.spray.spawn('spark', x, Math.max(s.y, 0.05), z, Math.cos(a) * 0.7, 1.2 + Math.random() * 1.3, Math.sin(a) * 0.7 + h * 0.8, 0.016 + Math.random() * 0.014, 0.8);
          }
        }
        break;
      }
      case 'turn': {
        const wall = s.z > POOL_LENGTH / 2 ? POOL_LENGTH - 0.35 : 0.35;
        this.water.splat(s.x, wall, 0.45, 0.06, 0.95);
        this.spray.burst(s.x, wall, Math.round(46 * me), 2.2, 0.9, 0, 0, 0.018);
        this.spray.mist(s.x, 0.15, wall, Math.round(8 * me), 0.9, 0.24);
        this.spray.bubbles(s.x, Math.min(s.y, -0.4), wall, Math.round(46 * me), 0.7, h * 1.2);
        break;
      }
      case 'finish': {
        const wall = s.z > POOL_LENGTH / 2 ? POOL_LENGTH - 0.2 : 0.2;
        this.water.splat(s.x, wall, 0.35, 0.05, 0.8);
        this.spray.burst(s.x, wall, Math.round(34 * me), 2.1, 0.8, 0, 0, 0.018);
        break;
      }
      case 'choke':
        this.spray.burst(s.x, s.z + h * 0.75, Math.round(12 * me), 0.9, 0.5, 0, 0, 0.012);
        if (!shallow) this.spray.bubbles(s.x, s.y, s.z + h * 0.8, 14, 0.2);
        break;
      case 'rope':
        this.water.splat(s.x, s.z, 0.3, 0.02, 0.3);
        break;
    }
  }
}

function playerMarker(): THREE.Mesh {
  const geo = new THREE.ConeGeometry(0.085, 0.17, 4).rotateX(Math.PI);
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: PALETTE.sun, emissive: PALETTE.sun, emissiveIntensity: 0.7, flatShading: true }));
  mesh.renderOrder = 8;
  return mesh;
}
