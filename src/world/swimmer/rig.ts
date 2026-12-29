import * as THREE from 'three';
import { B, BONE_COUNT, HIP_PER_BUILD, REST, RIGHT, SHOULDER_PER_BUILD } from './geometry';
import { J } from './shape';

const V = THREE.Vector3, Q = THREE.Quaternion;
const X = new V(1, 0, 0), Y = new V(0, 1, 0), Z = new V(0, 0, 1);

/** A full pose: local bone rotations plus where the whole body sits relative to the swimmer's position. */
export class Pose {
  readonly q = Array.from({ length: BONE_COUNT }, () => new Q());
  /** Orientation of the body in the world. */
  readonly orient = new Q();
  /** World offset of the body centre from the state's position. */
  readonly offset = new V();
  /** Shift of the hips in body space. */
  readonly hips = new V();

  copy(o: Pose): void {
    for (let i = 0; i < BONE_COUNT; i++) this.q[i]!.copy(o.q[i]!);
    this.orient.copy(o.orient);
    this.offset.copy(o.offset);
    this.hips.copy(o.hips);
  }
  reset(): void {
    for (const q of this.q) q.identity();
    this.orient.identity();
    this.offset.set(0, 0, 0);
    this.hips.set(0, 0, 0);
  }
}

/** Where an arm should go, for the left side; mirrored for the right. */
export interface ArmGoal {
  /** Wrist relative to the resting shoulder joint, in chest axes. */
  wrist: THREE.Vector3;
  /** Which way the elbow points. */
  pole: THREE.Vector3;
  /** Which way the palm faces. */
  palm: THREE.Vector3;
  /** Hand bent back (+) or towards the palm (-). */
  flex: number;
  /** 0 flat hand .. 1 fist. */
  curl: number;
}
export const armGoal = (): ArmGoal => ({ wrist: new V(), pole: new V(), palm: new V(), flex: 0, curl: 0 });

const L1 = J.elbowX - J.shoulderX, L2 = J.wristX - J.elbowX;
const HIP = new V(...J.hip), KNEE = new V(...J.knee), ANKLE = new V(...J.ankle);
const THIGH = KNEE.distanceTo(HIP), SHIN = ANKLE.distanceTo(KNEE);
const at = (i: number) => new V(...REST[i]!.at);

const m4 = new THREE.Matrix4();
const v1 = new V(), v2 = new V(), v3 = new V(), v4 = new V(), v5 = new V(), v6 = new V();
const q1 = new Q(), q2 = new Q(), q3 = new Q(), q4 = new Q();

/** Rotation that takes the x, y, z axes to these. */
const basis = (out: THREE.Quaternion, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) =>
  out.setFromRotationMatrix(m4.makeBasis(x, y, z));
/** Remove the part of v along the unit vector n, and normalise. */
const across = (v: THREE.Vector3, n: THREE.Vector3) => v.addScaledVector(n, -v.dot(n)).normalize();
const mirror = (q: THREE.Quaternion) => q.set(q.x, -q.y, -q.z, q.w);
const inverse = (q: THREE.Quaternion) => q.conjugate();
const halve = (out: THREE.Quaternion, q: THREE.Quaternion) => out.identity().slerp(q, 0.5);

/** Rest frames of the leg bones: they slope outwards a little. */
const legBasis = (out: THREE.Quaternion, axis: THREE.Vector3, front: THREE.Vector3) => {
  v5.copy(axis).negate();
  v6.crossVectors(v5, front).normalize();
  return basis(out, v6, v5, v4.crossVectors(v6, v5));
};
const thighRest = inverse(legBasis(new Q(), KNEE.clone().sub(HIP).normalize(), Z));
const shinRest = inverse(legBasis(new Q(), ANKLE.clone().sub(KNEE).normalize(), Z));

export class Rig {
  readonly group = new THREE.Group();
  readonly bones: THREE.Bone[] = [];
  readonly skeleton: THREE.Skeleton;
  private shoulderOut = 0;
  private hipOut = 0;

  constructor() {
    const inverses: THREE.Matrix4[] = [];
    for (let i = 0; i < BONE_COUNT; i++) {
      const { parent } = REST[i]!;
      const bone = new THREE.Bone();
      bone.position.copy(at(i));
      if (parent < 0) { bone.position.y -= J.centreY; this.group.add(bone); } else {
        bone.position.sub(at(parent));
        this.bones[parent]!.add(bone);
      }
      this.bones.push(bone);
      const p = at(i);
      inverses.push(new THREE.Matrix4().makeTranslation(-p.x, J.centreY - p.y, -p.z));
    }
    this.skeleton = new THREE.Skeleton(this.bones, inverses);
  }

  setProportions(height: number, build: number): void {
    this.group.scale.setScalar(height);
    this.shoulderOut = (build - 1) * SHOULDER_PER_BUILD;
    this.hipOut = (build - 1) * HIP_PER_BUILD;
    for (const [bones, out] of [[[B.shoulderHalf, B.upper], this.shoulderOut], [[B.hipHalf, B.thigh], this.hipOut]] as const) {
      for (const b of bones) {
        const rest = REST[b]!.at[0] - REST[REST[b]!.parent]!.at[0];
        this.bones[b]!.position.x = rest + out;
        this.bones[b + RIGHT]!.position.x = -rest - out;
      }
    }
  }

  apply(p: Pose): void {
    for (let i = 0; i < BONE_COUNT; i++) this.bones[i]!.quaternion.copy(p.q[i]!);
    this.bones[0]!.position.set(p.hips.x, REST[0]!.at[1] - J.centreY + p.hips.y, p.hips.z);
    this.group.position.copy(p.offset);
    this.group.quaternion.copy(p.orient);
  }

  /** Solve one arm. Everything is worked out for a left arm and mirrored at the end for the right. */
  arm(p: Pose, right: boolean, goal: ArmGoal, shrug = 0): void {
    const side = right ? RIGHT : 0;
    const lift = THREE.MathUtils.clamp(goal.wrist.y / 0.55, -1, 1);
    const fwd = THREE.MathUtils.clamp(goal.wrist.z / 0.55, -1, 1);
    const clav = q1.setFromAxisAngle(Z, (lift > 0 ? 0.42 : 0.12) * lift + shrug);
    q2.setFromAxisAngle(Y, -0.24 * fwd);
    clav.premultiply(q2);
    // Shoulder joint after the collar bone has moved, relative to its rest place.
    const pivot = REST[B.clav]!.at;
    const shoulder = v1.set(J.shoulderX + this.shoulderOut - pivot[0], J.armY - pivot[1], -pivot[2]).applyQuaternion(clav);
    shoulder.x -= J.shoulderX - pivot[0];
    shoulder.y -= J.armY - pivot[1];
    shoulder.z += pivot[2];

    const u = v2.copy(goal.wrist).sub(shoulder);
    const d = THREE.MathUtils.clamp(u.length(), 0.09, L1 + L2 - 0.002);
    u.normalize();
    const cos = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
    const pole = across(v3.copy(goal.pole), u);
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const a = v4.copy(u).multiplyScalar(cos).addScaledVector(pole, sin); // upper arm direction
    const f = v5.copy(u).multiplyScalar(d).addScaledVector(a, -L1).normalize(); // forearm direction
    const bend = across(v3.negate(), a);
    const hinge = v6.crossVectors(bend, a);
    const upper = basis(q2, a, hinge, bend);
    const fore = basis(q3, f, hinge, v1.crossVectors(f, hinge));
    // Turn the forearm so that the palm (-hinge) faces the goal.
    const palm = across(v2.copy(goal.palm), f);
    const from = v3.copy(hinge).negate();
    const twist = THREE.MathUtils.clamp(Math.atan2(v1.crossVectors(from, palm).dot(f), from.dot(palm)), -1.9, 1.9);
    const hand = q4.setFromAxisAngle(f, twist).multiply(fore);
    fore.premultiply(new Q().setFromAxisAngle(f, twist * 0.5));

    hand.premultiply(inverse(p.q[B.hand + side]!.copy(fore)));
    fore.premultiply(inverse(p.q[B.fore + side]!.copy(upper)));
    upper.premultiply(inverse(p.q[B.upper + side]!.copy(clav)));
    hand.multiply(p.q[B.finger1]!.setFromAxisAngle(Z, goal.flex));
    const set = (bone: number, q: THREE.Quaternion) => {
      p.q[bone + side]!.copy(q);
      if (right) mirror(p.q[bone + side]!);
    };
    set(B.clav, clav);
    set(B.upper, upper);
    set(B.fore, fore);
    set(B.hand, hand);
    halve(p.q[B.shoulderHalf + side]!, p.q[B.upper + side]!);
    halve(p.q[B.elbowHalf + side]!, p.q[B.fore + side]!);
    set(B.finger1, q1.setFromAxisAngle(Z, -0.08 - 1.55 * goal.curl));
    set(B.finger2, q1.setFromAxisAngle(Z, -0.06 - 1.75 * goal.curl));
  }

  /**
   * Leg by joint angles: hip swings the thigh back (+) or forward (-), spread moves it out,
   * knee bends the shin back, point stretches the toes.
   */
  leg(p: Pose, right: boolean, hip: number, spread: number, knee: number, point: number, turnOut = 0): void {
    const side = right ? RIGHT : 0, s = right ? -1 : 1;
    p.q[B.thigh + side]!.setFromAxisAngle(X, hip)
      .premultiply(q1.setFromAxisAngle(Z, s * spread))
      .multiply(q1.setFromAxisAngle(Y, s * turnOut));
    p.q[B.shin + side]!.setFromAxisAngle(X, knee);
    p.q[B.foot + side]!.setFromAxisAngle(X, point);
    halve(p.q[B.hipHalf + side]!, p.q[B.thigh + side]!);
    halve(p.q[B.kneeHalf + side]!, p.q[B.shin + side]!);
  }

  /**
   * Leg with the ankle at a point in body space (centre at the origin) and the foot at `foot` in body
   * axes. The hips' own shift and rotation are taken into account.
   */
  legTo(p: Pose, right: boolean, ankle: THREE.Vector3, kneeOut: number, foot: THREE.Quaternion): void {
    const side = right ? RIGHT : 0, s = right ? -1 : 1;
    const hipsRot = q4.copy(p.q[0]!);
    // Into the hips' frame, mirrored to a left leg.
    const t = v1.copy(ankle).sub(p.hips);
    t.y -= REST[0]!.at[1] - J.centreY;
    t.applyQuaternion(q1.copy(hipsRot).conjugate());
    t.x *= s;
    t.x -= HIP.x + this.hipOut; t.y -= HIP.y - REST[0]!.at[1]; t.z -= HIP.z;
    const d = THREE.MathUtils.clamp(t.length(), 0.2, THIGH + SHIN - 0.002);
    const u = v2.copy(t).normalize();
    const cos = (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d);
    const pole = across(v3.set(kneeOut, 0.25, 1), u);
    const a = new V().copy(u).multiplyScalar(cos).addScaledVector(pole, Math.sqrt(Math.max(0, 1 - cos * cos)));
    const f = new V().copy(u).multiplyScalar(d).addScaledVector(a, -THIGH).normalize();
    const front = new V().copy(pole);
    const thigh = legBasis(q1, a, front).multiply(thighRest);
    const shin = legBasis(q2, f, front).multiply(shinRest);
    // The foot's goal, mirrored and in the hips' frame.
    const ft = q3.copy(hipsRot).conjugate().multiply(foot);
    if (right) mirror(ft);
    ft.premultiply(new Q().copy(shin).conjugate());
    shin.premultiply(new Q().copy(thigh).conjugate());
    for (const [bone, q] of [[B.thigh, thigh], [B.shin, shin], [B.foot, ft]] as const) {
      p.q[bone + side]!.copy(q);
      if (right) mirror(p.q[bone + side]!);
    }
    halve(p.q[B.hipHalf + side]!, p.q[B.thigh + side]!);
    halve(p.q[B.kneeHalf + side]!, p.q[B.shin + side]!);
  }

  /** Express a body-space point as an arm goal's wrist: relative to the resting shoulder, in chest axes. */
  toChest(p: Pose, point: THREE.Vector3, right: boolean, out: THREE.Vector3): THREE.Vector3 {
    const pos = v1.copy(at(0));
    pos.y -= J.centreY;
    pos.add(p.hips);
    const rot = q1.copy(p.q[0]!);
    for (const b of [B.spine, B.chest]) {
      pos.add(v2.copy(at(b)).sub(at(REST[b]!.parent)).applyQuaternion(rot));
      rot.multiply(p.q[b]!);
    }
    out.copy(point).sub(pos).applyQuaternion(rot.conjugate());
    if (right) out.x = -out.x;
    const c = REST[B.chest]!.at;
    out.x -= J.shoulderX - c[0];
    out.y -= J.armY - c[1];
    out.z += c[2];
    return out;
  }
}
