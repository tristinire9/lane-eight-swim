/**
 * Dev page for the swimmer model.
 * One figure: ?view=side&phase=swim&t=0.4&suit=onepiece (see `params` for the rest); &clean hides the panel.
 * Contact sheet: ?sheet=stroke|looks|faces|start|turn|finish|blend, optionally with &view= and &size=.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { ArmPhase, HairStyle, SuitPattern, SuitStyle, SwimmerLook, SwimmerPhase, SwimmerState } from '../src/types';
import { SwimmerModel } from '../src/world/swimmerModel';

const query = new URLSearchParams(location.search);
const params: Record<string, string> = {
  view: 'front', phase: 'standing', t: '0', left: '', right: '', reach: '1', roll: '', pitch: '', yaw: '0', heading: '1',
  y: '', z: '', speed: '1.8', time: '1', turn: '0', breath: 'none', side: 'left', bt: '0.4', place: '2',
  skin: '#c98f68', hair: 'cap', hairColor: '#e8412f', suit: 'jammers', pattern: 'stripe', color: '#12305e', accent: '#ffc42e',
  goggles: '1', goggleColor: '#2f7fd0', height: '1', build: '1', ...Object.fromEntries(query),
};

const makeLook = (o: Record<string, string>): SwimmerLook => ({
  skin: o['skin']!, hairStyle: o['hair'] as HairStyle, hairColor: o['hairColor']!, suitStyle: o['suit'] as SuitStyle,
  suitPattern: o['pattern'] as SuitPattern, suitColor: o['color']!, suitAccent: o['accent']!,
  goggles: o['goggles'] === '1', goggleColor: o['goggleColor']!, height: +o['height']!, build: +o['build']!,
});

/** `left` and `right` are 'pull:0.4' or 'recover:0.5' or 'ready'; `t` alone runs the left pull with the right arm in front. */
function makeState(o: Record<string, string>, look: SwimmerLook): SwimmerState {
  const phase = o['phase'] as SwimmerPhase;
  const arm = (text: string) => {
    const [p, t] = (text || 'ready').split(':');
    return { phase: p as ArmPhase, t: +(t ?? 0), reach: +o['reach']! };
  };
  const left = arm(o['left'] || (phase === 'swim' && +o['t']! > 0 ? `pull:${o['t']}` : '')), right = arm(o['right']!);
  const pull = (a: { phase: ArmPhase; t: number }) => (a.phase === 'pull' ? Math.sin(Math.PI * Math.min(a.t, 0.85)) : 0);
  const num = (key: string, fallback: number) => (o[key] === '' ? fallback : +o[key]!);
  return {
    id: 0, name: '', isPlayer: true, look, lane: 0, phase, phaseTime: +o['time']!, turnT: +o['turn']!,
    x: 0, y: num('y', phase === 'block' ? 1.7 : phase === 'flight' ? 1.4 : -0.14), z: num('z', phase === 'block' ? -0.35 : 12),
    heading: +o['heading']! as 1 | -1, speed: +o['speed']!, pitch: num('pitch', phase === 'swim' ? -0.05 : 0),
    roll: num('roll', 0.5 * (pull(left) - pull(right))), yaw: +o['yaw']!, left, right,
    breath: { phase: o['breath'] as 'none', side: o['side'] as 'left', t: +o['bt']!, windowOpen: false },
    stamina: 1, air: 1, combo: 0, distance: 0, finishTime: null, place: +o['place']!,
  };
}

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#a9cddd');
if (!query.has('noenv')) {
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
  scene.environmentIntensity = 0.45;
}
scene.add(new THREE.HemisphereLight('#e8f6ff', '#5b8da3', 0.8));
const sun = new THREE.DirectionalLight('#fff3dd', 1.9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = sun.shadow.camera.bottom = -2;
sun.shadow.camera.right = sun.shadow.camera.top = 2;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.012;
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#7fb0c4' }));
ground.receiveShadow = true;
scene.add(ground);
const water = new THREE.Mesh(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#2a94bd', transparent: true, opacity: 0.25, depthWrite: false }));
scene.add(water);
const block = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.75, 0.75), new THREE.MeshStandardMaterial({ color: '#dfe6ea' }));
block.position.set(0, 0.375, -0.375);
block.receiveShadow = true;
scene.add(block);
const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.05), new THREE.MeshStandardMaterial({ color: '#e9eef0' }));
scene.add(wall);

const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
/** Azimuth (0 = in front of a standing swimmer / ahead of a swimming one), elevation, distance. */
const VIEWS: Record<string, [number, number, number]> = {
  front: [0, 0.08, 4.2], quarter: [0.6, 0.15, 4.2], side: [Math.PI / 2, 0.08, 4.0], right: [-Math.PI / 2, 0.08, 4.6], back: [Math.PI, 0.1, 4.2],
  behind: [Math.PI, 0.42, 4.2], above: [Math.PI, 1.45, 4.6], under: [0.4, -0.7, 4.4], chase: [Math.PI - 0.35, 0.5, 3.4], ahead: [0.5, 0.3, 4.4],
  face: [0.35, 0.05, 1.1], faceFront: [0, 0.02, 1.0], faceSide: [1.45, 0.05, 1.1], hand: [0.9, 0.2, 1.2],
};

function place(model: SwimmerModel, o: Record<string, string>, look: SwimmerLook): void {
  const phase = o['phase']!;
  const target = new THREE.Vector3();
  if (phase === 'standing') {
    model.poseStanding(+o['time']!);
    target.set(0, 0.95 * look.height, 0);
  } else {
    const state = makeState(o, look);
    if (o['settle']) for (let i = 0; i < 60; i++) model.pose(state, 1 / 60);
    model.pose(state, 1);
    model.pose(state, 0);
    target.copy(model.root.position);
    if (phase === 'finished') target.y = 0.1;
    if (phase === 'block') target.y = 1.35;
  }
  const [az, el, dist] = (VIEWS[o['view']!] ?? VIEWS['front'])!;
  if (o['view']!.startsWith('face')) {
    model.root.updateMatrixWorld(true);
    const bones = (model.root.children.find((c) => c.name === 'body') as THREE.SkinnedMesh).skeleton.bones;
    bones[4]!.localToWorld(target.set(0, 0.06, 0.02));
  }
  const a = az + (o['heading'] === '-1' ? Math.PI : 0), d = dist * +(o['zoom'] ?? 1);
  camera.position.set(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)).multiplyScalar(d).add(target);
  camera.lookAt(target);
  sun.target.position.copy(target);
  sun.position.copy(target).add(new THREE.Vector3(1.6, 3.4, 2.4));
  ground.visible = phase === 'standing';
  water.visible = !ground.visible && !o['dry'];
  water.position.set(target.x, 0, target.z);
  block.visible = phase === 'block';
  wall.visible = phase === 'turn' || (o['z'] !== '' && phase === 'swim');
  wall.position.set(0, -0.6, target.z > 12 ? 25.025 : -0.025);
  if (phase === 'flight') water.position.y = 0;
}

const steps = (n: number, f: (i: number) => Record<string, string>) => Array.from({ length: n }, (_, i) => f(i));
type Cell = Partial<Record<string, string>>;
const SHEETS: Record<string, () => Cell[]> = {
  stroke: () => [
    ...[0.01, 0.2, 0.4, 0.6, 0.8, 1].map((t) => ({ phase: 'swim', left: `pull:${t}`, right: t > 0.75 ? `pull:${t - 0.75}` : 'ready' })),
    ...[0.1, 0.25, 0.4, 0.55, 0.75, 0.95].map((t) => ({ phase: 'swim', left: `recover:${t}`, right: `pull:${0.25 + t * 0.6}` })),
  ],
  short: () => [0.15, 0.3, 0.45].flatMap((reach) => [0.1, 0.35, 0.6, 0.85].map((t) => ({ phase: 'swim', reach: `${reach}`, left: `recover:${t}` }))),
  looks: () => [
    { hair: 'cap', suit: 'jammers', pattern: 'stripe' },
    { hair: 'short', hairColor: '#3b2417', suit: 'briefs', pattern: 'plain', color: '#c8203a', skin: '#e8b996', goggles: '0' },
    { hair: 'long', hairColor: '#8a4b22', suit: 'onepiece', pattern: 'chevron', color: '#5a2a92', accent: '#ff7ab8', skin: '#f0c9a8', build: '0.88' },
    { hair: 'bun', hairColor: '#17110f', suit: 'fullsuit', pattern: 'stripe', color: '#15181f', accent: '#2fd6c3', skin: '#7a4a2e' },
    { hair: 'mohawk', hairColor: '#27c46a', suit: 'jammers', pattern: 'split', color: '#111111', accent: '#e8e8e8', skin: '#a9714b', goggles: '0', build: '1.2' },
    { hair: 'bald', suit: 'briefs', pattern: 'chevron', color: '#0c6fb8', accent: '#ffffff', skin: '#4b2c1d', height: '1.08' },
    { hair: 'cap', hairColor: '#ffffff', suit: 'onepiece', pattern: 'split', color: '#d92b2b', accent: '#ffffff', skin: '#d8a27c', goggleColor: '#222222', height: '0.92' },
    { hair: 'cap', hairColor: '#1a1a1a', suit: 'fullsuit', pattern: 'chevron', color: '#0b3d2e', accent: '#c6f135', skin: '#5e3a26' },
  ],
  faces: () => ['cap', 'short', 'long', 'bun', 'mohawk', 'bald'].flatMap((hair) => ['0', '1'].map((goggles) => (
    { view: 'face', hair, goggles, hairColor: hair === 'cap' ? '#e8412f' : hair === 'mohawk' ? '#27c46a' : '#4a2c1a' }))),
  start: () => [
    { phase: 'block', time: '0.2' }, { phase: 'block', pitch: '0.35' }, { phase: 'block', pitch: '0' }, { phase: 'block', pitch: '-0.5' },
    { phase: 'block', pitch: '-1' }, { phase: 'flight', pitch: '-0.4', time: '0.2' }, { phase: 'flight', pitch: '-0.6', time: '0.6', y: '0.5' },
    { phase: 'swim', y: '-0.9', pitch: '0.1', speed: '3' },
  ],
  turn: () => steps(12, (i) => {
    const t = i / 11, sm = (a: number) => { const x = Math.min(1, a / 0.6); return x * x * (3 - 2 * x); };
    return { phase: 'turn', turn: `${t}`, z: `${24.1 + 0.35 * sm(t)}`, y: `${-0.14 - 0.5 * t}` };
  }),
  push: () => [0.55, 0.7, 0.85, 1, 1.1, 1.3, 1.6, 2].map((d) => ({ phase: 'swim', heading: '-1', z: `${25 - d}`, y: '-0.65', speed: '3.5', view: 'right' })),
  finish: () => [1, 1.2, 1.5, 1.8].flatMap((time) => ['1', '2'].map((p) => ({ phase: 'finished', time: `${time}`, y: '-0.3', place: p, heading: '-1' }))),
  breath: () => [0, 0.15, 0.4, 0.8].flatMap((bt) => [
    { phase: 'swim', breath: 'gasp', side: 'left', bt: `${bt}`, left: 'pull:0.95', right: 'pull:0.1' },
    { phase: 'swim', breath: 'gasp', side: 'right', bt: `${bt}`, right: 'recover:0.2' },
    { phase: 'swim', breath: 'choke', bt: `${bt}` }]),
  one: () => [{}],
};

const info = document.querySelector<HTMLElement>('#info')!;
const sheet = query.get('sheet');
if (sheet) {
  document.querySelector<HTMLElement>('#panel')!.hidden = true;
  document.querySelector<HTMLElement>('#panel')!.style.display = 'none';
  const cells = SHEETS[sheet]!();
  const cols = +(query.get('cols') ?? Math.ceil(Math.sqrt(cells.length * 1.4)));
  const rows = Math.ceil(cells.length / cols);
  const w = Math.floor(innerWidth / cols), h = Math.floor(innerHeight / rows);
  renderer.setScissorTest(true);
  cells.forEach((cell, i) => {
    const o = { ...params, ...cell, ...(query.has('view') ? { view: query.get('view')! } : {}) } as Record<string, string>;
    const look = makeLook(o), model = new SwimmerModel(look);
    scene.add(model.root);
    place(model, o, look);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const x = (i % cols) * w, y = innerHeight - (Math.floor(i / cols) + 1) * h;
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.render(scene, camera);
    if (i === 0) info.textContent = `${renderer.info.render.triangles} tris with shadows, ${renderer.info.render.calls} calls`;
    model.dispose();
  });
  info.textContent += ` | leftover geometries ${renderer.info.memory.geometries}`;
} else {
  let look = makeLook(params);
  const model = new SwimmerModel(look);
  scene.add(model.root);
  const controls = new OrbitControls(camera, renderer.domElement);
  const frame = () => {
    place(model, params, look);
    controls.target.copy(sun.target.position);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    controls.update();
  };
  frame();
  const options: Record<string, string[]> = {
    view: Object.keys(VIEWS), phase: ['standing', 'block', 'flight', 'swim', 'turn', 'finished'], breath: ['none', 'gasp', 'choke'], side: ['left', 'right'],
    hair: ['cap', 'short', 'long', 'bun', 'mohawk', 'bald'], suit: ['briefs', 'jammers', 'onepiece', 'fullsuit'], pattern: ['plain', 'stripe', 'split', 'chevron'],
    goggles: ['1', '0'], heading: ['1', '-1'], place: ['1', '2', '3'],
  };
  const ranges: Record<string, [number, number]> = {
    t: [0, 1], turn: [0, 1], bt: [0, 1], reach: [0, 1], pitch: [-1.05, 0.6], roll: [-0.6, 0.6], yaw: [-0.4, 0.4], speed: [0, 4], y: [-1.5, 2], time: [0, 10], height: [0.92, 1.08], build: [0.85, 1.2],
  };
  const panel = document.querySelector<HTMLElement>('#panel')!;
  if (query.has('clean')) panel.style.display = 'none';
  for (const key of Object.keys(params)) {
    if (key === 'clean' || key === 'noenv') continue;
    const label = document.createElement('label');
    label.textContent = key;
    let input: HTMLInputElement | HTMLSelectElement;
    if (options[key]) {
      input = document.createElement('select');
      for (const v of options[key]!) input.append(new Option(v, v, false, v === params[key]));
    } else {
      input = document.createElement('input');
      const range = ranges[key];
      if (range) { input.type = 'range'; input.min = `${range[0]}`; input.max = `${range[1]}`; input.step = '0.01'; }
      else if (params[key]!.startsWith('#')) input.type = 'color';
      input.value = params[key]!;
    }
    input.addEventListener('input', () => {
      params[key] = input.value;
      look = makeLook(params);
      model.setLook(look);
      const at = camera.position.clone().sub(controls.target);
      frame();
      if (key !== 'view') { camera.position.copy(controls.target).add(at); controls.update(); }
    });
    panel.append(label, input);
  }
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
    info.textContent = `${renderer.info.render.triangles} tris with shadows, ${renderer.info.render.calls} calls, ${renderer.info.memory.geometries} geometries`;
  });
}
