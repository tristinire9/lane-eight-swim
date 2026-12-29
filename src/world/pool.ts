import * as THREE from 'three';
import { BLOCK_HEIGHT, LANE_COUNT, LANE_WIDTH, POOL_DEPTH, POOL_LENGTH, laneX } from '../types';
import { GeoBuilder, canvasTexture } from './build';
import { DECK_Y, HALL, PALETTE, POOL_HALF_WIDTH } from './palette';
import { WATER_FIELD_GLSL, type Water } from './water';

const W = POOL_HALF_WIDTH;
const L = POOL_LENGTH;
const D = POOL_DEPTH;

/** Everything that doesn't move by itself: basin, deck, blocks, ropes, flags, ladders. */
export function buildPool(water: Water): THREE.Group {
  const g = new THREE.Group();
  g.add(floor(water), walls(), targets(), deck(), blocks(), numbers(), ropes(water), ...flags(), steel());
  return g;
}

function tileTexture(base: string, grout: string, vary: number): THREE.CanvasTexture {
  const tex = canvasTexture(512, 512, (c) => {
    c.fillStyle = grout;
    c.fillRect(0, 0, 512, 512);
    const n = 8, s = 512 / n;
    const col = new THREE.Color(base);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const k = 1 - vary * ((x * 7 + y * 13 + ((x * y) % 5)) % 6) / 6;
      c.fillStyle = `#${col.clone().multiplyScalar(k).getHexString()}`;
      c.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Floor tiles and lane lines, looked up through the moving surface so the lines swim. */
function floor(water: Water): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(W * 2, L).rotateX(-Math.PI / 2).translate(0, -D, L / 2);
  const mat = new THREE.MeshLambertMaterial({ map: tileTexture('#cdeaf0', '#94c4d0', 0.1) });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, water.uniforms);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${WATER_FIELD_GLSL}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 P = vWaterPos.xz;
        if (cameraPosition.y > 0.0) {
          vec3 ray = vWaterPos - cameraPosition;
          vec2 S = cameraPosition.xz + ray.xz * (cameraPosition.y / (cameraPosition.y - vWaterPos.y));
          float near = 1.0 / (1.0 + 0.03 * length(ray));
          P += (rippleSlope(S) * near + clamp(fieldSlope(S), -0.35, 0.35)) * ${(D * 0.32).toFixed(2)};
        }
        diffuseColor.rgb *= texture2D(map, P * 0.8).rgb;
        float lane = clamp(floor(P.x / ${LANE_WIDTH.toFixed(2)} + ${(LANE_COUNT / 2).toFixed(1)}), 0.0, ${(LANE_COUNT - 1).toFixed(1)});
        float dx = abs(P.x - (lane - ${((LANE_COUNT - 1) / 2).toFixed(1)}) * ${LANE_WIDTH.toFixed(2)});
        float dz = abs(P.y - ${(L / 2).toFixed(1)});
        vec2 aa = max(fwidth(P), vec2(0.004));
        float stem = smoothstep(aa.x, -aa.x, dx - 0.125) * smoothstep(aa.y, -aa.y, dz - ${(L / 2 - 2).toFixed(1)});
        float cap = smoothstep(aa.x, -aa.x, dx - 0.5) * smoothstep(aa.y, -aa.y, abs(dz - ${(L / 2 - 2).toFixed(1)}) - 0.125);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.035, 0.13), max(stem, cap) * 0.95);
      `);
  };
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  return m;
}

function walls(): THREE.Mesh {
  const b = new GeoBuilder();
  const top = DECK_Y;
  const h = D + top;
  const plane = (w: number, rotY: number, x: number, z: number) => {
    const p = new THREE.PlaneGeometry(w, h);
    const uv = p.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * 0.8, uv.getY(i) * h * 0.8);
    b.add(p.rotateY(rotY).translate(x, top - h / 2, z), '#ffffff');
  };
  plane(W * 2, 0, 0, 0);
  plane(W * 2, Math.PI, 0, L);
  plane(L, Math.PI / 2, -W, L / 2);
  plane(L, -Math.PI / 2, W, L / 2);
  return new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({
    map: tileTexture('#d3eef2', '#9fcbd4', 0.08), vertexColors: true,
  }));
}

/** Cross targets, plus a sunflower touch pad per lane that shows the turn coming. */
function targets(): THREE.Mesh {
  const b = new GeoBuilder();
  const quad = (x: number, y: number, w: number, h: number, end: 0 | 1, off: number, c: string) => {
    const p = new THREE.PlaneGeometry(w, h);
    if (end) p.rotateY(Math.PI);
    b.add(p.translate(x, y, end ? L - off : off), c);
  };
  for (const end of [0, 1] as const) for (let i = 0; i < LANE_COUNT; i++) {
    const x = laneX(i);
    quad(x, -0.32, LANE_WIDTH - 0.28, 0.84, end, 0.01, PALETTE.sun);
    quad(x, -0.32, LANE_WIDTH - 0.36, 0.76, end, 0.014, '#ffe08d');
    quad(x, -1.1, 0.25, 2.2, end, 0.02, '#0d1c45');
    quad(x, -0.5, 1.0, 0.25, end, 0.022, '#0d1c45');
  }
  return new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
}

function deck(): THREE.Group {
  const group = new THREE.Group();
  const tiles = tileTexture('#cfc3ae', '#9d907b', 0.12);
  const mat = new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.32, metalness: 0, envMapIntensity: 0.75 });
  const parts = new GeoBuilder();
  const slab = (x0: number, x1: number, z0: number, z1: number) => {
    const p = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
    p.translate((x0 + x1) / 2, DECK_Y, (z0 + z1) / 2);
    const pos = p.getAttribute('position'), uv = p.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) * 0.42, pos.getZ(i) * 0.42);
    parts.add(p, '#ffffff');
  };
  const X = HALL.halfWidth;
  slab(-X, X, HALL.minZ, 0);
  slab(-X, X, L, HALL.maxZ);
  slab(-X, -W, 0, L);
  slab(W, X, 0, L);
  const slabs = new THREE.Mesh(parts.build(), mat);
  slabs.receiveShadow = true;
  group.add(slabs);

  // Coping, overflow grating and a coral safety line round the edge.
  const t = new GeoBuilder();
  const y = DECK_Y + 0.004;
  const ring = (inner: number, width: number, color: string, lift: number) => {
    const a = W + inner, e = inner;
    t.box(0, y + lift - 0.02, -e - width / 2, (a + width) * 2, 0.04, width, color);
    t.box(0, y + lift - 0.02, L + e + width / 2, (a + width) * 2, 0.04, width, color);
    t.box(-a - width / 2, y + lift - 0.02, L / 2, width, 0.04, L + e * 2, color);
    t.box(a + width / 2, y + lift - 0.02, L / 2, width, 0.04, L + e * 2, color);
  };
  ring(0, 0.1, '#ffffff', 0.004);
  ring(0.1, 0.26, '#7f98a3', 0);
  ring(0.36, 0.08, '#ffffff', 0.004);
  ring(1.6, 0.12, PALETTE.coral, 0);
  group.add(new THREE.Mesh(t.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
  return group;
}

function blocks(): THREE.Mesh {
  const b = new GeoBuilder();
  for (let i = 0; i < LANE_COUNT; i++) {
    const x = laneX(i);
    const h = BLOCK_HEIGHT;
    // Pedestal leaning back from the water, platform, grip, back plate and side rails.
    const ped = new THREE.BoxGeometry(0.42, h - DECK_Y - 0.06, 0.34);
    const pos = ped.getAttribute('position');
    for (let k = 0; k < pos.count; k++) if (pos.getY(k) > 0) pos.setZ(k, pos.getZ(k) + 0.1);
    ped.computeVertexNormals();
    b.add(ped.translate(x, (h + DECK_Y - 0.06) / 2, -0.55), PALETTE.navy);
    b.box(x, h - 0.04, -0.39, 0.72, 0.08, 0.78, PALETTE.white);
    b.box(x, h - 0.045, -0.395, 0.75, 0.05, 0.8, PALETTE.coral);
    b.box(x, h + 0.001, -0.36, 0.6, 0.006, 0.6, '#233a66');
    b.box(x, h + 0.03, -0.735, 0.56, 0.07, 0.09, PALETTE.white);
    b.box(x, DECK_Y + 0.12, -1.0, 0.5, 0.24, 0.26, PALETTE.white);
    for (const s of [-1, 1]) {
      b.box(x + s * 0.4, h - 0.14, -0.4, 0.035, 0.035, 0.6, '#c9d3da');
      b.box(x + s * 0.4, h - 0.09, -0.12, 0.035, 0.13, 0.035, '#c9d3da');
      b.box(x + s * 0.4, h - 0.09, -0.68, 0.035, 0.13, 0.035, '#c9d3da');
    }
  }
  // Stands for the number plates at the turning end.
  for (let i = 0; i < LANE_COUNT; i++) {
    b.add(new THREE.BoxGeometry(0.52, 0.5, 0.06).translate(0, 0, -0.04).rotateX(-0.5).rotateY(Math.PI)
      .translate(laneX(i), DECK_Y + 0.23, L + 0.62), PALETTE.navy);
  }
  const m = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Lane numbers on the back and front of the blocks and at the far end. */
function numbers(): THREE.Mesh {
  const tex = canvasTexture(1024, 128, (c) => {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      c.fillStyle = PALETTE.coral;
      c.fillRect(i * 128, 0, 128, 128);
      c.fillStyle = '#ffffff';
      c.font = '900 104px "Arial Black", Arial, sans-serif';
      c.fillText(String(i + 1), i * 128 + 64, 70);
    }
  });
  const b = new GeoBuilder();
  const plate = (lane: number, size: number, place: (p: THREE.PlaneGeometry) => void) => {
    const p = new THREE.PlaneGeometry(size, size);
    const uv = p.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, (lane + uv.getX(i)) / 8);
    place(p);
    b.add(p, '#ffffff');
  };
  for (let i = 0; i < LANE_COUNT; i++) {
    const x = laneX(i);
    plate(i, 0.36, (p) => p.rotateY(Math.PI).translate(x, 0.47, -0.775));
    plate(i, 0.3, (p) => p.translate(x, 0.5, -0.26));
    // Low wedge at the turning end, readable on the way up the pool.
    plate(i, 0.46, (p) => p.rotateX(-0.5).rotateY(Math.PI).translate(x, DECK_Y + 0.23, L + 0.62));
  }
  return new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ map: tex, vertexColors: true }));
}

function ropes(water: Water): THREE.Group {
  const group = new THREE.Group();
  const step = 0.125;
  const perRope = Math.floor((L - 0.3) / step);
  const disc = new THREE.CylinderGeometry(0.066, 0.066, 0.085, 9, 1).rotateX(Math.PI / 2);
  const mat = new THREE.MeshLambertMaterial();
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, water.uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${WATER_FIELD_GLSL}`)
      .replace('#include <project_vertex>', /* glsl */ `
        vec4 bobbed = instanceMatrix * vec4(transformed, 1.0);
        vec2 at = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
        bobbed.y += surfaceHeight(at) * 0.85;
        vec4 mvPosition = modelViewMatrix * bobbed;
        gl_Position = projectionMatrix * mvPosition;
      `);
  };
  const inst = new THREE.InstancedMesh(disc, mat, perRope * (LANE_COUNT + 1));
  inst.frustumCulled = false;
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  let i = 0;
  for (let r = 0; r <= LANE_COUNT; r++) {
    const x = (r - LANE_COUNT / 2) * LANE_WIDTH;
    for (let k = 0; k < perRope; k++) {
      const z = 0.2 + k * step;
      m.makeTranslation(x, 0.012, z);
      inst.setMatrixAt(i, m);
      const end = Math.min(z, L - z);
      const band = Math.floor(k / 4) % 2 === 0;
      if (end < 5) c.set(PALETTE.coral);
      else if (Math.abs(z - L / 2) < 0.5) c.set(PALETTE.sun);
      else c.set(band ? '#ffffff' : r % 2 ? '#1b5fd0' : '#12a7bd');
      inst.setColorAt(i, c);
      i++;
    }
  }
  group.add(inst);
  return group;
}

/** Backstroke flags. They dissolve near the lens so the chase camera can pass through. */
function flags(): THREE.Object3D[] {
  const pos: number[] = [], col: number[] = [], sway: number[] = [];
  const palette = [PALETTE.coral, PALETTE.white, PALETTE.navy, PALETTE.sun].map((c) => new THREE.Color(c));
  const b = new GeoBuilder();
  const top = 1.95;
  for (const z of [5, L - 5]) {
    const n = 62;
    for (let i = 0; i < n; i++) {
      const w = (W + 0.6) * 2 / n;
      const x = -(W + 0.6) + (i + 0.5) * w;
      const sag = -0.12 * (1 - (x / (W + 0.6)) ** 2);
      pos.push(x - w * 0.42, top + sag, z, x + w * 0.42, top + sag, z, x, top + sag - 0.34, z);
      sway.push(0, 0, 1);
      const c = palette[i % 4];
      for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
    }
    for (const s of [-1, 1]) {
      b.box(s * (W + 0.6), (top + DECK_Y) / 2, z, 0.06, top - DECK_Y, 0.06, '#cfd8dd');
      b.box(s * (W + 0.6), DECK_Y + 0.03, z, 0.3, 0.06, 0.3, PALETTE.navy);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += aSway * 0.06 * sin(fogNear * 2.1 + position.x * 1.3);`);
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `
      float keep = smoothstep(2.6, 5.5, distance(cameraPosition, vWaterPos));
      if (fract(dot(floor(gl_FragCoord.xy), vec2(0.754877, 0.569840))) > keep) discard;`);
  };
  return [new THREE.Mesh(geo, mat), new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }))];
}

/** Ladders in the four corners. */
function steel(): THREE.Mesh {
  const b = new GeoBuilder();
  const rail = (s: number, z: number) => {
    const x = s * W;
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x - s * 0.1, -1.3, z), new THREE.Vector3(x - s * 0.1, 0.45, z),
      new THREE.Vector3(x + s * 0.04, 0.88, z), new THREE.Vector3(x + s * 0.4, 0.85, z),
      new THREE.Vector3(x + s * 0.62, 0.6, z), new THREE.Vector3(x + s * 0.64, DECK_Y, z),
    ]);
    b.add(new THREE.TubeGeometry(path, 24, 0.024, 7), '#dfe8ec');
  };
  for (const s of [-1, 1]) for (const z of [1.6, L - 1.6]) {
    rail(s, z - 0.28);
    rail(s, z + 0.28);
    for (let k = 0; k < 4; k++) b.box(s * (W - 0.12), -0.2 - k * 0.3, z, 0.12, 0.03, 0.56, '#dfe8ec');
  }
  return new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.25, metalness: 0.7 }));
}
