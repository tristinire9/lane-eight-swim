import * as THREE from 'three';
import type { HairStyle } from '../../types';
import { bodySdf, hairSdf, headSdf, J, smooth } from './shape';
import { surfaceNets, type NetMesh, type Sdf } from './surfaceNets';

/** Bones. The arm and leg bones repeat for the right side at an offset. */
export const B = {
  hips: 0, spine: 1, chest: 2, neck: 3, head: 4,
  clav: 5, shoulderHalf: 6, upper: 7, elbowHalf: 8, fore: 9, hand: 10, finger1: 11, finger2: 12,
  hipHalf: 13, thigh: 14, kneeHalf: 15, shin: 16, foot: 17,
} as const;
/** Add to a left limb bone index to get the right one. */
export const RIGHT = 13;
export const BONE_COUNT = 5 + 13 * 2;

const [HX, HY, HZ] = J.hip, [KX, KY, KZ] = J.knee, [AX, AY, AZ] = J.ankle;
/** Left-side rest positions (body space, soles at y = 0) and parents, by bone index. */
export const REST: { parent: number; at: readonly [number, number, number] }[] = [
  { parent: -1, at: [0, 0.97, 0] },
  { parent: 0, at: [0, J.spineY, -0.01] },
  { parent: 1, at: [0, J.chestY, -0.015] },
  { parent: 2, at: [0, J.neckY, -0.018] },
  { parent: 3, at: [0, J.headY, -0.004] },
  { parent: 2, at: [0.03, J.armY + 0.01, 0] },
  { parent: 5, at: [J.shoulderX, J.armY, 0] },
  { parent: 5, at: [J.shoulderX, J.armY, 0] },
  { parent: 7, at: [J.elbowX, J.armY, 0] },
  { parent: 7, at: [J.elbowX, J.armY, 0] },
  { parent: 9, at: [J.wristX, J.armY, 0] },
  { parent: 10, at: [J.knuckleX, J.armY, 0] },
  { parent: 11, at: [J.fingerX, J.armY - 0.003, 0] },
  { parent: 0, at: [HX, HY, HZ] },
  { parent: 0, at: [HX, HY, HZ] },
  { parent: 14, at: [KX, KY, KZ] },
  { parent: 14, at: [KX, KY, KZ] },
  { parent: 16, at: [AX, AY, AZ] },
];
for (let i = 5; i < 18; i++) {
  const r = REST[i]!;
  REST.push({ parent: r.parent >= 5 ? r.parent + RIGHT : r.parent, at: [-r.at[0], r.at[1], r.at[2]] });
}

const W = new Float32Array(BONE_COUNT);
/** Share `amount` between a parent, a half-way bone and a child as u runs 0..1 across the joint. */
function joint(u: number, amount: number, half: number, child: number): [number, number] {
  const toHalf = smooth(0, 0.55, u), toChild = smooth(0.45, 1, u);
  W[child]! += amount * toChild;
  if (half >= 0) W[half]! += amount * (toHalf - toChild);
  return [amount * (1 - (half >= 0 ? toHalf : smooth(0, 1, u))), amount * toChild];
}

/** Bone weights for a rest-pose point, left in W. */
function weigh(px: number, y: number, z: number): { arm: number; leg: number; head: number } {
  W.fill(0);
  const x = Math.abs(px), side = px < 0 ? RIGHT : 0;
  // Arm: the border runs from the armpit up and in over the shoulder.
  const uArm = (x - 0.135 - Math.max(0, 1.45 - y) * 0.75) / 0.12;
  const isArm = y > 1.3 ? smooth(0, 1, uArm) : 0;
  let body = 1;
  if (isArm > 0) {
    const [rest, upper] = joint(uArm, 1, B.shoulderHalf + side, B.upper + side);
    body = rest;
    if (x > 0.4) {
      W[B.upper + side]! -= upper;
      const [u, f] = joint((x - (J.elbowX - 0.055)) / 0.11, upper, B.elbowHalf + side, B.fore + side);
      W[B.upper + side]! += u;
      if (x > 0.56) {
        W[B.fore + side]! -= f;
        const h = smooth(0.6, 0.76, x) * f;
        W[B.fore + side]! += f - h;
        const thumb = z > 0.043 && x < 0.85 ? smooth(0.043, 0.05, z) : 0;
        const f1 = smooth(J.knuckleX - 0.014, J.knuckleX + 0.014, x) * h * (1 - thumb);
        const f2 = smooth(J.fingerX - 0.012, J.fingerX + 0.012, x) * f1;
        W[B.hand + side]! += h - f1;
        W[B.finger1 + side]! += f1 - f2;
        W[B.finger2 + side]! += f2;
      }
    }
    // The collar bone carries the inner shoulder.
    const c = smooth(0.03, 0.15, x) * smooth(1.36, 1.46, y) * body;
    W[B.clav + side]! += c;
    body -= c;
  } else if (y > 1.36 && y < 1.6) {
    const c = smooth(0.03, 0.15, x) * smooth(1.36, 1.46, y) * smooth(1.58, 1.52, y);
    W[B.clav + side]! += c;
    body -= c;
  }
  // Leg: the crease slopes from the hip bone down to the crotch.
  const uLeg = (0.93 + x * 0.42 - (z < 0 ? 0.02 : 0) - y) / 0.13 + 0.1;
  let leg = 0;
  if (uLeg > 0 && y < 1.1) {
    const inner = smooth(-0.004, 0.03, x);
    const amount = body * inner;
    const [rest, thigh] = joint(uLeg, amount, B.hipHalf + side, B.thigh + side);
    leg = amount - rest;
    body = body - amount + rest;
    if (y < 0.6) {
      W[B.thigh + side]! -= thigh;
      const [t, s] = joint((KY + 0.065 - y) / 0.13, thigh, B.kneeHalf + side, B.shin + side);
      W[B.thigh + side]! += t;
      if (y < 0.16) {
        const a = smooth(0.14, 0.05, y + Math.max(0, z) * 0.15) * s;
        W[B.shin + side]! -= a;
        W[B.foot + side]! += a;
      }
    }
  }
  const toSpine = smooth(J.spineY - 0.1, J.spineY + 0.08, y);
  const toChest = smooth(J.chestY - 0.09, J.chestY + 0.07, y);
  const toNeck = smooth(1.5, 1.585, y);
  const toHead = smooth(1.605, 1.67, y + z * 0.35);
  W[B.hips]! += body * (1 - toSpine);
  W[B.spine]! += body * (toSpine - toChest);
  W[B.chest]! += body * (toChest - toNeck);
  W[B.neck]! += body * (toNeck - toHead);
  W[B.head]! += body * toHead;
  return { arm: isArm, leg, head: toNeck };
}

/** Morph target 0: how a point moves at build = 1.2, away from the limb's or the trunk's axis. */
function buildDelta(px: number, y: number, z: number, part: { arm: number; leg: number; head: number }): [number, number, number] {
  const s = Math.sign(px), x = Math.abs(px);
  const trunk: [number, number, number] = [
    x * (0.13 - 0.06 * smooth(1.22, 1.42, y)) * (1 - 0.65 * part.head),
    0,
    z * 0.17 * (1 - 0.65 * part.head) + 0.012 * Math.exp(-(((y - 1.12) / 0.12) ** 2)) * smooth(0, 0.08, z),
  ];
  const hand = smooth(0.7, 0.76, x);
  const armK = 0.2 - 0.12 * hand;
  const arm = [0, (y - J.armY) * armK, z * armK];
  const t = Math.min(1.1, Math.max(0, (HY - y) / (HY - AY)));
  const lx = HX + (AX - HX) * t;
  const legK = 0.19 - 0.11 * smooth(0.15, 0.06, y);
  const leg = [(x - lx) * legK, 0, z * legK];
  const g = 1 - part.arm - part.leg;
  return [
    s * (trunk[0] * g + arm[0]! * part.arm + leg[0]! * part.leg),
    trunk[1] * g + arm[1]! * part.arm + leg[1]! * part.leg,
    trunk[2] * g + arm[2]! * part.arm + leg[2]! * part.leg,
  ];
}
/** The arms start this much further out per unit of build, so the shoulders widen too. */
export const SHOULDER_PER_BUILD = 0.055;
export const HIP_PER_BUILD = 0.05;

/** Morph target 1: the jaw dropping open. */
function jawDelta(x: number, y: number, z: number): [number, number, number] {
  const w = smooth(1.676, 1.664, y) * smooth(1.6, 1.635, y) * smooth(-0.01, 0.06, z) * smooth(0.075, 0.03, Math.abs(x));
  return [-x * 0.18 * w, -0.017 * w, -0.004 * w];
}

function occlusion(f: Sdf, p: number[], n: number[], i: number): number {
  let ao = 1;
  for (const [d, k] of [[0.02, 0.5], [0.06, 0.5]] as const) {
    const v = f(p[i]! + n[i]! * d, p[i + 1]! + n[i + 1]! * d, p[i + 2]! + n[i + 2]! * d);
    ao -= k * Math.max(0, 1 - Math.max(0, v) / d);
  }
  return Math.max(0, ao);
}

function assemble(net: NetMesh, f: Sdf, morphs: boolean): THREE.BufferGeometry {
  const count = net.position.length / 3;
  const { position: p, normal: n } = net;
  const skinIndex = new Uint8Array(count * 4), skinWeight = new Float32Array(count * 4);
  const ao = new Float32Array(count), pos = new Float32Array(count * 3);
  const build = new Float32Array(count * 3), jaw = new Float32Array(count * 3);
  for (let v = 0; v < count; v++) {
    const x = p[v * 3]!, y = p[v * 3 + 1]!, z = p[v * 3 + 2]!;
    const part = weigh(x, y, z);
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      let best = 0;
      for (let b = 1; b < BONE_COUNT; b++) if (W[b]! > W[best]!) best = b;
      const w = Math.max(0, W[best]!);
      skinIndex[v * 4 + k] = best;
      skinWeight[v * 4 + k] = w;
      sum += w;
      W[best] = -1;
    }
    for (let k = 0; k < 4; k++) skinWeight[v * 4 + k]! /= sum;
    if (morphs) {
      build.set(buildDelta(x, y, z, part), v * 3);
      jaw.set(jawDelta(x, y, z), v * 3);
    }
    ao[v] = occlusion(f, p, n, v * 3);
    pos.set([x, y - J.centreY, z], v * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  g.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
  g.setIndex(net.index);
  if (morphs) {
    g.morphTargetsRelative = true;
    g.morphAttributes['position'] = [new THREE.BufferAttribute(build, 3), new THREE.BufferAttribute(jaw, 3)];
  }
  // The pose moves far outside the rest pose, so use one sphere that holds any of them.
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.7);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-1.4, -1.4, -1.4), new THREE.Vector3(1.4, 1.4, 1.4));
  return g;
}

function cull(net: NetMesh, keep: (x: number, y: number, z: number) => boolean): NetMesh {
  const { position: p, normal: n, index } = net;
  const out: NetMesh = { position: [], normal: [], index: [] };
  const map = new Map<number, number>();
  const ok = (v: number) => keep(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!);
  for (let i = 0; i < index.length; i += 3) {
    const tri = [index[i]!, index[i + 1]!, index[i + 2]!];
    if (!tri.some(ok)) continue;
    for (const v of tri) {
      let m = map.get(v);
      if (m === undefined) {
        m = out.position.length / 3;
        map.set(v, m);
        for (let k = 0; k < 3; k++) { out.position.push(p[v * 3 + k]!); out.normal.push(n[v * 3 + k]!); }
      }
      out.index.push(m);
    }
  }
  return out;
}

export function buildBody(): THREE.BufferGeometry {
  const net = surfaceNets(bodySdf, [
    { min: [-0.264, 0.8, -0.168], max: [0.264, 1.6, 0.168], cell: [0.0264, 0.027, 0.026] },
    { min: [-0.0045, 0.105, -0.13], max: [0.23, 0.85, 0.13], cell: [0.022, 0.042, 0.022], mirror: true },
    { min: [0.075, -0.008, -0.11], max: [0.2, 0.15, 0.185], cell: [0.0155, 0.0175, 0.02], mirror: true },
    { min: [0.215, 1.39, -0.09], max: [0.735, 1.56, 0.09], cell: [0.036, 0.0175, 0.0175], mirror: true },
    { min: [0.71, 1.435, -0.06], max: [0.93, 1.515, 0.076], cell: [0.0155, 0.0098, 0.0096], mirror: true },
    { min: [-0.1105, 1.565, -0.13], max: [0.1105, 1.86, 0.045], cell: [0.017, 0.017, 0.017] },
    { min: [-0.1105, 1.565, 0.017], max: [0.1105, 1.86, 0.135], cell: [0.0092, 0.0102, 0.0135] },
  ]);
  return assemble(net, bodySdf, true);
}

export function buildHair(style: HairStyle): THREE.BufferGeometry | null {
  const f = hairSdf(style);
  if (!f) return null;
  const cell = style === 'mohawk' ? 0.008 : style === 'cap' ? 0.0155 : 0.0115;
  const low = style === 'long' ? 1.37 : 1.6;
  const net = cull(
    surfaceNets(f, [{ min: [-0.1395, low, -0.19], max: [0.1395, 1.93, 0.13], cell: style === 'long' ? [0.0145, 0.021, 0.0145] : [cell, cell, cell] }]),
    (x, y, z) => bodySdf(x, y, z) > -0.004,
  );
  return assemble(net, f, false);
}

/** Lenses, nose bridge and strap. The attribute `part` is 1 on the lenses. */
export function buildGoggles(style: HairStyle): THREE.BufferGeometry {
  const hair = hairSdf(style);
  const under: Sdf = (x, y, z) => Math.min(headSdf(x, y, z), hair ? hair(x, y, z) : 1);
  const net: NetMesh = { position: [], normal: [], index: [] };
  const part: number[] = [];
  const grid = (rows: number, cols: number, lens: number, at: (r: number, c: number) => [number, number, number], flip = false) => {
    const base = net.position.length / 3;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      net.position.push(...at(r / rows, c / cols));
      net.normal.push(0, 0, 0);
      part.push(lens);
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = base + r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
      if (flip) net.index.push(a, d, b, b, d, e); else net.index.push(a, b, d, b, e, d);
    }
  };
  // Strap: a band round the head from temple to temple, lying on whatever is underneath.
  const surfaceAt = (y: number, a: number): number => {
    let r = 0.16;
    for (let i = 0; i < 40; i++) {
      const d = under(Math.sin(a) * r, y, Math.cos(a) * r - 0.01);
      if (d < 0.0004) break;
      r -= Math.max(0.0004, d * 0.8);
    }
    return r;
  };
  const from = 0.62, to = Math.PI * 2 - 0.62;
  const cols = 32;
  const mids = Array.from({ length: cols + 1 }, (_, c) => {
    const a = from + ((to - from) * c) / cols;
    const back = smooth(0.03, -0.1, Math.cos(a) * 0.09);
    const y = 1.738 + 0.026 * back;
    return { a, y, r: surfaceAt(y, a) };
  });
  const profile = [[-0.008, -0.002], [-0.0065, 0.0032], [0, 0.0042], [0.0065, 0.0032], [0.008, -0.002]] as const;
  grid(4, cols, 0, (rt, ct) => {
    const m = mids[Math.round(ct * cols)]!;
    const [h, out] = profile[Math.round(rt * 4)]!;
    const y = m.y + h;
    const r = Math.max(surfaceAt(y, m.a), m.r - 0.004) + out;
    return [Math.sin(m.a) * r, y, Math.cos(m.a) * r - 0.01];
  }, true);
  // Eye cups: a domed oval over each eye, wrapping towards the temple.
  for (const s of [1, -1]) {
    const cup = (rt: number, ct: number, ring: readonly (readonly [number, number])[]): [number, number, number] => {
      const [scale, lift] = ring[Math.round(rt * (ring.length - 1))]!;
      const a = ct * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      const ex = 0.0375 + c * 0.0255 * scale;
      const ey = 1.7385 + sn * (0.0165 + 0.002 * c) * scale;
      const wrap = 0.093 - Math.max(0, ex - 0.022) ** 2 * 9;
      return [s * ex, ey, wrap + lift];
    };
    const frame = [[1.08, -0.018], [1.12, 0.001], [1.0, 0.0065], [0.9, 0.0062]] as const;
    grid(3, 18, 0, (r, c) => cup(r, c, frame), s < 0);
    const lens = [[0.92, 0.0055], [0.8, 0.0085], [0.5, 0.0115], [0.02, 0.0125]] as const;
    grid(3, 18, 1, (r, c) => cup(r, c, lens), s < 0);
  }
  grid(3, 6, 0, (r, c) => {
    const x = (c - 0.5) * 0.03, a = (r - 0.5) * 2.6;
    return [x, 1.744 + Math.sin(a) * 0.0035, 0.0985 + Math.cos(a) * 0.004 - x * x * 14 + 0.002];
  }, false);

  const g = assemble(net, under, false);
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(part), 1));
  g.computeVertexNormals();
  // All of it rides on the head.
  const count = part.length;
  const si = new Uint8Array(count * 4), sw = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { si[i * 4] = B.head; sw[i * 4] = 1; }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  return g;
}

/** Geometry shared by every swimmer; GPU buffers are freed when the last user lets go. */
const cache = new Map<string, { geometry: THREE.BufferGeometry | null; users: number }>();
export function acquire(key: string, build: () => THREE.BufferGeometry | null): THREE.BufferGeometry | null {
  let entry = cache.get(key);
  if (!entry) cache.set(key, (entry = { geometry: build(), users: 0 }));
  entry.users++;
  return entry.geometry;
}
export function release(key: string): void {
  const entry = cache.get(key);
  if (entry && --entry.users <= 0) {
    entry.users = 0;
    entry.geometry?.dispose();
  }
}
