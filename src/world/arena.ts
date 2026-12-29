import * as THREE from 'three';
import { POOL_LENGTH, type RaceState } from '../types';
import { GeoBuilder, canvasTexture, rng } from './build';
import { DECK_Y, HALL, PALETTE, roofY } from './palette';

const X = HALL.halfWidth;
const Z0 = HALL.minZ;
const Z1 = HALL.maxZ;
const ROWS = 9;
const STAND_X = 14.6;
const ROW_DEPTH = 0.95;
const ROW_RISE = 0.52;
const rowX = (r: number) => STAND_X + 0.7 + r * ROW_DEPTH;
const rowY = (r: number) => 1.15 + r * ROW_RISE;
const STAND_Z0 = -8;
const STAND_Z1 = 33;

/** The hall: timber vault, glass ends, stands, crowd, banners and scoreboards. */
export class Arena {
  readonly group = new THREE.Group();
  private crowd: { uTime: THREE.IUniform; uExcite: THREE.IUniform };
  private board: Scoreboard;
  private excite = 0.2;

  constructor() {
    this.crowd = { uTime: { value: 0 }, uExcite: { value: 0.2 } };
    this.board = new Scoreboard();
    this.group.add(sky(), shell(), roofSkin(), glow(), seats(), crowd(this.crowd), murals(), ...this.board.meshes);
  }

  update(state: RaceState | null, time: number, dt: number): void {
    let want = 0.18;
    if (state) {
      if (state.stage === 'done') want = 1;
      else if (state.stage === 'racing') {
        const lead = Math.max(...state.swimmers.map((s) => s.distance));
        want = 0.35 + 0.65 * THREE.MathUtils.smoothstep(lead / state.distance, 0.45, 0.95);
      } else want = 0.08;
    }
    this.excite += (want - this.excite) * (1 - Math.exp(-dt * 1.5));
    this.crowd.uTime.value = time;
    this.crowd.uExcite.value = this.excite;
    this.board.update(state, time);
  }
}

/** What the glass looks out on: a clear late-afternoon sky over low hills. */
function sky(): THREE.Mesh {
  const tex = canvasTexture(2048, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#2f7fd0');
    g.addColorStop(0.62, '#8fcdf0');
    g.addColorStop(0.9, '#fff0d2');
    g.addColorStop(1, '#ffe2b0');
    c.fillStyle = g;
    c.fillRect(0, 0, 2048, 512);
    const r = rng(3);
    for (let i = 0; i < 46; i++) {
      const cx = r() * 2048, cy = 190 + r() * 210, s = 30 + r() * 60;
      for (let k = 0; k < 9; k++) {
        c.fillStyle = `rgba(255,255,255,${0.1 + r() * 0.12})`;
        c.beginPath();
        c.ellipse(cx + (r() - 0.5) * s * 4, cy + (r() - 0.5) * s * 0.5, s * (0.5 + r()), s * 0.25, 0, 0, 7);
        c.fill();
      }
    }
    for (const [base, amp, col] of [[455, 26, '#8fb9b4'], [478, 18, '#5f9a83'], [496, 10, '#3f7a5c']] as const) {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(0, 512);
      for (let x = 0; x <= 2048; x += 8) {
        const a = (x / 2048) * Math.PI * 2;
        c.lineTo(x, base - amp * (Math.sin(a * 3 + base) * 0.6 + Math.sin(a * 11 + amp) * 0.3 + Math.sin(a * 37) * 0.12));
      }
      c.lineTo(2048, 512);
      c.fill();
    }
  });
  const geo = new THREE.CylinderGeometry(90, 90, 74, 48, 1, true).translate(0, 32, 12);
  return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, color: new THREE.Color(1.02, 1.06, 1.12) }));
}

/** Structure: stands, side walls, beams, mullions, deck furniture. One draw call. */
function shell(): THREE.Mesh {
  const b = new GeoBuilder();
  const midZ = (STAND_Z0 + STAND_Z1) / 2, lenZ = STAND_Z1 - STAND_Z0;

  for (const s of [-1, 1]) {
    // Parapet with a coral cap, then the stepped tiers.
    b.box(s * STAND_X, (DECK_Y + 1.55) / 2, midZ, 0.18, 1.55 - DECK_Y, lenZ, PALETTE.navy);
    b.box(s * STAND_X, 1.58, midZ, 0.3, 0.08, lenZ, PALETTE.coral);
    for (let r = 0; r < ROWS; r++) {
      b.box(s * rowX(r), rowY(r) / 2, midZ, ROW_DEPTH, rowY(r), lenZ, r % 2 ? '#cfc8ba' : '#ddd7ca');
    }
    for (const z of [-0.5, 8.2, 16.8, 25.5]) for (let r = 0; r < ROWS; r++) {
      b.box(s * rowX(r), rowY(r) + 0.02, z, ROW_DEPTH, 0.05, 1.1, '#f1e4c4');
      b.box(s * (rowX(r) - 0.36), rowY(r) + 0.045, z, 0.06, 0.02, 1.1, PALETTE.sun);
    }
    for (const z of [STAND_Z0 + 0.1, STAND_Z1 - 0.1]) {
      for (let r = 0; r < ROWS; r++) b.box(s * rowX(r), rowY(r) / 2 + 0.5, z, ROW_DEPTH, rowY(r) + 1, 0.2, PALETTE.navy);
    }
    // Side wall: solid timber below, glazing above.
    b.box(s * (X - 0.1), 3.6, (Z0 + Z1) / 2, 0.2, 7.2, Z1 - Z0, PALETTE.timber);
    b.box(s * (X - 0.25), 7.25, (Z0 + Z1) / 2, 0.5, 0.25, Z1 - Z0, PALETTE.white);
    for (let z = Z0; z <= Z1; z += 1.7) b.box(s * (X - 0.15), 8.4, z, 0.16, 2.4, 0.08, PALETTE.white);
  }

  // Glulam arches, each a run of short straight boxes.
  for (let z = Z0 + 0.4; z <= Z1; z += 4.2) {
    const seg = 26;
    for (let i = 0; i < seg; i++) {
      const x0 = -X + (2 * X * i) / seg, x1 = -X + (2 * X * (i + 1)) / seg;
      const y0 = roofY(x0) - 0.5, y1 = roofY(x1) - 0.5;
      b.box((x0 + x1) / 2, (y0 + y1) / 2, z, Math.hypot(x1 - x0, y1 - y0) + 0.05, 0.85, 0.32,
        i % 2 ? PALETTE.timber : '#c4854b', 1, Math.atan2(y1 - y0, x1 - x0));
    }
  }
  for (const x of [-19, -11, -4.2, 4.2, 11, 19]) b.box(x, roofY(x) - 0.25, (Z0 + Z1) / 2, 0.16, 0.3, Z1 - Z0, PALETTE.timberDark);

  // Glass ends: mullions under the vault.
  for (const z of [Z0, Z1]) {
    for (let x = -X; x <= X + 0.01; x += 3) {
      const h = roofY(x) - 0.6;
      b.box(x, h / 2, z, x % 9 === 0 ? 0.34 : 0.14, h, 0.3, PALETTE.white);
    }
    for (const y of [4.2, 7.4, 10.6]) {
      const half = y < HALL.eaves ? X : X * Math.sqrt(1 - (y - HALL.eaves) / (HALL.apex - HALL.eaves));
      b.box(0, y, z, half * 2, 0.14, 0.24, PALETTE.white);
    }
    b.box(0, 0.8, z, X * 2, 1.6, 0.4, PALETTE.navy);
  }

  // Deck: lifeguard chairs, benches, planters.
  for (const s of [-1, 1]) {
    const x = s * 11.9, z = POOL_LENGTH / 2;
    for (const dx of [-0.4, 0.4]) for (const dz of [-0.4, 0.4]) b.box(x + dx, 1.0, z + dz, 0.07, 1.8, 0.07, PALETTE.white);
    b.box(x, 1.75, z, 0.95, 0.08, 0.95, PALETTE.coral);
    b.box(x + s * 0.42, 2.2, z, 0.08, 0.85, 0.95, PALETTE.coral);
    for (const bz of [3, 7.5, 17.5, 22]) {
      b.box(s * 13.6, 0.55, bz, 0.5, 0.08, 2.6, PALETTE.timber);
      for (const d of [-1, 1]) b.box(s * 13.6, 0.32, bz + d, 0.4, 0.4, 0.08, PALETTE.white);
    }
  }
  const r = rng(11);
  for (const z of [Z0 + 1.1, Z1 - 1.1]) for (const x of [-13, -9, 9, 13]) {
    b.box(x, 0.5, z, 1.7, 0.8, 0.7, PALETTE.white);
    for (let k = 0; k < 34; k++) {
      const leaf = new THREE.ConeGeometry(0.1, 0.9 + r() * 0.9, 4);
      leaf.rotateZ((r() - 0.5) * 1.5).rotateX((r() - 0.5) * 1.1);
      leaf.translate(x + (r() - 0.5) * 1.4, 1.25 + r() * 0.35, z + (r() - 0.5) * 0.5);
      b.add(leaf, r() > 0.5 ? '#2f8f5b' : '#4fb06a');
    }
  }
  return new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
}

/** Curved strip of roof between two x positions. */
function vault(x0: number, x1: number, lift: number, seg: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, seg, 1);
  const p = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) {
    const x = x0 + (x1 - x0) * (p.getX(i) + 0.5);
    const z = p.getY(i) > 0 ? Z1 : Z0;
    p.setXYZ(i, x, roofY(x) + lift, z);
    uv.setXY(i, x / 3, z / 6);
  }
  g.computeVertexNormals();
  return g;
}

function roofSkin(): THREE.Mesh {
  const tex = canvasTexture(256, 256, (c) => {
    const r = rng(5);
    for (let i = 0; i < 16; i++) {
      const k = 0.86 + r() * 0.14;
      c.fillStyle = `rgb(${232 * k},${190 * k},${140 * k})`;
      c.fillRect(i * 16, 0, 15, 256);
      c.fillStyle = '#8f6238';
      c.fillRect(i * 16 + 15, 0, 1, 256);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return new THREE.Mesh(vault(-X, X, 0, 40),
    new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide, emissive: '#5a3a1f', emissiveIntensity: 0.55 }));
}

/** Skylights and light rigs: unlit and brighter than white, so the water picks them up. */
function glow(): THREE.Mesh {
  const b = new GeoBuilder();
  for (const [x0, x1] of [[-3.4, 3.4], [-15.5, -11.8], [11.8, 15.5]]) b.add(vault(x0, x1, -0.06, 8), '#dff2ff', 2.6);
  for (const x of [-7.6, 7.6]) for (let z = 0; z <= 26; z += 4.2) b.box(x, 8.6, z, 0.34, 0.1, 2.7, '#fff3dc', 5);
  return new THREE.Mesh(b.build(), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

function forEachSeat(fn: (x: number, y: number, z: number, side: number, row: number) => void): void {
  for (const s of [-1, 1]) for (let r = 0; r < ROWS; r++) for (let z = STAND_Z0 + 0.6; z < STAND_Z1 - 0.4; z += 0.6) {
    if ([-0.5, 8.2, 16.8, 25.5].some((a) => Math.abs(z - a) < 0.8)) continue;
    fn(s * rowX(r), rowY(r), z, s, r);
  }
}

function seats(): THREE.InstancedMesh {
  const list: [number, number, number, number, number][] = [];
  forEachSeat((...a) => list.push(a));
  const b = new GeoBuilder();
  b.box(0, 0.4, 0, 0.4, 0.06, 0.48, '#ffffff').box(0.22, 0.62, 0, 0.05, 0.44, 0.48, '#ffffff');
  const mesh = new THREE.InstancedMesh(b.build(), new THREE.MeshLambertMaterial(), list.length);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  list.forEach(([x, y, z, s, r], i) => {
    m.makeRotationY(s > 0 ? 0 : Math.PI).setPosition(x, y, z);
    mesh.setMatrixAt(i, m);
    // A long diagonal wave runs through the seat colours.
    const wave = Math.sin(z * 0.3 + r * 0.5) + r * 0.12;
    mesh.setColorAt(i, c.set(wave > 0.9 ? PALETTE.sun : wave > 0.1 ? PALETTE.coral : '#1f77b8'));
  });
  mesh.frustumCulled = false;
  return mesh;
}

const SHIRTS = ['#ffffff', '#ff5a48', '#ffc23d', '#25c2d6', '#10244f', '#f2e3c6', '#3f7fd6', '#ff8f7f', '#57b98a', '#8b5fc0'];
const SKINS = ['#f1c7a5', '#e0a77e', '#b97a50', '#8a5535', '#5c3823'];

function crowd(uniforms: { uTime: THREE.IUniform; uExcite: THREE.IUniform }): THREE.InstancedMesh {
  const r = rng(42);
  const people: { x: number; y: number; z: number; s: number }[] = [];
  forEachSeat((x, y, z, s) => { if (r() < 0.86) people.push({ x, y, z, s }); });

  // One person facing -x. aPart: 0 clothes, 1 skin, 2 arm (swings up), 3 hair.
  const parts: number[] = [];
  const b = new GeoBuilder();
  const piece = (g: THREE.BufferGeometry, part: number) => {
    const n = g.index ? g.index.count : g.getAttribute('position').count;
    for (let i = 0; i < n; i++) parts.push(part);
    b.add(g, '#ffffff');
  };
  piece(new THREE.CylinderGeometry(0.15, 0.19, 0.56, 6, 1).scale(0.8, 1, 1.15).translate(0, 0.7, 0), 0);
  piece(new THREE.BoxGeometry(0.42, 0.15, 0.34).translate(-0.2, 0.5, 0), 0);
  piece(new THREE.IcosahedronGeometry(0.125, 1).scale(0.95, 1.1, 0.9).translate(-0.02, 1.12, 0), 1);
  piece(new THREE.SphereGeometry(0.135, 7, 4, 0, 6.3, 0, 1.6).rotateZ(-0.45).translate(0.015, 1.14, 0), 3);
  for (const z of [-0.24, 0.24]) piece(new THREE.BoxGeometry(0.085, 0.5, 0.085).translate(0, 0.68, z), 2);
  const geo = b.build();
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 1));

  const n = people.length;
  const skin = new Float32Array(n * 3), seed = new Float32Array(n * 2);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aPart; attribute vec3 iSkin; attribute vec2 iSeed;
        uniform float uTime; uniform float uExcite;`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        if (aPart > 2.5) vColor.rgb = mix(vec3(0.03, 0.02, 0.015), vec3(0.5, 0.3, 0.12), iSeed.y * iSeed.y);
        else if (aPart > 0.5 && aPart < 1.5) vColor.rgb = iSkin;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float mood = smoothstep(iSeed.x * 0.75, iSeed.x * 0.75 + 0.35, uExcite);
        float beat = uTime * (5.0 + iSeed.y * 3.0) + iSeed.x * 40.0;
        float hop = abs(sin(beat)) * mood;
        if (aPart > 1.5 && aPart < 2.5) {
          float up = mood * (2.3 + 0.5 * sin(beat * 1.3)) * step(0.25, iSeed.y);
          float a = 0.35 + up;
          vec2 q = vec2(transformed.x, transformed.y - 0.9);
          transformed.x = q.x * cos(a) + q.y * sin(a);
          transformed.y = 0.9 - q.x * sin(a) + q.y * cos(a);
        }
        transformed.y += mood * 0.22 * smoothstep(0.35, 0.7, transformed.y) + hop * 0.09;
        transformed.z += sin(uTime * (0.7 + iSeed.y) + iSeed.x * 50.0) * 0.035 * transformed.y;`);
  };
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  people.forEach((p, i) => {
    m.makeRotationY((p.s > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.5);
    const k = 0.9 + r() * 0.2;
    m.scale(new THREE.Vector3(k, k, k)).setPosition(p.x, p.y, p.z);
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, c.set(SHIRTS[Math.floor(r() * SHIRTS.length)]));
    c.set(SKINS[Math.floor(r() * SKINS.length)]).toArray(skin, i * 3);
    seed.set([r(), r()], i * 2);
  });
  geo.setAttribute('iSkin', new THREE.InstancedBufferAttribute(skin, 3));
  geo.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seed, 2));
  mesh.frustumCulled = false;
  return mesh;
}

/** Parapet ribbon, hanging banners and end-wall lettering: one atlas, one draw call. */
function murals(): THREE.Mesh {
  const tex = canvasTexture(2048, 1024, (c) => {
    const waves = (x: number, y: number, w: number, h: number, bg: string, cols: string[]) => {
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      c.fillStyle = bg;
      c.fillRect(x, y, w, h);
      cols.forEach((col, i) => {
        c.fillStyle = col;
        c.beginPath();
        c.moveTo(x, y + h);
        for (let k = 0; k <= 80; k++) {
          const t = k / 80;
          c.lineTo(x + w * t, y + h * (0.42 + i * 0.17) + Math.sin(t * 6.283 * (w > h ? 4 : 1) + i * 1.3) * h * (w > h ? 0.13 : 0.05));
        }
        c.lineTo(x + w, y + h);
        c.fill();
      });
      c.restore();
    };
    const text = (s: string, x: number, y: number, size: number, col: string) => {
      c.fillStyle = col;
      c.font = `italic 900 ${size}px "Arial Black", Arial, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(s, x, y);
    };
    // 0-160: ribbon.
    waves(0, 0, 2048, 160, PALETTE.navy, ['#1a3f86', '#1f77b8', PALETTE.aqua]);
    text('LANE EIGHT OPEN', 512, 70, 92, '#ffffff');
    text('SPRINT FREESTYLE', 1536, 70, 92, PALETTE.sun);
    // 192-1024: four tall banners.
    const looks: [string, string[], string, string][] = [
      [PALETTE.coral, ['#ff7d6b', '#ffa28f', '#ffd0bd'], 'SWIM', '#ffffff'],
      [PALETTE.navy, ['#1a3f86', '#1f77b8', PALETTE.aqua], 'RACE', '#ffffff'],
      [PALETTE.sun, ['#ffd471', '#ffe39d', '#fff3d3'], 'BREATHE', PALETTE.navy],
      [PALETTE.aqua, ['#5ad6e4', '#96e7ee', '#d7f7f9'], 'FINISH', PALETTE.navy],
    ];
    looks.forEach(([bg, cols, word, ink], i) => {
      const x = i * 300;
      waves(x, 192, 290, 832, bg, cols);
      c.save();
      c.translate(x + 145, 440);
      c.rotate(-Math.PI / 2);
      text(word, 0, 0, word.length > 5 ? 86 : 120, ink);
      c.restore();
    });
    // 1220-2048: end wall lettering.
    c.fillStyle = PALETTE.navy;
    c.fillRect(1210, 192, 838, 160);
    text('LANE EIGHT', 1629, 276, 118, '#ffffff');
  });
  const b = new GeoBuilder();
  const sheet = (u: number, v: number, w: number, h: number, sx: number, sy: number, place: (p: THREE.PlaneGeometry) => void) => {
    const p = new THREE.PlaneGeometry(sx, sy);
    const uv = p.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (u + uv.getX(i) * w) / 2048, 1 - (v + (1 - uv.getY(i)) * h) / 1024);
    place(p);
    b.add(p, '#ffffff');
  };
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      sheet(0, 0, 2048, 160, 13.6, 1.06, (p) => p.rotateY(-s * Math.PI / 2).translate(s * (STAND_X - 0.1), 0.95, STAND_Z0 + 6.85 + k * 13.65));
    }
    for (let k = 0; k < 8; k++) {
      sheet(((k + (s > 0 ? 2 : 0)) % 4) * 300, 192, 290, 832, 1.45, 4.2, (p) => p.rotateY(-s * Math.PI / 2).translate(s * (X - 0.6), 4.9, -7 + k * 5.6));
    }
  }
  sheet(1212, 194, 834, 156, 11, 1.4, (p) => p.rotateY(Math.PI).translate(0, 0.85, Z1 - 0.25));
  sheet(1212, 194, 834, 156, 11, 1.4, (p) => p.translate(0, 0.85, Z0 + 0.25));
  return new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ map: tex, vertexColors: true, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.18 }));
}

/** Two boards sharing one canvas, redrawn a couple of times a second. */
class Scoreboard {
  readonly meshes: THREE.Object3D[];
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private last = -1;
  private key = '';

  constructor() {
    this.canvas.width = 1024;
    this.canvas.height = 512;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const frame = new GeoBuilder();
    const face = new GeoBuilder();
    for (const [z, dir] of [[Z1 - 2.2, -1], [Z0 + 1.2, 1]]) {
      frame.box(0, 7, z, 10.6, 5.4, 0.4, PALETTE.navyDeep);
      frame.box(0, 9.78, z, 10.8, 0.16, 0.5, PALETTE.coral);
      for (const x of [-4, 4]) frame.box(x, 12.3, z, 0.1, 5.2, 0.1, PALETTE.white);
      const p = new THREE.PlaneGeometry(10.2, 5.1);
      if (dir < 0) p.rotateY(Math.PI);
      face.add(p.translate(0, 7, z + dir * 0.215), '#ffffff', 1.25);
    }
    this.meshes = [
      new THREE.Mesh(frame.build(), new THREE.MeshLambertMaterial({ vertexColors: true })),
      new THREE.Mesh(face.build(), new THREE.MeshBasicMaterial({ map: this.tex, vertexColors: true })),
    ];
    this.draw(null);
  }

  update(state: RaceState | null, time: number): void {
    if (time - this.last < 0.5 && time >= this.last) return;
    this.last = time;
    const key = state
      ? state.stage + Math.floor(state.time * 2) + state.swimmers.map((s) => s.place + (s.finishTime === null ? '' : 'f')).join()
      : 'idle';
    if (key === this.key) return;
    this.key = key;
    this.draw(state);
  }

  private draw(state: RaceState | null): void {
    const c = this.canvas.getContext('2d')!;
    c.fillStyle = '#07112b';
    c.fillRect(0, 0, 1024, 512);
    c.textBaseline = 'middle';
    c.fillStyle = PALETTE.coral;
    c.fillRect(0, 0, 1024, 76);
    c.fillStyle = '#ffffff';
    c.font = 'italic 900 46px "Arial Black", Arial, sans-serif';
    c.textAlign = 'left';
    c.fillText(state ? `${state.distance} M FREESTYLE` : 'LANE EIGHT OPEN', 28, 40);
    c.textAlign = 'right';
    if (!state) {
      c.textAlign = 'center';
      c.fillStyle = PALETTE.sun;
      c.font = 'italic 900 120px "Arial Black", Arial, sans-serif';
      c.fillText('NEXT RACE', 512, 250);
      c.fillStyle = '#8fd9e8';
      c.font = '700 54px Arial, sans-serif';
      c.fillText('25 m  ·  50 m  ·  100 m', 512, 380);
    } else {
      c.fillText(state.stage === 'ready' ? '0.0' : state.time.toFixed(1), 996, 40);
      const rows = [...state.swimmers].sort((a, b) => a.lane - b.lane);
      rows.forEach((s, i) => {
        const y = 104 + i * 53;
        c.fillStyle = s.isPlayer ? '#1d5fae' : i % 2 ? '#0d1c42' : '#0a1737';
        c.fillRect(0, y - 26, 1024, 53);
        c.font = '700 40px Arial, sans-serif';
        c.textAlign = 'left';
        c.fillStyle = PALETTE.aqua;
        c.fillText(String(s.lane + 1), 30, y + 2);
        c.fillStyle = '#ffffff';
        c.fillText(s.name, 96, y + 2, 560);
        c.textAlign = 'right';
        c.fillText(s.finishTime !== null ? s.finishTime.toFixed(2) : `${Math.floor(s.distance)} m`, 870, y + 2);
        c.fillStyle = s.place <= 3 ? PALETTE.sun : '#8fa3c8';
        c.fillText(state.stage === 'ready' ? '-' : String(s.place), 990, y + 2);
      });
    }
    this.tex.needsUpdate = true;
  }
}
