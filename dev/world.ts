/**
 * Look at the world without the game.
 * ?mode=race|preview  &camera=chase|side|top  &phase=block|flight|dive|swim|turn|done
 * &t=seconds simulated before the shot  &lane=0..7  &run=1 keep animating  &stub=1 capsule swimmers
 * &perf=1 measure frame times on the real GPU (result in the title and #log)
 */
import * as THREE from 'three';
import { BLOCK_HEIGHT, LANE_COUNT, POOL_LENGTH, laneX } from '../src/types';
import type {
  ArmState, CameraMode, ISwimmerModel, RaceState, SimEvent, SwimmerLook, SwimmerPhase, SwimmerState,
} from '../src/types';
import { World } from '../src/world/world';

const q = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#c')!;
const log = document.querySelector<HTMLElement>('#log')!;

class Capsule implements ISwimmerModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private arms: THREE.Group[] = [];
  constructor(look: SwimmerLook) {
    const skin = new THREE.MeshStandardMaterial({ color: look.skin });
    const suit = new THREE.MeshStandardMaterial({ color: look.suitColor });
    const cap = new THREE.MeshStandardMaterial({ color: look.hairColor });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y: number, to: THREE.Object3D = this.body) => {
      const o = new THREE.Mesh(g, m);
      o.position.y = y;
      to.add(o);
    };
    add(new THREE.CapsuleGeometry(0.17, 0.45, 6, 12), suit, 0.2);
    add(new THREE.CapsuleGeometry(0.11, 0.7, 6, 12), skin, -0.5);
    add(new THREE.SphereGeometry(0.13, 16, 12), cap, 0.74);
    for (const s of [1, -1]) {
      const a = new THREE.Group();
      a.position.set(s * 0.23, 0.45, 0);
      add(new THREE.CapsuleGeometry(0.05, 0.6, 4, 8), skin, -0.33, a);
      this.body.add(a);
      this.arms.push(a);
    }
    this.root.add(this.body);
  }
  setLook(): void {}
  pose(s: SwimmerState): void {
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.set(0, s.heading > 0 ? 0 : Math.PI, 0);
    this.body.rotation.x = s.phase === 'block' ? 0.5 : Math.PI / 2 - s.pitch;
    [s.left, s.right].forEach((a, i) => {
      this.arms[i].rotation.x = a.phase === 'pull' ? Math.PI + a.t * Math.PI : a.phase === 'recover' ? a.t * Math.PI : Math.PI;
    });
  }
  poseStanding(): void { this.root.position.y = 0.95; }
  dispose(): void {}
}

const world = new World(canvas, {
  adaptive: q.get('adaptive') === '1',
  createModel: q.has('stub') ? (l) => new Capsule(l) : undefined,
});
(window as unknown as { world: World }).world = world;
const resize = () => world.resize(innerWidth, innerHeight, Number(q.get('ratio') ?? devicePixelRatio));
resize();
addEventListener('resize', resize);

const pick = <T>(a: readonly T[], i: number): T => a[i % a.length];
const lookFor = (i: number): SwimmerLook => ({
  skin: pick(['#e8b48c', '#c98a5e', '#8a5535', '#f1c7a5', '#5c3823'], i),
  hairStyle: pick(['cap', 'short', 'cap', 'bun', 'cap', 'mohawk'] as const, i),
  hairColor: pick(['#ff5a48', '#2a1a10', '#ffffff', '#6b3d1c', '#25c2d6', '#ffc23d'], i),
  suitStyle: pick(['jammers', 'onepiece', 'briefs', 'fullsuit'] as const, i),
  suitPattern: pick(['stripe', 'plain', 'split', 'chevron'] as const, i),
  suitColor: pick(['#10244f', '#c2263a', '#0f7f77', '#3b2f7d', '#111111'], i),
  suitAccent: pick(['#ffc23d', '#ffffff', '#ff5a48'], i),
  goggles: true, goggleColor: '#1b2a4a', height: 1, build: 1,
});

const phase = q.get('phase') ?? 'swim';
const playerLane = Number(q.get('lane') ?? 3);
const DT = 1 / 60;
const CYCLE = 1.35;

function arm(c: number): ArmState {
  c -= Math.floor(c);
  if (c < 0.12) return { phase: 'ready', t: 0, reach: 0 };
  if (c < 0.6) return { phase: 'pull', t: (c - 0.12) / 0.48, reach: 0 };
  return { phase: 'recover', t: (c - 0.6) / 0.4, reach: 1 };
}

const state: RaceState = {
  stage: phase === 'block' ? 'ready' : 'racing', countdown: 2, time: 0, distance: 50, playerId: playerLane, swimmers: [],
};
const startZ = Number(q.get('z') ?? (phase === 'turn' ? 23.2 : 8));
for (let i = 0; i < LANE_COUNT; i++) {
  const starting = phase === 'block' || phase === 'flight' || phase === 'dive';
  state.swimmers.push({
    id: i, name: pick(['Mara Voss', 'Jonah Pike', 'Ines Duarte', 'YOU', 'Kofi Mensah', 'Liv Aske', 'Ren Okada', 'Tomas Reyes'], i),
    isPlayer: i === playerLane, look: lookFor(i), lane: i,
    phase: starting ? 'block' : 'swim', phaseTime: 0, turnT: 0,
    x: laneX(i), y: starting ? BLOCK_HEIGHT + 0.95 : -0.14, z: starting ? -0.35 : startZ + Math.sin(i * 2.4) * 1.1 * (i === playerLane ? 0 : 1),
    heading: 1, speed: starting ? 0 : 1.7 + Math.sin(i) * 0.08, pitch: starting ? 0 : -0.05, roll: 0, yaw: 0,
    left: arm(0), right: arm(0), breath: { phase: 'none', side: 'left', t: 0, windowOpen: false },
    stamina: 1, air: 1, combo: 0, distance: 0, finishTime: null, place: i + 1,
  });
}

function to(s: SwimmerState, p: SwimmerPhase): void { s.phase = p; s.phaseTime = 0; }

function stepOne(s: SwimmerState, dt: number, events: SimEvent[]): void {
  s.phaseTime += dt;
  const t = state.time;
  if (s.phase === 'block') {
    s.pitch = -0.45;
    if ((phase === 'flight' || phase === 'dive') && t > 0.4 + s.id * 0.03) {
      to(s, 'flight');
      events.push({ type: 'dive', id: s.id, reaction: 0.4, quality: 0.8 });
    }
    return;
  }
  if (s.phase === 'flight') {
    const f = s.phaseTime;
    s.speed = 3.9;
    s.z += s.speed * dt;
    s.y = 1.7 + 0.5 * f - 4.9 * f * f;
    s.pitch = 0.1 - f * 1.1;
    if (s.y < 0) { to(s, 'swim'); events.push({ type: 'splash', id: s.id, x: s.x, z: s.z + 0.5, strength: 0.75 }); }
    return;
  }
  if (s.phase === 'turn') {
    s.turnT = Math.min(1, s.phaseTime / 0.8);
    s.speed = 0.3;
    s.y = -0.14 - 0.5 * s.turnT;
    s.z = Math.min(s.z + dt * 1.2, POOL_LENGTH - 0.55);
    if (s.turnT >= 1) { to(s, 'swim'); s.heading = -1; s.speed = 3; events.push({ type: 'turn', id: s.id, quality: 0.8 }); }
    return;
  }
  const submerged = phase === 'dive' && s.phaseTime < 9;
  const want = submerged ? -1.25 : -0.14;
  s.y += (want - s.y) * (1 - Math.exp(-dt * (submerged ? 3 : 1.6)));
  s.speed += (1.72 + Math.sin(s.id) * 0.08 - s.speed) * (1 - Math.exp(-dt * 0.9));
  s.z += s.heading * s.speed * dt;
  const c = t / CYCLE + s.id * 0.31 + Number(q.get('arm') ?? 0);
  const l = arm(c), r = arm(c + 0.5);
  const near = s.y > -0.5;
  for (const [name, was, now] of [['left', s.left, l], ['right', s.right, r]] as const) {
    if (!near) continue;
    if (was.phase !== 'pull' && now.phase === 'pull') events.push({ type: 'catch', id: s.id, arm: name });
    if (was.phase === 'pull' && now.phase === 'recover') events.push({ type: 'stroke', id: s.id, arm: name, grade: s.isPlayer ? 'perfect' : 'good', power: 0.8 });
  }
  if (near) { s.left = l; s.right = r; s.roll = 0.5 * Math.sin((c - 0.1) * 6.283); }
  s.pitch = near ? -0.05 : -0.1;
  if (phase === 'turn' && s.heading > 0 && s.z > POOL_LENGTH - 1.1) to(s, 'turn');
  if (phase === 'done' && s.z > POOL_LENGTH - 0.9) {
    to(s, 'finished');
    s.z = POOL_LENGTH - 0.9; s.speed = 0; s.finishTime = t; s.distance = 50;
    events.push({ type: 'finish', id: s.id, place: s.place, time: t });
  }
}

function step(dt: number): void {
  if (preview) { world.update(null, [], dt); return; }
  const events: SimEvent[] = [];
  state.time += dt;
  for (const s of state.swimmers) {
    stepOne(s, dt, events);
    if (s.finishTime === null) s.distance = s.heading > 0 ? Math.max(0, s.z) : 50 - s.z;
  }
  [...state.swimmers].sort((a, b) => b.distance - a.distance).forEach((s, i) => { if (s.finishTime === null) s.place = i + 1; });
  if (state.swimmers.every((s) => s.finishTime !== null)) state.stage = 'done';
  world.update(state, events, dt);
}

const preview = q.get('mode') === 'preview';
world.camera = (q.get('camera') ?? 'chase') as CameraMode;
if (preview) {
  world.showPreview(lookFor(Number(q.get('look') ?? 0)));
  if (q.has('turn')) world.rotatePreview(Number(q.get('turn')));
} else {
  world.startRace(state);
  // ?leak=n: restart n times and show what is still allocated.
  for (let i = 0, n = Number(q.get('leak') ?? 0); i < n; i++) {
    for (let k = 0; k < 3; k++) { step(DT); world.render(); }
    const m = world.renderer.info.memory;
    document.body.dataset.leak = `${document.body.dataset.leak ?? ''} ${m.geometries}/${m.textures}`;
    world.showPreview(lookFor(i));
    world.render();
    world.startRace(state);
  }
}

// ?off=shadow,water,swimmers,arena to see what each costs.
const off = (q.get('off') ?? '').split(',');
world.scene.traverse((o) => { if (off.includes('shadow') && (o as THREE.DirectionalLight).isDirectionalLight) o.castShadow = false; });
if (off.includes('arena')) world.scene.children.filter((o) => o.type === 'Group')[0].visible = false;
if (off.includes('water')) world.scene.children.filter((o) => (o as THREE.Mesh).isMesh)[0].visible = false;
if (off.includes('swimmers')) for (const o of world.scene.children) if (o.position.y < 0) o.visible = false;

const until = Number(q.get('t') ?? 2);
for (let t = 0; t < until; t += DT) step(DT);
world.render();
const info = world.renderer.info.render;
const base = `calls ${info.calls} tris ${(info.triangles / 1000).toFixed(0)}k`;
document.title = 'ready';
if (!q.has('clean')) log.textContent = base + (document.body.dataset.leak ?? '');

if (q.has('run') || q.has('perf')) {
  let last = performance.now();
  const times: number[] = [];
  let stop = false;
  const loop = (now: number) => {
    const ms = now - last;
    last = now;
    if (ms > 0 && ms < 500) times.push(ms);
    const t0 = performance.now();
    step(Math.min(0.05, ms / 1000 || DT));
    if (state.swimmers[playerLane].z > 22 && phase === 'swim') for (const s of state.swimmers) s.z -= 15;
    world.render();
    cpu.push(performance.now() - t0);
    if (q.has('perf') && times.length > 40 && now - begin > Number(q.get('secs') ?? 12) * 1000 && !stop) {
      stop = true;
      const s = times.slice(30).sort((a, b) => a - b), c = cpu.slice(30).sort((a, b) => a - b);
      const gl = world.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      document.title = 'PERF ' + JSON.stringify({
        frames: s.length, mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2), p95: +s[Math.floor(s.length * 0.95)].toFixed(2),
        cpu: +(c.reduce((a, b) => a + b, 0) / c.length).toFixed(2), base, scale: world.quality.scale, px: [canvas.width, canvas.height],
        gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?',
      });
      return;
    }
    requestAnimationFrame(loop);
  };
  const cpu: number[] = [];
  const begin = performance.now();
  requestAnimationFrame(loop);
}
