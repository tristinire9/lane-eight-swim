/**
 * The interface without the game, for screenshots and tuning.
 * ui.html?screen=menu|race|pause|results  &tab=swimmer|kit|race|howto  &touch=1
 * &moment=ready|go|pull|prime|late|breath|choke|turn|deep|lowair|false|finish (frozen)
 * &live=1 runs the real simulation instead. &framed=375x812 shows the page in a frame of that size.
 */
import type { RaceState, SimEvent, SwimmerState } from '../src/types';
import { laneX } from '../src/types';
import { UI } from '../src/ui/ui';

const q = new URLSearchParams(location.search);
const framed = q.get('framed');
if (framed) {
  const [w, hgt] = framed.split('x');
  q.delete('framed');
  document.body.innerHTML = `<iframe style="border:0;display:block;width:${w}px;height:${hgt}px" src="?${q}"></iframe>`;
} else run();

function run(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
  canvas.style.background = 'linear-gradient(#bfe3ee 0 30%, #f0f5f3 30% 36%, #28a9d2 36%, #0b6f9b)';
  if (q.has('fresh')) localStorage.clear();
  let sim: { state: RaceState; step(dt: number, i: UI['input']): void; drainEvents(): SimEvent[] } | null = null;
  let paused = false;
  const ui = new UI(document.querySelector<HTMLElement>('#ui')!, {
    onLookChanged: () => {},
    onStart: (player, distance, difficulty) => void begin(player, distance, difficulty),
    onRestart: () => ui.showRace(fake()),
    onMenu: () => ui.showMenu(),
    onPause: (p) => (paused = p),
    onCamera: () => {},
    onRotatePreview: () => {},
  });
  (window as unknown as { ui: UI }).ui = ui;

  async function begin(player: Parameters<ConstructorParameters<typeof UI>[1]['onStart']>[0], distance: 25 | 50 | 100, difficulty: 'easy' | 'medium' | 'hard'): Promise<void> {
    if (!q.has('live')) return ui.showRace(fake());
    const { RaceSim } = await import('../src/sim/race');
    sim = new RaceSim({ player, distance, difficulty, playerLane: 3, seed: 7 });
    ui.showRace(sim.state);
    let last = performance.now();
    const loop = (now: number): void => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (sim && !paused) {
        sim.step(dt, ui.input);
        ui.update(sim.state, sim.drainEvents(), dt);
        if (sim.state.stage === 'done') {
          ui.showResults(sim.state);
          sim = null;
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  if (q.has('touch')) (ui as unknown as { setTouch(on: boolean): void }).setTouch(true);
  const screen = q.get('screen') ?? 'menu';
  if (screen === 'menu') {
    ui.showMenu();
    const tab = q.get('tab');
    if (tab) document.getElementById(`le-tab-${tab}`)?.click();
    document.querySelector('.pages')?.scrollTo(0, Number(q.get('scroll') ?? 0));
  } else {
    const state = fake();
    ui.showRace(state);
    const [s, e] = moment(state, q.get('moment') ?? 'pull');
    ui.update(s, e, 0.016);
    if (screen === 'pause') dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    if (screen === 'results') {
      ui.update(state, history(), 0.016);
      state.stage = 'done';
      [24.91, 26.4, 25.37, 25.02, 27.88, 26.03, 28.55, 31.2].forEach((t, i) => (state.swimmers[i].finishTime = t));
      [...state.swimmers].sort((a, b) => a.finishTime! - b.finishTime!).forEach((x, i) => (x.place = i + 1));
      ui.showResults(state);
    }
  }
}

function history(): SimEvent[] {
  const e: SimEvent[] = [{ type: 'dive', id: 3, reaction: 0.23, quality: 0.8 }, { type: 'turn', id: 3, quality: 0.86 }, { type: 'choke', id: 3, reason: 'timing' }];
  for (let i = 0; i < 34; i++) e.push({ type: 'stroke', id: 3, arm: i % 2 ? 'left' : 'right', grade: i % 4 ? 'perfect' : 'good', power: 0.9 });
  for (let i = 0; i < 6; i++) e.push({ type: 'breath', id: 3, side: 'left', quality: 0.9 });
  return e;
}

function fake(): RaceState {
  const names = ['Okafor', 'Lindqvist', 'Marchetti', 'Tristin', 'Nakamura', 'Van Der Berg', 'Alves', 'Kowalczyk'];
  const swimmers = names.map((name, lane): SwimmerState => {
    const distance = 17 + Math.sin(lane * 2.3) * 4;
    return {
      id: lane, name, isPlayer: lane === 3, look: {} as SwimmerState['look'], lane, phase: 'swim', phaseTime: 3, turnT: 0,
      x: laneX(lane), y: -0.14, z: distance, heading: 1, speed: 1.8, pitch: -0.05, roll: 0, yaw: 0,
      left: { phase: 'ready', t: 0, reach: 0 }, right: { phase: 'ready', t: 0, reach: 0 },
      breath: { phase: 'none', side: 'left', t: 0, windowOpen: false }, stamina: 0.74, air: 0.62, combo: 0, distance, finishTime: null, place: 1,
    };
  });
  [...swimmers].sort((a, b) => b.distance - a.distance).forEach((s, i) => (s.place = i + 1));
  return { stage: 'racing', countdown: 0, time: 12.47, distance: 50, swimmers, playerId: 3 };
}

function moment(state: RaceState, name: string): [RaceState, SimEvent[]] {
  const me = state.swimmers[3];
  const id = me.id;
  const pulls = (arm: 'left' | 'right', t: number): void => void Object.assign(me[arm], { phase: 'pull', t });
  const stroke = (grade: 'perfect' | 'good' | 'short' | 'late' | 'clash'): SimEvent => ({ type: 'stroke', id, arm: 'right', grade, power: 0.9 });
  switch (name) {
    case 'ready':
    case 'false':
      state.stage = 'ready';
      state.time = 0;
      for (const s of state.swimmers) Object.assign(s, { phase: 'block', distance: 0, z: -0.35, y: 1.7, pitch: -0.4, stamina: 1, air: 1 });
      return [state, [name === 'ready' ? { type: 'marks' } : { type: 'falseStart', id }]];
    case 'go':
      for (const s of state.swimmers) Object.assign(s, { phase: 'block', distance: 0, z: -0.35, y: 1.7, pitch: -0.5, stamina: 1, air: 1 });
      state.time = 0.05;
      return [state, [{ type: 'gun' }]];
    case 'prime':
      pulls('left', 0.92);
      me.right = { phase: 'ready', t: 0, reach: 1 };
      me.combo = 7;
      return [state, [{ type: 'catch', id, arm: 'left' }, stroke('perfect')]];
    case 'late':
      pulls('left', 1);
      return [state, [{ type: 'catch', id, arm: 'left' }, stroke('late')]];
    case 'breath':
      me.left = { phase: 'recover', t: 0.2, reach: 0.95 };
      pulls('right', 0.2);
      me.breath.windowOpen = true;
      me.combo = 3;
      return [state, [{ type: 'catch', id, arm: 'right' }, { type: 'stroke', id, arm: 'left', grade: 'perfect', power: 1 }]];
    case 'choke':
      me.breath = { phase: 'choke', side: 'left', t: 0.3, windowOpen: false };
      return [state, [{ type: 'choke', id, reason: 'timing' }, stroke('clash')]];
    case 'turn':
      me.z = me.distance = 23.2;
      pulls('left', 0.6);
      return [state, []];
    case 'deep':
      Object.assign(me, { y: -1.3, pitch: -0.5 });
      return [state, [{ type: 'choke', id, reason: 'underwater' }]];
    case 'lowair':
      Object.assign(me, { air: 0.14, stamina: 0.22, z: 9, distance: 34, heading: -1 });
      pulls('right', 0.7);
      return [state, [{ type: 'catch', id, arm: 'right' }]];
    case 'finish':
      me.phase = 'finished';
      me.finishTime = 25.02;
      return [state, [{ type: 'finish', id, place: 2, time: 25.02 }]];
    default:
      pulls('left', 0.55);
      me.right = { phase: 'recover', t: 0.4, reach: 0.95 };
      return [state, [{ type: 'catch', id, arm: 'left' }, stroke('good')]];
  }
}
