/**
 * The swimmer's body as a signed distance field in the rest pose: standing, facing +z, arms straight
 * out along x (left = +x), palms down, soles at y = 0, crown at about y = 1.85. Metres.
 */
import type { HairStyle } from '../../types';

/** Joint positions of the left side (mirror x for the right). */
export const J = {
  centreY: 1.05,
  spineY: 1.1,
  chestY: 1.27,
  neckY: 1.535,
  headY: 1.665,
  shoulderX: 0.19,
  armY: 1.475,
  elbowX: 0.48,
  wristX: 0.735,
  knuckleX: 0.822,
  fingerX: 0.868,
  hip: [0.092, 0.95, 0],
  knee: [0.116, 0.5, 0.002],
  ankle: [0.132, 0.085, -0.02],
} as const;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const smin = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const a = x / rx, b = y / ry, c = z / rz;
  const k0 = Math.sqrt(a * a + b * b + c * c);
  if (k0 < 1e-5) return -Math.min(rx, ry, rz);
  const e = a / rx, f = b / ry, g = c / rz;
  const k1 = Math.sqrt(e * e + f * f + g * g);
  return (k0 * (k0 - 1)) / k1;
}

function cone(
  x: number, y: number, z: number,
  ax: number, ay: number, az: number, ra: number,
  bx: number, by: number, bz: number, rb: number,
): number {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const t = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  const ex = x - ax - dx * t, ey = y - ay - dy * t, ez = z - az - dz * t;
  return Math.sqrt(ex * ex + ey * ey + ez * ez) - (ra + (rb - ra) * t);
}

/** Ring: [position along the axis, half width, half depth, centre offset in depth]. */
type Ring = readonly [number, number, number, number];

const RING = { u: 0, v: 0, c: 0 };
/** Smooth (Catmull-Rom) interpolation of the rings at s. */
function ringAt(rings: readonly Ring[], s: number): void {
  const n = rings.length;
  let i = 0;
  while (i < n - 2 && s > rings[i + 1]![0]) i++;
  const p1 = rings[i]!, p2 = rings[i + 1]!, p0 = rings[Math.max(0, i - 1)]!, p3 = rings[Math.min(n - 1, i + 2)]!;
  const h = p2[0] - p1[0];
  const t = clamp((s - p1[0]) / h, 0, 1);
  const t2 = t * t, t3 = t2 * t;
  // Hermite weights, with the tangents folded into the four points.
  const a = (t3 - 2 * t2 + t) * h / (p2[0] - p0[0]), b = (t3 - t2) * h / (p3[0] - p1[0]);
  const w1 = 2 * t3 - 3 * t2 + 1 - b, w2 = 3 * t2 - 2 * t3 + a;
  RING.u = -a * p0[1] + w1 * p1[1] + w2 * p2[1] + b * p3[1];
  RING.v = -a * p0[2] + w1 * p1[2] + w2 * p2[2] + b * p3[2];
  RING.c = -a * p0[3] + w1 * p1[3] + w2 * p2[3] + b * p3[3];
}
/** Tube through the rings; s runs along it, u and v across. Rounded ends. */
function tube(rings: readonly Ring[], s: number, u: number, v: number): number {
  const s0 = rings[0]![0], s1 = rings[rings.length - 1]![0];
  const sc = clamp(s, s0, s1);
  ringAt(rings, sc);
  return ellipsoid(u, v - RING.c, s - sc, RING.u, RING.v, Math.min(RING.u, RING.v));
}

const TORSO: Ring[] = [
  [0.88, 0.1, 0.075, -0.004],
  [0.93, 0.146, 0.096, -0.008],
  [0.99, 0.154, 0.102, -0.01],
  [1.06, 0.142, 0.092, -0.002],
  [1.13, 0.133, 0.084, 0.005],
  [1.22, 0.145, 0.092, 0.008],
  [1.32, 0.165, 0.106, 0.004],
  [1.4, 0.172, 0.106, -0.004],
  [1.46, 0.158, 0.088, -0.014],
  [1.51, 0.11, 0.066, -0.02],
  [1.55, 0.06, 0.05, -0.02],
];
const NECK: Ring[] = [
  [1.49, 0.07, 0.066, -0.022],
  [1.56, 0.058, 0.059, -0.014],
  [1.62, 0.054, 0.058, -0.006],
  [1.68, 0.054, 0.06, 0],
];
const UPPER_ARM: Ring[] = [
  [0.17, 0.05, 0.054, -0.004],
  [0.28, 0.049, 0.053, 0.001],
  [0.36, 0.046, 0.05, 0.004],
  [0.44, 0.039, 0.041, 0.001],
  [0.485, 0.036, 0.04, 0],
];
const FOREARM: Ring[] = [
  [0.47, 0.036, 0.04, 0],
  [0.54, 0.04, 0.045, 0.002],
  [0.62, 0.034, 0.038, 0.001],
  [0.7, 0.024, 0.029, 0],
  [0.745, 0.02, 0.028, 0],
];
const PALM: Ring[] = [
  [0.735, 0.019, 0.027, 0],
  [0.765, 0.019, 0.034, 0.001],
  [0.8, 0.017, 0.041, 0],
  [0.825, 0.013, 0.041, -0.001],
];
const THIGH: Ring[] = [
  [0, 0.082, 0.09, -0.006],
  [0.12, 0.083, 0.092, 0.004],
  [0.26, 0.071, 0.081, 0.008],
  [0.38, 0.055, 0.063, 0.007],
  [0.45, 0.049, 0.056, 0.004],
];
const SHIN: Ring[] = [
  [0, 0.049, 0.055, 0.004],
  [0.06, 0.047, 0.053, -0.004],
  [0.14, 0.052, 0.058, -0.016],
  [0.25, 0.041, 0.046, -0.01],
  [0.35, 0.03, 0.035, 0],
  [0.42, 0.031, 0.036, 0.002],
];
const FOOT: Ring[] = [
  [-0.062, 0.027, 0.03, 0.032],
  [-0.02, 0.031, 0.037, 0.038],
  [0.04, 0.034, 0.033, 0.034],
  [0.1, 0.043, 0.024, 0.022],
  [0.145, 0.04, 0.016, 0.014],
  [0.172, 0.031, 0.012, 0.012],
];
const FINGERS = [
  [0.031, 0.081, 0.0094],
  [0.0105, 0.092, 0.0098],
  [-0.0105, 0.085, 0.0094],
  [-0.0305, 0.066, 0.0085],
] as const;

/** Distance along, and signed across, a leg bone. */
function legTube(rings: Ring[], a: readonly number[], b: readonly number[], x: number, y: number, z: number): number {
  const dy = a[1]! - b[1]!;
  const t = (a[1]! - y) / dy;
  const tc = clamp(t, -0.2, 1.2);
  return tube(rings, a[1]! - y, x - (a[0]! + (b[0]! - a[0]!) * tc), z - (a[2]! + (b[2]! - a[2]!) * tc));
}

export function headSdf(px: number, y: number, z: number, ears = true): number {
  const x = Math.abs(px);
  let d = ellipsoid(x, y - 1.756, z + 0.014, 0.0755, 0.094, 0.097);
  d = smin(d, ellipsoid(x, y - 1.702, z - 0.024, 0.055, 0.074, 0.068), 0.035);
  d = smin(d, ellipsoid(x - 0.036, y - 1.674, z - 0.014, 0.02, 0.026, 0.034), 0.035); // jaw corner
  d = smin(d, ellipsoid(x, y - 1.641, z - 0.066, 0.024, 0.017, 0.02), 0.032); // chin
  d = smin(d, ellipsoid(x - 0.042, y - 1.712, z - 0.058, 0.02, 0.016, 0.02), 0.03); // cheekbone
  d = smin(d, ellipsoid(x - 0.026, y - 1.759, z - 0.079, 0.03, 0.009, 0.013), 0.02); // brow
  d = smax(d, -ellipsoid(x - 0.031, y - 1.737, z - 0.105, 0.019, 0.013, 0.02), 0.016); // socket
  d = smin(d, ellipsoid(x - 0.0315, y - 1.737, z - 0.069, 0.0185, 0.0155, 0.0175), 0.004); // eyeball and lids
  d = smin(d, cone(x, y, z, 0, 1.746, 0.085, 0.0075, 0, 1.705, 0.108, 0.0105), 0.014); // nose
  d = smin(d, ellipsoid(x - 0.0105, y - 1.7025, z - 0.0985, 0.008, 0.0075, 0.01), 0.008);
  d = smin(d, ellipsoid(x, y - 1.6765, z - 0.086, 0.021, 0.0065, 0.0105), 0.009); // lips
  d = smin(d, ellipsoid(x, y - 1.6655, z - 0.0845, 0.018, 0.007, 0.0105), 0.009);
  if (ears) {
    const ez = z + 0.012 + (y - 1.728) * 0.25;
    const ex = x - 0.079 + ez * 0.35;
    let e = ellipsoid(ex, y - 1.727, ez, 0.009, 0.032, 0.02);
    e = smax(e, -ellipsoid(ex - 0.012, y - 1.73, ez - 0.002, 0.009, 0.02, 0.011), 0.006);
    d = smin(d, e, 0.01);
  }
  return d;
}

export function bodySdf(px: number, y: number, z: number): number {
  const x = Math.abs(px);
  let d = 1;
  if (y > 1.45 && x < 0.2) {
    d = headSdf(px, y, z);
    d = smin(d, tube(NECK, y, x, z), 0.03);
  }
  if (y > 0.75 && x < 0.4) {
    let t = tube(TORSO, y, x, z);
    t = smin(t, ellipsoid(x - 0.072, y - 1.395, z - 0.07, 0.078, 0.052, 0.036), 0.035); // chest
    t = smin(t, ellipsoid(x - 0.13, y - 1.345, z + 0.042, 0.052, 0.115, 0.05), 0.05); // lats
    t = smin(t, cone(x, y, z, 0.035, 1.565, -0.024, 0.036, 0.165, 1.502, -0.018, 0.034), 0.05); // traps
    t = smin(t, ellipsoid(x - 0.072, y - 0.918, z + 0.058, 0.072, 0.078, 0.058), 0.045); // glutes
    // Spine and the line down the middle of the front.
    t += 0.006 * Math.exp(-((x / 0.016) ** 2)) * smooth(1.0, 1.1, y) * smooth(1.5, 1.4, y) * smooth(0.02, 0.06, Math.abs(z));
    // A hint of abdominals and collar bones.
    if (z > 0) {
      const ab = smooth(1.08, 1.12, y) * smooth(1.33, 1.28, y) * smooth(0.075, 0.055, x);
      t += 0.0018 * ab * Math.cos(((y - 1.12) / 0.065) * Math.PI * 2);
    }
    d = smin(d, t, 0.04);
  }
  if (x > 0.08 && y > 1.3) {
    let a = tube(UPPER_ARM, x, y - J.armY, z);
    a = smin(a, tube(FOREARM, x, y - J.armY, z), 0.02);
    a = smin(a, ellipsoid(x - 0.205, y - 1.476, z + 0.004, 0.066, 0.06, 0.063), 0.03); // deltoid
    if (x > 0.68) {
      let h = tube(PALM, x, y - J.armY, z);
      for (const [fz, len, r] of FINGERS) {
        h = smin(h, cone(x, y, z, 0.815, J.armY, fz, r, 0.815 + len, J.armY - 0.007, fz * 0.94, r * 0.8), 0.006);
      }
      h = smin(h, Math.min(
        cone(x, y, z, 0.755, 1.471, 0.02, 0.013, 0.796, 1.467, 0.047, 0.0115),
        cone(x, y, z, 0.796, 1.467, 0.047, 0.0112, 0.832, 1.467, 0.056, 0.0085)), 0.012);
      a = smin(a, h, 0.015);
    }
    d = smin(d, a, 0.045);
  }
  if (y < 1.05) {
    let l = legTube(THIGH, J.hip, J.knee, x, y, z);
    l = smin(l, legTube(SHIN, J.knee, J.ankle, x, y, z), 0.02);
    l = smin(l, ellipsoid(x - 0.116, y - 0.505, z - 0.043, 0.026, 0.032, 0.02), 0.02); // kneecap
    if (y < 0.25) {
      const fx = x - 0.134 - (z + 0.02) * 0.06;
      let f = tube(FOOT, z, fx, y);
      // Toes: shallow grooves in the front of the foot.
      f += 0.0022 * smooth(0.135, 0.16, z) * (0.5 + 0.5 * Math.cos((fx + 0.004) * 2 * Math.PI / 0.0155));
      f = smax(f, -y, 0.012);
      l = smin(l, f, 0.03);
    }
    d = smin(d, l, y > 0.8 ? 0.03 : 0.012);
  }
  return d;
}

const noise = (x: number, y: number, z: number) =>
  Math.sin(x * 71 + Math.sin(y * 53) * 1.3) * Math.sin(y * 67 + z * 31) * Math.sin(z * 59 + x * 23);

/** Where the hair ends on the head: positive inside the hair. */
function hairline(x: number, y: number, z: number, nape: number): number {
  // Forehead, dropping to a sideburn in front of the ear, over the ear, and down to the nape.
  const front = 1.797 - 0.012 * smooth(0, 0.05, x) + 0.004 * Math.cos(x * 60);
  const side = 1.752 - 0.045 * Math.exp(-(((z - 0.026) / 0.011) ** 2));
  const line = side + (front - side) * smooth(0.032, 0.066, z);
  const back = nape;
  return y - (back + (line - back) * smooth(-0.052, -0.026, z));
}

/** Hair or cap for a style, in the body's rest space. null = nothing to draw. */
export function hairSdf(style: HairStyle): ((x: number, y: number, z: number) => number) | null {
  switch (style) {
    case 'bald':
      return null;
    case 'cap':
      return (px, y, z) => {
        const x = Math.abs(px);
        let d = smin(headSdf(px, y, z, false), ellipsoid(x, y - 1.757, z + 0.016, 0.0775, 0.097, 0.1), 0.02);
        d = smin(d, ellipsoid(x - 0.076, y - 1.73, z + 0.012, 0.012, 0.034, 0.024), 0.035) - 0.0045;
        const line = 1.69 + 0.107 * smooth(-0.01, 0.085, z) + 0.012 * smooth(-0.04, -0.1, z);
        return smax(d, line - y, 0.006);
      };
    case 'short':
      return (px, y, z) => {
        const x = Math.abs(px);
        const top = smooth(1.74, 1.84, y);
        const d = headSdf(px, y, z, false) - 0.007 - 0.017 * top - 0.0018 * noise(px, y, z) * (0.4 + top);
        return smax(d, -hairline(x, y, z, 1.665), 0.012);
      };
    case 'long':
      return (px, y, z) => {
        const x = Math.abs(px);
        const part = 0.006 * Math.exp(-((x / 0.008) ** 2)) * smooth(1.8, 1.83, y);
        let d = headSdf(px, y, z, false) - 0.013 - 0.006 * smooth(1.74, 1.84, y) + part;
        d = smax(d, -hairline(x, y, z, 1.62), 0.012);
        const wave = 0.004 * Math.sin(y * 48);
        const curtain = tube([
          [1.4, 0.035, 0.012, -0.142],
          [1.45, 0.068, 0.019, -0.137],
          [1.55, 0.086, 0.027, -0.118],
          [1.65, 0.088, 0.036, -0.082],
          [1.74, 0.08, 0.045, -0.058],
        ], y, x + wave * 0.6, z) + 0.0025 * Math.cos(px * 190 + Math.sin(y * 20));
        return smin(d, curtain, 0.025);
      };
    case 'bun':
      return (px, y, z) => {
        const x = Math.abs(px);
        let d = headSdf(px, y, z, false) - 0.007 - 0.003 * smooth(1.74, 1.84, y);
        d = smax(d, -hairline(x, y, z, 1.67), 0.01);
        const by = y - 1.852, bz = z + 0.078;
        const swirl = 0.002 * Math.sin(Math.atan2(by * 0.8 - bz * 0.6, px) * 5 + Math.hypot(px, by, bz) * 90);
        d = smin(d, ellipsoid(px, by, bz, 0.041, 0.034, 0.038) + swirl, 0.008);
        return d;
      };
    case 'mohawk':
      return (px, y, z) => {
        const a = Math.atan2(y - 1.74, z + 0.012);
        const spike = 0.5 + 0.5 * Math.cos(a * 11);
        const env = smooth(0.35, 1.0, a) * smooth(3.6, 2.6, a < -1 ? a + Math.PI * 2 : a);
        const h = 0.004 + (0.034 + 0.02 * spike) * env;
        const d0 = headSdf(px, y, z, false);
        const w = 0.021 - 0.016 * smooth(0.0, 0.055, d0);
        return smax(d0 - h, Math.abs(px) - w - 0.003 * noise(px, y, z), 0.012) + (z > 0.02 ? Math.max(0, 1.8 - y) * 2 : Math.max(0, 1.7 - y) * 2);
      };
  }
}
