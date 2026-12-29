/** Turns a distance field into a smooth mesh, box by box, with its own cell size on each axis. */
export type Sdf = (x: number, y: number, z: number) => number;

export interface Box {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  cell: readonly [number, number, number];
  /** Also add the mirror image in x. */
  mirror?: boolean;
}

export interface NetMesh {
  position: number[];
  normal: number[];
  index: number[];
}

const E = 0.0012;
export function gradient(f: Sdf, x: number, y: number, z: number, out: number[]): number {
  // Four samples on a tetrahedron give the full gradient.
  const a = f(x + E, y - E, z - E), b = f(x - E, y - E, z + E), c = f(x - E, y + E, z - E), d = f(x + E, y + E, z + E);
  const gx = a - b - c + d, gy = c - a - b + d, gz = b - a - c + d;
  const l = Math.hypot(gx, gy, gz) || 1;
  out[0] = gx / l; out[1] = gy / l; out[2] = gz / l;
  return l / (4 * E);
}

export function surfaceNets(f: Sdf, boxes: Box[]): NetMesh {
  const mesh: NetMesh = { position: [], normal: [], index: [] };
  for (const box of boxes) addBox(f, box, mesh);
  return mesh;
}

function addBox(f: Sdf, box: Box, mesh: NetMesh): void {
  const n = [0, 1, 2].map((a) => Math.ceil((box.max[a]! - box.min[a]!) / box.cell[a]! - 1e-6) + 1);
  const [nx, ny, nz] = n as [number, number, number];
  const [cx, cy, cz] = box.cell;
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const v = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    v[id(i, j, k)] = f(box.min[0] + i * cx, box.min[1] + j * cy, box.min[2] + k * cz);
  }

  const base = mesh.position.length / 3;
  const vert = new Int32Array(nx * ny * nz).fill(-1);
  const g = [0, 0, 0];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, count = 0;
    const edge = (i0: number, j0: number, k0: number, i1: number, j1: number, k1: number) => {
      const a = v[id(i + i0, j + j0, k + k0)]!, b = v[id(i + i1, j + j1, k + k1)]!;
      if (a < 0 === b < 0) return;
      const t = a / (a - b);
      sx += i0 + (i1 - i0) * t; sy += j0 + (j1 - j0) * t; sz += k0 + (k1 - k0) * t;
      count++;
    };
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
      edge(0, a, b, 1, a, b); edge(a, 0, b, a, 1, b); edge(a, b, 0, a, b, 1);
    }
    if (!count) continue;
    let x = box.min[0] + (i + sx / count) * cx;
    let y = box.min[1] + (j + sy / count) * cy;
    let z = box.min[2] + (k + sz / count) * cz;
    // Pull the vertex onto the true surface, but never out of its cell by much.
    for (let it = 0; it < 4; it++) {
      const d = f(x, y, z);
      if (Math.abs(d) < 0.00015) break;
      const slope = gradient(f, x, y, z, g);
      const s = Math.max(-0.5, Math.min(0.5, d / Math.max(slope, 0.35) / Math.min(cx, cy, cz))) * Math.min(cx, cy, cz);
      x -= g[0]! * s; y -= g[1]! * s; z -= g[2]! * s;
    }
    gradient(f, x, y, z, g);
    vert[id(i, j, k)] = mesh.position.length / 3;
    mesh.position.push(x, y, z);
    mesh.normal.push(g[0]!, g[1]!, g[2]!);
  }

  const firstIndex = mesh.index.length;
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    // Split along the shorter diagonal.
    const p = mesh.position;
    const len = (m: number, o: number) => Math.hypot(p[m * 3]! - p[o * 3]!, p[m * 3 + 1]! - p[o * 3 + 1]!, p[m * 3 + 2]! - p[o * 3 + 2]!);
    const tris = len(a, c) <= len(b, d) ? [a, b, c, a, c, d] : [b, c, d, b, d, a];
    for (let t = 0; t < 6; t += 3) {
      if (flip) mesh.index.push(tris[t]!, tris[t + 2]!, tris[t + 1]!);
      else mesh.index.push(tris[t]!, tris[t + 1]!, tris[t + 2]!);
    }
  };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = v[id(i, j, k)]! < 0;
    if (j > 0 && k > 0 && a !== v[id(i + 1, j, k)]! < 0) {
      quad(vert[id(i, j - 1, k - 1)]!, vert[id(i, j, k - 1)]!, vert[id(i, j, k)]!, vert[id(i, j - 1, k)]!, !a);
    }
    if (i > 0 && k > 0 && a !== v[id(i, j + 1, k)]! < 0) {
      quad(vert[id(i - 1, j, k - 1)]!, vert[id(i - 1, j, k)]!, vert[id(i, j, k)]!, vert[id(i, j, k - 1)]!, !a);
    }
    if (i > 0 && j > 0 && a !== v[id(i, j, k + 1)]! < 0) {
      quad(vert[id(i - 1, j - 1, k)]!, vert[id(i, j - 1, k)]!, vert[id(i, j, k)]!, vert[id(i - 1, j, k)]!, !a);
    }
  }

  if (box.mirror) {
    const count = mesh.position.length / 3 - base;
    for (let i = base; i < base + count; i++) {
      mesh.position.push(-mesh.position[i * 3]!, mesh.position[i * 3 + 1]!, mesh.position[i * 3 + 2]!);
      mesh.normal.push(-mesh.normal[i * 3]!, mesh.normal[i * 3 + 1]!, mesh.normal[i * 3 + 2]!);
    }
    const lastIndex = mesh.index.length;
    for (let i = firstIndex; i < lastIndex; i += 3) {
      mesh.index.push(mesh.index[i]! + count, mesh.index[i + 2]! + count, mesh.index[i + 1]! + count);
    }
  }
}
