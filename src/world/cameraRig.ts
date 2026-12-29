import * as THREE from 'three';
import { POOL_DEPTH, POOL_LENGTH, type CameraMode, type RaceState, type SwimmerState } from '../types';
import { DECK_Y, POOL_HALF_WIDTH } from './palette';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = THREE.Vector3;

/** Where the preview model stands, and which way it is looked at from. */
export const PREVIEW_SPOT = new V(0.4, DECK_Y, -3.1);

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.08, 220);
  mode: CameraMode = 'chase';

  private pos = new V();
  private look = new V();
  private wantPos = new V();
  private wantLook = new V();
  private follow = new V();
  /** 0 = swimming towards +z, PI = towards -z. Eases through a turn. */
  private dir = 0;
  private dirVel = 0;
  private side = 1;
  private under = false;
  private underMix = 0;
  private fov = 55;
  private cut = true;
  private lastMode: CameraMode | 'winner' = 'chase';
  private blend = 1;
  private orbit = 0;
  private aspect = 16 / 9;
  private size = { w: 1280, h: 720 };
  private preview = false;

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.aspect = w / Math.max(1, h);
    this.camera.aspect = this.aspect;
    if (this.preview) this.framePreview();
    else this.frameRace();
    this.camera.updateProjectionMatrix();
  }

  startRace(state: RaceState): void {
    this.preview = false;
    this.frameRace();
    const p = state.swimmers.find((s) => s.id === state.playerId)!;
    this.follow.set(p.x, p.y, p.z);
    this.dir = p.heading > 0 ? 0 : Math.PI;
    this.dirVel = 0;
    // Lean towards the middle of the pool, where the rivals are.
    this.side = p.x > 0.1 ? -1 : 1;
    this.under = false;
    this.underMix = 0;
    this.orbit = 0;
    this.cut = true;
  }

  /** Upright, the touch pads fill the lower half: slide the swimmer up into the clear part. */
  private frameRace(): void {
    const { w, h } = this.size;
    if (this.aspect < 1) this.camera.setViewOffset(w, h, 0, h * 0.19, w, h);
    else this.camera.clearViewOffset();
  }

  startPreview(): void {
    this.preview = true;
    this.framePreview();
  }

  /** Vertical fov that keeps at least `minHorizontal` degrees across on narrow screens. */
  private fit(vertical: number, minHorizontal: number): number {
    const need = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(minHorizontal) / 2) / this.aspect);
    return clamp(Math.max(vertical, THREE.MathUtils.radToDeg(need)), 20, 88);
  }

  private framePreview(): void {
    const c = this.camera, { w, h } = this.size;
    const portrait = this.aspect < 1;
    c.fov = this.fit(portrait ? 50 : 38, portrait ? 30 : 34);
    c.position.set(PREVIEW_SPOT.x + 0.7, DECK_Y + 1.42, PREVIEW_SPOT.z - (portrait ? 4.6 : 4.3));
    c.lookAt(PREVIEW_SPOT.x, DECK_Y + 1.0, PREVIEW_SPOT.z);
    // Slide the frame so the swimmer sits beside (landscape) or above (portrait) the menu.
    if (portrait) c.setViewOffset(w, h, 0, h * 0.24, w, h);
    else c.setViewOffset(w, h, -w * 0.21, h * 0.075, w, h);
    c.updateProjectionMatrix();
  }

  updatePreview(): void { /* static framing; the model turns */ }

  update(state: RaceState, dt: number): void {
    const p = state.swimmers.find((s) => s.id === state.playerId)!;
    const winner = state.stage === 'done' ? state.swimmers.find((s) => s.place === 1) : undefined;
    const shot = winner ? 'winner' : this.mode;
    if (shot !== this.lastMode) {
      this.lastMode = shot;
      this.blend = 0;
    }
    this.blend = Math.min(1, this.blend + dt / 0.9);

    const k = this.cut ? 1 : 1 - Math.exp(-dt * 9);
    this.follow.x += (p.x - this.follow.x) * k;
    this.follow.y += (p.y - this.follow.y) * (this.cut ? 1 : 1 - Math.exp(-dt * 5));
    this.follow.z += (p.z - this.follow.z) * k;

    // Critically damped, so the half circle through a turn starts and ends softly.
    // The heading only flips at the push-off; start moving during the tumble.
    const away = p.phase === 'turn' && p.turnT > 0.3 ? -p.heading : p.heading;
    const goal = away > 0 ? 0 : Math.PI;
    const w = 4.2;
    const h = Math.min(dt, 0.05);
    this.dirVel += (w * w * (goal - this.dir) - 2 * w * this.dirVel) * h;
    this.dir += this.dirVel * h;

    let fov: number;
    if (winner) fov = this.shootWinner(winner, dt);
    else if (shot === 'side') fov = this.shootSide(p);
    else if (shot === 'top') fov = this.shootTop(p);
    else fov = this.shootChase(p, dt);

    // Follow tightly in a shot; glide over when the shot changes.
    const e = this.cut ? 1 : 1 - Math.exp(-dt * lerp(3.2, 14, this.blend * this.blend));
    this.pos.lerp(this.wantPos, e);
    this.look.lerp(this.wantLook, e);
    this.fov += (fov - this.fov) * (this.cut ? 1 : 1 - Math.exp(-dt * 4));
    this.cut = false;

    const c = this.camera;
    c.position.copy(this.pos);
    this.contain(c.position);
    c.fov = this.fov;
    c.lookAt(this.look);
    c.updateProjectionMatrix();
  }

  private shootChase(p: SwimmerState, dt: number): number {
    const f = this.follow;
    const onBlock = p.phase === 'block';
    const pace = smoothstep(p.speed, 0.8, 2.2);
    const cos = Math.cos(this.dir), sin = Math.sin(this.dir);
    const mid = Math.abs(sin);

    // Under water only for a real dive, never for a shallow push-off.
    if (p.phase === 'swim' && p.y < -0.85) this.under = true;
    else if (p.y > -0.55 || p.phase === 'turn' || p.phase === 'finished') this.under = false;
    this.underMix += ((this.under ? 1 : 0) - this.underMix) * (1 - Math.exp(-dt * 3.2));
    const u = smoothstep(this.underMix, 0, 1);

    const block = onBlock ? 1 : 0;
    const back = lerp(lerp(2.85, 3.2, pace), 3.5, block) - u * 0.5 - mid * 0.3;
    const across = this.side * lerp(0.7, 1.75, block);
    let height = lerp(lerp(2.4, 2.1, pace), 2.55, block) + mid * 0.8;
    height = lerp(height, clamp(f.y + 0.45, -1.6, -0.55), u);

    // Behind = -(sin, cos); right-hand side offset turns with it.
    this.wantPos.set(f.x - sin * back + cos * across, height, f.z - cos * back - sin * across);
    const ahead = lerp(1.1, 2.4, block) * (1 - mid * 0.6);
    const lead = lerp(0.4, 0.75, block);
    const lookY = lerp(onBlock ? 0.4 : -0.4 + Math.max(0, f.y) * 0.5, f.y, u);
    this.wantLook.set(f.x + sin * ahead + cos * across * lead, lookY, f.z + cos * ahead - sin * across * lead);
    return this.fit(lerp(lerp(52, 57, pace), 50, block), 42);
  }

  private shootSide(p: SwimmerState): number {
    const f = this.follow;
    const s = p.x > 0 ? 1 : -1;
    const lead = p.heading * 0.6;
    this.wantPos.set(s * Math.min(Math.abs(f.x) + 5.6, 13.2), 2.15 + Math.max(0, f.y) * 0.4, clamp(f.z + lead * 2.2, -4, POOL_LENGTH + 4));
    this.wantLook.set(f.x - s * 0.9, lerp(0, f.y, 0.5), f.z + lead);
    return this.fit(40, 46);
  }

  private shootTop(p: SwimmerState): number {
    const portrait = this.aspect < 1;
    const mid = POOL_LENGTH / 2;
    const drift = (this.follow.z - mid) * 0.12;
    if (portrait) {
      this.wantPos.set(0, 12.6, mid + drift - 2.6);
      this.wantLook.set(0, 0, mid + drift);
      return clamp(2 * THREE.MathUtils.radToDeg(Math.atan(Math.max(13.6 / 12.6, 9.6 / 12.6 / this.aspect))), 60, 100);
    }
    this.wantPos.set(-2.6, 12.6, mid + drift);
    this.wantLook.set(-0.1, 0, mid + drift);
    void p;
    return clamp(2 * THREE.MathUtils.radToDeg(Math.atan(Math.max(9.4 / 12.8, 13.4 / 12.8 / this.aspect))), 40, 88);
  }

  private shootWinner(s: SwimmerState, dt: number): number {
    this.orbit += dt;
    // Swing back and forth on the pool side of the wall the winner is holding.
    const wallSide = s.z > POOL_LENGTH / 2 ? -1 : 1;
    const a = Math.sin(this.orbit * 0.32) * 0.7;
    const inward = s.x > 0 ? -1 : 1;
    this.wantPos.set(
      s.x + Math.sin(a) * 3.3 + inward * 0.6, 1.6 + 0.35 * Math.cos(this.orbit * 0.25), s.z + wallSide * Math.cos(a) * 3.4);
    this.wantLook.set(s.x, Math.max(0.25, s.y + 0.15), s.z);
    return this.fit(44, 40);
  }

  /** Keep the lens inside the hall, off the surface film and inside the basin when below it. */
  private contain(c: THREE.Vector3): void {
    c.x = clamp(c.x, -13.4, 13.4);
    c.z = clamp(c.z, -9.5, POOL_LENGTH + 9.5);
    const inBasin = Math.abs(c.x) < POOL_HALF_WIDTH && c.z > 0 && c.z < POOL_LENGTH;
    if (!inBasin && c.y < 0.6) {
      if (c.y > -0.3 || !this.under) c.y = 0.6;
      else {
        c.x = clamp(c.x, -POOL_HALF_WIDTH + 0.35, POOL_HALF_WIDTH - 0.35);
        c.z = clamp(c.z, 0.35, POOL_LENGTH - 0.35);
      }
    }
    if (c.y < -0.0 && c.y > -0.28) c.y = -0.28;
    else if (c.y >= 0 && c.y < 0.3) c.y = 0.3;
    c.y = clamp(c.y, -POOL_DEPTH + 0.35, 13);
  }
}
