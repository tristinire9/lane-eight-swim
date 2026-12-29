/** Builds the target pose for every phase. Body space: y towards the head, z out of the chest, x to the left. */
import * as THREE from 'three';
import { BLOCK_HEIGHT, POOL_LENGTH, type ArmState, type SwimmerState } from '../../types';
import { B } from './geometry';
import { armGoal, type ArmGoal, type Pose, type Rig } from './rig';
import { smooth } from './shape';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const lerp = THREE.MathUtils.lerp, clamp = THREE.MathUtils.clamp;
const q = new THREE.Quaternion(), foot = new THREE.Quaternion();
const v = new THREE.Vector3();
const goal = armGoal(), start = armGoal();

/** wrist xyz, elbow direction xyz, palm xyz, flex */
type Key = readonly [number, number, number, number, number, number, number, number, number, number];
const READY: Key = [-0.075, 0.62, 0.035, 0.7, 0, -1, 0, -0.1, 1, 0];
/** The pull, front to hip. Elbow stays high and wide while the hand passes under the chest. */
const PULL: readonly (readonly [number, Key])[] = [
  [0, READY],
  [0.2, [-0.01, 0.4, 0.27, 0.9, 0.35, -0.55, 0, -0.8, 0.6, -0.12]],
  [0.45, [-0.05, 0.06, 0.41, 1, 0.3, -0.2, 0, -1, 0.1, 0]],
  [0.72, [-0.05, -0.27, 0.29, 0.8, 0, -0.6, 0, -0.8, -0.6, 0.1]],
  [1, [0.035, -0.53, 0.04, 0.4, 0, -1, -0.3, -0.2, -1, 0.15]],
];

function put(g: ArmGoal, k: ArrayLike<number>): void {
  g.wrist.set(k[0]!, k[1]!, k[2]!);
  g.pole.set(k[3]!, k[4]!, k[5]!);
  g.palm.set(k[6]!, k[7]!, k[8]!);
  g.flex = k[9]!;
  g.curl = 0;
}
const blended = new Float32Array(10);
function pull(g: ArmGoal, t: number): void {
  const n = PULL.length;
  let i = 0;
  while (i < n - 2 && t > PULL[i + 1]![0]) i++;
  const [t1, p1] = PULL[i]!, [t2, p2] = PULL[i + 1]!;
  const [t0, p0] = PULL[Math.max(0, i - 1)]!, [t3, p3] = PULL[Math.min(n - 1, i + 2)]!;
  const h = t2 - t1, s = clamp((t - t1) / h, 0, 1), s2 = s * s, s3 = s2 * s;
  for (let k = 0; k < 10; k++) {
    const m1 = ((p2[k]! - p0[k]!) / (t2 - t0)) * h, m2 = ((p3[k]! - p1[k]!) / (t3 - t1)) * h;
    blended[k] = (2 * s3 - 3 * s2 + 1) * p1[k]! + (s3 - 2 * s2 + s) * m1 + (3 * s2 - 2 * s3) * p2[k]! + (s3 - s2) * m2;
  }
  put(g, blended);
}

/** Over the water from wherever the pull was let go. A short pull gives a low, quick swing. */
function recover(g: ArmGoal, t: number, reach: number): void {
  pull(start, reach);
  const s = start.wrist, big = 0.45 + 0.55 * reach;
  const c1y = lerp(s.y, 0.3, 0.22), i = 1 - t;
  const b0 = i * i * i, b1 = 3 * i * i * t, b2 = 3 * i * t * t, b3 = t * t * t;
  g.wrist.set(
    b0 * s.x + b1 * (0.31 * big) + b2 * (0.25 * big) + b3 * READY[0],
    b0 * s.y + b1 * c1y + b2 * 0.5 + b3 * READY[1],
    b0 * s.z + b1 * lerp(0.06, -0.26, big) + b2 * lerp(0, -0.2, big) + b3 * READY[2],
  );
  const mid = Math.sin(Math.PI * t);
  const e = smooth(0, 1, t);
  g.pole.copy(start.pole).normalize().multiplyScalar(1 - e).addScaledVector(v.set(READY[3], READY[4], READY[5]).normalize(), e);
  g.pole.addScaledVector(v.set(0, 0, -1), 1.6 * mid);
  g.palm.copy(start.palm).normalize().multiplyScalar(1 - e).addScaledVector(v.set(READY[6], READY[7], READY[8]).normalize(), e);
  g.palm.addScaledVector(v.set(-0.35, -1, 0.1), 1.3 * mid);
  g.flex = lerp(start.flex, READY[9], e) - 0.25 * mid;
  g.curl = 0.12 * mid;
}

function swimArm(g: ArmGoal, a: ArmState, together: number, right: boolean): void {
  if (a.phase === 'pull') pull(g, clamp(a.t, 0, 1));
  else if (a.phase === 'recover') recover(g, clamp(a.t, 0, 1), clamp(a.reach, 0, 1));
  else {
    put(g, READY);
    streamline(g, together, right);
  }
}
/** Bring the hands together, one on top of the other. */
function streamline(g: ArmGoal, w: number, right: boolean): void {
  g.wrist.x = lerp(g.wrist.x, -0.168, w);
  g.wrist.z = lerp(g.wrist.z, right ? 0.012 : -0.016, w);
}

/** Things that carry over from frame to frame. */
export interface Motion {
  kick: number;
  /** 0..1: both arms in front. */
  together: number;
  /** 0..1: gliding under water. */
  glide: number;
  time: number;
}

export interface Face { mouth: number; eyes: number }

const turnBy = (p: Pose, bone: number, axis: THREE.Vector3, angle: number) => p.q[bone]!.multiply(q.setFromAxisAngle(axis, angle));
const headingAngle = (h: number) => (h < 0 ? Math.PI : 0);

/** Body axis along the direction of travel, belly down, then pitch, roll and yaw. */
function prone(out: THREE.Quaternion, heading: number, pitch: number, roll: number, yaw: number): void {
  out.setFromAxisAngle(Y, headingAngle(heading) + yaw)
    .multiply(q.setFromAxisAngle(X, Math.PI / 2 - pitch))
    .multiply(q.setFromAxisAngle(Y, -roll));
}

/** Nod: + looks down towards the chest. Turn: + to the left. Shared by neck and head. */
function look(p: Pose, nod: number, turn: number, tilt = 0): void {
  turnBy(p, B.neck, Y, turn * 0.42);
  turnBy(p, B.neck, X, nod * 0.5);
  turnBy(p, B.head, Y, turn * 0.58);
  turnBy(p, B.head, X, nod * 0.5);
  if (tilt) turnBy(p, B.head, Z, tilt);
}

/** Feet planted on a wall `d` metres behind the body centre. */
function feetOnWall(rig: Rig, p: Pose, d: number): void {
  foot.identity();
  for (const right of [false, true]) {
    rig.legTo(p, right, v.set(right ? -0.095 : 0.095, -Math.max(0.3, d - 0.085), 0.05), 0.25, foot);
  }
}

function breathing(p: Pose, s: SwimmerState, face: Face, baseNod: number, counter: number): void {
  const b = s.breath, t = b.t;
  let nod = baseNod, turn = counter, tilt = 0;
  if (b.phase === 'gasp') {
    const side = b.side === 'left' ? 1 : -1;
    const w = smooth(0, 0.22, t) * (1 - smooth(0.66, 1, t));
    // Far enough round for the mouth to clear the water however the body is rolled, and lifted a little.
    turn = lerp(turn, side * 1.55 + s.roll * 0.9, w);
    nod = lerp(nod, -0.1, w);
    tilt = side * 0.12 * w;
    turnBy(p, B.neck, X, -0.5 * w);
    p.offset.y += 0.085 * w;
    // The trunk helps the head round.
    turnBy(p, B.hips, Y, side * 0.14 * w);
    turnBy(p, B.spine, Y, side * 0.1 * w);
    turnBy(p, B.chest, Y, side * 0.16 * w);
    face.mouth = smooth(0.1, 0.28, t) * (1 - smooth(0.6, 0.8, t));
  } else if (b.phase === 'choke') {
    const w = smooth(0, 0.15, t) * (1 - smooth(0.7, 1, t));
    nod = lerp(nod, -0.95, w);
    turn = lerp(turn, 0, w) + 0.38 * w * Math.sin(t * 30);
    face.mouth = 0.75 * w * (0.7 + 0.3 * Math.sin(t * 40));
    face.eyes = 1 - 0.75 * w;
  }
  look(p, nod, turn, tilt);
}

export function swimPose(rig: Rig, p: Pose, s: SwimmerState, m: Motion, face: Face, height: number): void {
  prone(p.orient, s.heading, s.pitch, s.roll, s.yaw);
  // Shoulders roll further than the hips.
  turnBy(p, B.hips, Y, s.roll * 0.35);
  turnBy(p, B.spine, Y, -s.roll * 0.3);
  turnBy(p, B.chest, Y, -s.roll * 0.25);
  turnBy(p, B.spine, X, -0.05);

  // Dolphin wave running from the chest to the feet.
  const wave = m.kick * 0.55, g = m.glide * clamp(s.speed / 2.2, 0.35, 1);
  turnBy(p, B.chest, X, 0.09 * g * Math.sin(wave + 1.5));
  turnBy(p, B.spine, X, 0.13 * g * Math.sin(wave + 0.7));
  turnBy(p, B.hips, X, -0.13 * g * Math.sin(wave + 0.7));
  p.hips.z = -0.035 * g * Math.sin(wave);

  // Six-beat flutter.
  const speed = clamp(s.speed, 0, 3);
  const amp = (0.07 + 0.04 * speed) * (1 - m.glide);
  for (const right of [false, true]) {
    const a = m.kick + (right ? Math.PI : 0);
    const hip = -0.13 + amp * Math.sin(a) + 0.24 * g * Math.sin(wave - 0.5);
    const knee = 0.12 + amp * 1.05 * (1 + Math.sin(a - 1.1)) + 0.42 * g * (0.55 + 0.55 * Math.sin(wave - 1.9));
    const point = 1.02 + 0.22 * Math.sin(a - 1.9) + 0.15 * g * Math.sin(wave - 2.6);
    rig.leg(p, right, hip, -0.085 - 0.012 * m.glide, knee, point, -0.12);
  }
  const travel = Math.cos(s.pitch) * height;
  const behind = (s.heading > 0 ? s.z : POOL_LENGTH - s.z) / travel;
  const ahead = (s.heading > 0 ? POOL_LENGTH - s.z : s.z) / travel;
  const pushing = smooth(1.12, 1.02, behind);
  if (pushing > 0) {
    const kicked = [B.hipHalf, B.thigh, B.kneeHalf, B.shin, B.foot].flatMap((b) => [b, b + 13]).map((b) => [b, p.q[b]!.clone()] as const);
    feetOnWall(rig, p, Math.min(1.05, behind));
    for (const [b, from] of kicked) p.q[b]!.copy(from.slerp(p.q[b]!, pushing));
  }

  breathing(p, s, face, -0.18 - 0.35 * clamp(s.pitch, 0, 0.6) + 0.12 * m.together, s.roll * 0.85);

  for (const right of [false, true]) {
    swimArm(goal, right ? s.right : s.left, m.together, right);
    // Fingertips stop at the wall ahead instead of going through it.
    goal.wrist.y = Math.min(goal.wrist.y, Math.max(0.05, ahead - 0.43 - 0.2));
    rig.arm(p, right, goal);
  }
}

export function flightPose(rig: Rig, p: Pose, s: SwimmerState): void {
  prone(p.orient, s.heading, s.pitch, s.roll, s.yaw);
  const t = s.phaseTime;
  // A slight pike over the top, straightening for the entry.
  const pike = 0.35 * smooth(0.05, 0.2, t) * (1 - smooth(0.3, 0.55, t));
  turnBy(p, B.spine, X, pike * 0.6);
  look(p, 0.12 + pike * 0.4, 0);
  for (const right of [false, true]) {
    rig.leg(p, right, 0.06 - pike, -0.1, 0.05, 1.12, -0.05);
    put(goal, READY);
    streamline(goal, 1, right);
    rig.arm(p, right, goal);
  }
}

/** Seconds on the block before "take your marks" folds the swimmer into the track start. */
export const MARKS = 0.55;

export function blockPose(rig: Rig, p: Pose, s: SwimmerState, m: Motion, height: number): void {
  const yaw = headingAngle(s.heading);
  p.orient.setFromAxisAngle(Y, yaw);
  if (s.phaseTime < MARKS) {
    standing(rig, p, m.time);
    p.offset.y = BLOCK_HEIGHT + 1.05 * height - s.y;
    return;
  }
  const lean = clamp(-s.pitch, -0.35, 1.1);
  const breathe = Math.sin(m.time * 2.1) * 0.012;
  // Body space is the world's axes here, measured from the state's position.
  const world = (x: number, y: number, z: number) => v.set(x, (y - s.y) / height, (z * s.heading - s.z * s.heading) / height);
  const hipY = 0.775 + 0.07 * Math.max(0, lean) + 0.04 * Math.min(0, lean);
  const hipZ = -0.43 + 0.27 * lean;
  world(0, BLOCK_HEIGHT + hipY * height, hipZ);
  p.hips.copy(v);
  p.hips.y += 0.08;
  turnBy(p, B.hips, X, 1.3 + 0.18 * lean);
  turnBy(p, B.spine, X, 0.38 + breathe);
  turnBy(p, B.chest, X, 0.3 - 0.1 * lean);
  look(p, 0.1 - 0.45 * Math.max(0, lean), 0);
  // Track start: left foot at the front edge, right foot back on its toes.
  foot.identity();
  rig.legTo(p, false, world(0.1, BLOCK_HEIGHT + 0.085 * height, -0.2).clone(), 0.12, foot);
  const heel = 0.55 + 0.35 * Math.max(0, lean);
  foot.setFromAxisAngle(X, heel);
  rig.legTo(p, true, world(-0.1, BLOCK_HEIGHT + (0.085 + 0.13 * Math.sin(heel)) * height, -0.68).clone(), 0.12, foot);
  for (const right of [false, true]) {
    // Fingers curl over the front edge.
    const grip = world(right ? -0.19 : 0.19, BLOCK_HEIGHT + 0.075 * height, -0.03 + 0.12 * Math.max(0, lean - 0.6)).clone();
    rig.toChest(p, grip, right, goal.wrist);
    goal.pole.set(0.8, 0.5, -0.6);
    goal.palm.set(0, -1, -0.5);
    goal.flex = -0.1;
    goal.curl = 0.35;
    rig.arm(p, right, goal);
  }
}

/**
 * Tuck, somersault, feet on the wall, twist to the front. It all follows from turnT and which wall
 * this is, never from `heading`, so it can't matter when the simulation flips that.
 */
export function turnPose(rig: Rig, p: Pose, s: SwimmerState, m: Motion, face: Face, height: number): void {
  const t = clamp(s.turnT, 0, 1);
  const farWall = s.z > POOL_LENGTH / 2;
  const over = smooth(0.04, 0.58, t), twist = smooth(0.55, 0.98, t);
  p.orient.setFromAxisAngle(Y, farWall ? 0 : Math.PI)
    .multiply(q.setFromAxisAngle(X, Math.PI / 2 - s.pitch * (1 - over) + Math.PI * over))
    .multiply(q.setFromAxisAngle(Y, -s.roll * (1 - over) + Math.PI * twist));
  const tuck = smooth(0.02, 0.26, t) * (1 - smooth(0.5, 0.85, t));
  turnBy(p, B.hips, X, 0.25 * tuck);
  turnBy(p, B.spine, X, 0.5 * tuck);
  turnBy(p, B.chest, X, 0.4 * tuck);
  look(p, 0.9 * tuck - 0.05, 0);
  face.eyes = 1 - 0.8 * tuck;
  for (const right of [false, true]) {
    rig.leg(p, right, 0.05 - 1.9 * tuck, -0.07, 0.15 + 2.0 * tuck, 0.9 - 0.4 * tuck, 0);
  }
  // Feet meet the wall as the somersault ends.
  const plant = smooth(0.42, 0.62, t);
  if (plant > 0) {
    const legs = [B.hipHalf, B.thigh, B.kneeHalf, B.shin, B.foot].flatMap((b) => [b, b + 13]).map((b) => [b, p.q[b]!.clone()] as const);
    feetOnWall(rig, p, (farWall ? POOL_LENGTH - s.z : s.z) / height);
    for (const [b, from] of legs) p.q[b]!.copy(from.slerp(p.q[b]!, plant));
  }
  // Arms: down by the hips for the tumble, then up past the face into the streamline.
  const down = smooth(0, 0.25, t), up = smooth(0.42, 0.92, t);
  for (const right of [false, true]) {
    if (up <= 0) {
      put(goal, READY);
      streamline(goal, m.together, right);
      goal.wrist.multiplyScalar(1 - down).addScaledVector(v.set(0.08, -0.42, 0.18), down).addScaledVector(v.set(0.1, 0, 0.4), Math.sin(Math.PI * down) * 0.8);
      goal.pole.set(0.8, 0, -0.8);
      goal.palm.set(0, lerp(-0.1, -0.7, down), lerp(1, 0.6, down));
    } else {
      put(goal, READY);
      streamline(goal, 1, right);
      goal.wrist.multiplyScalar(up).addScaledVector(v.set(0.08, -0.42, 0.18), 1 - up).addScaledVector(v.set(-0.02, 0, 0.3), Math.sin(Math.PI * up) * 0.9);
      goal.pole.set(0.8, 0, -0.8);
      goal.palm.set(0, lerp(-0.7, -0.1, up), lerp(0.6, 1, up));
    }
    rig.arm(p, right, goal);
  }
}

/** Upright in the water, looking back down the pool. */
export function finishedPose(rig: Rig, p: Pose, s: SwimmerState, m: Motion, face: Face, height: number): void {
  const t = m.time;
  const around = Math.PI * smooth(0.35, 1.3, s.phaseTime);
  const bob = 0.02 * Math.sin(t * 2.4);
  const won = s.place === 1;
  p.orient.setFromAxisAngle(Y, headingAngle(s.heading) + around + 0.08 * Math.sin(t * 0.7))
    .multiply(q.setFromAxisAngle(X, 0.1 + 0.03 * Math.sin(t * 1.3)));
  const pump = won ? 0.5 + 0.5 * Math.sin(t * 7) : 0;
  p.offset.y = (won ? -0.33 : -0.4) * height + bob + 0.035 * pump - s.y;
  turnBy(p, B.chest, X, -0.06 + 0.03 * Math.sin(t * 3.2));
  look(p, won ? -0.18 : -0.02, 0.18 * Math.sin(t * 0.55), won ? -0.06 : 0);
  face.mouth = won ? 0.75 : 0.3 + 0.22 * Math.sin(t * 3.2);
  for (const right of [false, true]) {
    const a = t * 4.2 + (right ? Math.PI : 0);
    rig.leg(p, right, -0.75 + 0.22 * Math.sin(a), 0.22 + 0.14 * Math.cos(a), 1.0 + 0.45 * Math.sin(a + 0.8), 0.55, 0.2);
    if (right && won) {
      goal.wrist.set(0.04, 0.5 + 0.12 * pump, 0.05);
      goal.pole.set(1, -0.1, 0.25);
      goal.palm.set(-0.55, 0, 1);
      goal.flex = 0;
      goal.curl = 1;
    } else {
      const c = t * 3.6;
      goal.wrist.set(0.2 + 0.12 * Math.sin(c), -0.1 + 0.03 * Math.cos(c * 2), 0.3 - 0.05 * Math.sin(c));
      goal.pole.set(0.9, -0.5, -0.4);
      goal.palm.set(-0.3 * Math.cos(c), -1, 0.1);
      goal.flex = 0.05;
      goal.curl = 0.08;
    }
    rig.arm(p, right, goal);
  }
}

/** Relaxed, on the ground. The body centre sits 1.05 above the soles. */
export function standing(rig: Rig, p: Pose, t: number): void {
  const sway = Math.sin(t * 0.62), breath = Math.sin(t * 1.7);
  p.hips.set(0.014 * sway, -0.012, 0);
  turnBy(p, B.hips, Z, 0.022 * sway);
  turnBy(p, B.spine, Z, -0.028 * sway);
  turnBy(p, B.spine, X, -0.02 + 0.006 * breath);
  turnBy(p, B.chest, X, 0.02 - 0.014 * breath);
  look(p, -0.02 + 0.03 * Math.sin(t * 0.41), 0.13 * Math.sin(t * 0.33) * Math.sin(t * 0.19 + 1), 0.02 * sway);
  for (const right of [false, true]) {
    const s = right ? -1 : 1;
    foot.setFromAxisAngle(Y, s * 0.2);
    rig.legTo(p, right, v.set(s * 0.118, 0.085 - 1.05, -0.02), 0.25, foot);
    goal.wrist.set(0.066 + 0.004 * breath, -0.5, 0.055 + 0.01 * s * sway);
    goal.pole.set(0.45, 0, -1);
    goal.palm.set(-1, 0, -0.35);
    goal.flex = 0;
    goal.curl = 0.17;
    rig.arm(p, right, goal, 0.02 * breath);
  }
}
