import { UI } from './ui/ui';
import { World } from './world/world';
import { RaceSim } from './sim/race';
import type { CameraMode, Difficulty, PlayerProfile, RaceDistance, SimEvent, SwimInput } from './types';

/** Seconds after the player's own finish until the results. The table fills in as rivals touch. */
const RESULTS_DELAY = 4;
const PLAYER_LANE = 3;
const CAMERAS: CameraMode[] = ['chase', 'side', 'top'];
const NO_EVENTS: SimEvent[] = [];

const world = new World(document.querySelector<HTMLCanvasElement>('#scene')!);

let sim: RaceSim | null = null;
let settings: { profile: PlayerProfile; distance: RaceDistance; difficulty: Difficulty } | null = null;
let paused = false;
let finishedFor = 0;
let resultsShown = false;
/** Dev only: something else plays the race (see the ?bot= flag below). */
let autopilot: ((dt: number) => SwimInput) | null = null;

function startRace(): void {
  if (!settings) return;
  sim = new RaceSim({
    distance: settings.distance,
    difficulty: settings.difficulty,
    player: settings.profile,
    playerLane: PLAYER_LANE,
    seed: Math.floor(Math.random() * 0x7fffffff),
  });
  paused = false;
  finishedFor = 0;
  resultsShown = false;
  world.startRace(sim.state);
  ui.showRace(sim.state);
}

const ui = new UI(document.querySelector<HTMLElement>('#ui')!, {
  onLookChanged: (profile) => {
    if (!sim) world.showPreview(profile.look);
  },
  onStart: (profile, distance, difficulty) => {
    settings = { profile, distance, difficulty };
    startRace();
  },
  onRestart: startRace,
  onMenu: () => {
    sim = null;
    paused = false;
    ui.showMenu(); // calls onLookChanged, which brings the preview back
  },
  onPause: (value) => {
    paused = value;
  },
  onCamera: () => {
    world.camera = CAMERAS[(CAMERAS.indexOf(world.camera) + 1) % CAMERAS.length];
  },
  onRotatePreview: (delta) => world.rotatePreview(delta),
});

/** One frame of the whole game. */
function frame(dt: number): void {
  if (!sim) {
    world.update(null, NO_EVENTS, dt);
    return;
  }
  if (paused) return;
  sim.step(dt, autopilot ? autopilot(dt) : ui.input);
  const events = sim.drainEvents();
  world.update(sim.state, events, dt);
  ui.update(sim.state, events, dt); // also releases taps shorter than a frame, so after step()
  const playerDone = sim.state.swimmers.some((s) => s.isPlayer && s.finishTime !== null);
  if (playerDone && !resultsShown && (finishedFor += dt) > RESULTS_DELAY) {
    resultsShown = true;
    ui.showResults(sim.state);
  }
}

function resize(): void {
  if (innerWidth && innerHeight) world.resize(innerWidth, innerHeight, devicePixelRatio);
}
addEventListener('resize', resize);
resize();
ui.showMenu();

let last = performance.now();
function loop(now: number): void {
  requestAnimationFrame(loop);
  // A background tab stops animation frames: carry on from where it was, don't jump.
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  frame(dt);
  world.render();
}
requestAnimationFrame(loop);

if (import.meta.env.DEV) {
  Object.assign(window, {
    __swim: {
      world,
      ui,
      frame,
      get sim() {
        return sim;
      },
      setAutopilot(pilot: typeof autopilot) {
        autopilot = pilot;
      },
    },
  });
}
