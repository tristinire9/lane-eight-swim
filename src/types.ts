/**
 * Shared contracts. sim/, world/ and ui/ depend on this file and never on each other;
 * main.ts wires them together.
 *
 * World space (metres): x across the lanes, y up with the water surface at y = 0,
 * z along the pool. The starting blocks are at z = 0, the far wall at z = POOL_LENGTH.
 */
export const POOL_LENGTH = 25;
export const LANE_COUNT = 8;
export const LANE_WIDTH = 2.2;
/** Water depth. */
export const POOL_DEPTH = 2.4;
/** Height of the top of a starting block above the water. */
export const BLOCK_HEIGHT = 0.75;
/** Centre x of a lane, 0-based index. */
export const laneX = (lane: number): number => (lane - (LANE_COUNT - 1) / 2) * LANE_WIDTH;

export type Difficulty = 'easy' | 'medium' | 'hard';
export type RaceDistance = 25 | 50 | 100;

export type HairStyle = 'cap' | 'short' | 'long' | 'bun' | 'mohawk' | 'bald';
export type SuitStyle = 'briefs' | 'jammers' | 'onepiece' | 'fullsuit';
export type SuitPattern = 'plain' | 'stripe' | 'split' | 'chevron';

/** Everything the player can customise. Colours are '#rrggbb'. */
export interface SwimmerLook {
  skin: string;
  hairStyle: HairStyle;
  /** Hair colour, or cap colour when hairStyle is 'cap'. */
  hairColor: string;
  suitStyle: SuitStyle;
  suitPattern: SuitPattern;
  suitColor: string;
  suitAccent: string;
  goggles: boolean;
  goggleColor: string;
  /** Body proportions, cosmetic only: 0.92..1.08. */
  height: number;
  /** Cosmetic only: 0.85..1.2. */
  build: number;
}

export interface PlayerProfile {
  name: string;
  look: SwimmerLook;
}

/** Held keys this frame. */
export interface SwimInput {
  /** A: left arm. Pulls for as long as it is held. */
  left: boolean;
  /** D: right arm. */
  right: boolean;
  /** W: tip forward, nose down (dive). */
  forward: boolean;
  /** S: tip back, nose up (surface). */
  back: boolean;
  /** Space: breathe. One breath per press; it must be timed with a stroke (see BreathState). */
  breathe: boolean;
}

export type SwimmerPhase =
  | 'block' // standing on the block; pitch is the lean
  | 'flight' // in the air after the dive
  | 'swim' // in the water, on or below the surface
  | 'turn' // tumbling / pushing off a wall
  | 'finished';

export type ArmPhase =
  | 'ready' // extended in front, can start a stroke
  | 'pull' // key held: hand travelling from front (t=0) to hip (t=1). Stays at t=1 while over-held
  | 'recover'; // key released: arm swinging back over the water, t 0..1

export interface ArmState {
  phase: ArmPhase;
  t: number;
  /** How far the pull got (0..1) before release: where the recovery starts from. */
  reach: number;
}

/**
 * Breathing is a timed press, as in real freestyle: the head turns to the side of the arm that is
 * finishing its pull or just starting to recover. Air only ever comes from a breath.
 */
export interface BreathState {
  /** 'gasp' = clean breath, head turned to `side`; 'choke' = mistimed or underwater, took in water. */
  phase: 'none' | 'gasp' | 'choke';
  side: 'left' | 'right';
  /** 0..1 through the gasp or choke. */
  t: number;
  /** True while a press right now would be a clean breath. */
  windowOpen: boolean;
}

export type StrokeGrade = 'perfect' | 'good' | 'short' | 'late' | 'clash';

export interface SwimmerState {
  id: number;
  name: string;
  isPlayer: boolean;
  look: SwimmerLook;
  lane: number;
  phase: SwimmerPhase;
  /** Seconds spent in the current phase. */
  phaseTime: number;
  /** 0..1 progress of the flip turn, only meaningful in 'turn'. */
  turnT: number;
  /** World position of the body centre. */
  x: number;
  y: number;
  z: number;
  /** Direction of travel along z. */
  heading: 1 | -1;
  /** Forward speed, m/s. */
  speed: number;
  /** Radians. Positive = nose up, negative = nose down. */
  pitch: number;
  /** Radians. Body roll towards the pulling arm; positive = left shoulder down. */
  roll: number;
  /** Radians, small. Drift caused by lopsided strokes; positive = veering to the swimmer's left. */
  yaw: number;
  left: ArmState;
  right: ArmState;
  breath: BreathState;
  /** 0..1 */
  stamina: number;
  /** 0..1 */
  air: number;
  /** Consecutive good/perfect strokes. */
  combo: number;
  /** Metres raced, 0..race distance. */
  distance: number;
  /** Seconds since the gun, once finished. */
  finishTime: number | null;
  /** 1-based live position. */
  place: number;
}

export type RaceStage =
  | 'ready' // "take your marks" countdown
  | 'racing'
  | 'done'; // everybody has finished, or timed out after the player

export interface RaceState {
  stage: RaceStage;
  /** Seconds until the gun while 'ready' (don't display it: starts are on reaction). */
  countdown: number;
  /** Seconds since the gun. */
  time: number;
  distance: RaceDistance;
  swimmers: SwimmerState[];
  playerId: number;
}

export type SimEvent =
  | { type: 'marks' } // "take your marks"
  | { type: 'gun' }
  | { type: 'falseStart'; id: number }
  | { type: 'dive'; id: number; reaction: number; quality: number } // left the block; quality 0..1
  | { type: 'splash'; id: number; x: number; z: number; strength: number } // strength 0..1
  | { type: 'catch'; id: number; arm: 'left' | 'right' } // hand starts to pull
  | { type: 'stroke'; id: number; arm: 'left' | 'right'; grade: StrokeGrade; power: number } // released; power 0..1
  | { type: 'breath'; id: number; side: 'left' | 'right'; quality: number } // clean; quality 0..1
  | { type: 'choke'; id: number; reason: 'timing' | 'underwater' }
  | { type: 'rope'; id: number } // brushed the lane rope
  | { type: 'turn'; id: number; quality: number } // pushed off the wall; quality 0..1
  | { type: 'finish'; id: number; place: number; time: number };

export interface RaceConfig {
  distance: RaceDistance;
  difficulty: Difficulty;
  player: PlayerProfile;
  playerLane: number;
  /** Deterministic NPC choice and behaviour. */
  seed: number;
}

/** What sim/ exports: `export class RaceSim implements IRaceSim { constructor(config: RaceConfig) }` from src/sim/race.ts */
export interface IRaceSim {
  readonly state: RaceState;
  /** Advance by dt seconds (internally fixed-step, so any dt up to 0.25 is safe). */
  step(dt: number, input: SwimInput): void;
  /** Events since the last call. */
  drainEvents(): SimEvent[];
}

/** src/world/swimmerModel.ts exports `class SwimmerModel implements ISwimmerModel { constructor(look: SwimmerLook) }`. */
export interface ISwimmerModel {
  /** THREE.Object3D. Origin = body centre. At rest the body faces +z, stands along +y. */
  readonly root: import('three').Object3D;
  setLook(look: SwimmerLook): void;
  /** Place and pose from sim state, position included. */
  pose(state: SwimmerState, dt: number): void;
  /** Relaxed standing pose with feet at y = 0 of the root's parent, for the customise screen. */
  poseStanding(time: number): void;
  dispose(): void;
}

export type CameraMode = 'chase' | 'side' | 'top';

/** src/world/world.ts exports `class World implements IWorld { constructor(canvas: HTMLCanvasElement) }`. */
export interface IWorld {
  camera: CameraMode;
  /** Build the field for a race. */
  startRace(state: RaceState): void;
  /** Leave the race: customise view, the player's model standing on the pool deck, slowly turnable. */
  showPreview(look: SwimmerLook): void;
  /** Drag on the preview, radians. */
  rotatePreview(delta: number): void;
  /** Once a frame. state is null in the preview. */
  update(state: RaceState | null, events: SimEvent[], dt: number): void;
  render(): void;
  resize(width: number, height: number, pixelRatio: number): void;
}

export interface UICallbacks {
  onLookChanged(profile: PlayerProfile): void;
  onStart(profile: PlayerProfile, distance: RaceDistance, difficulty: Difficulty): void;
  onRestart(): void;
  onMenu(): void;
  onPause(paused: boolean): void;
  onCamera(): void;
  onRotatePreview(delta: number): void;
}

/** src/ui/ui.ts exports `class UI implements IUI { constructor(root: HTMLElement, callbacks: UICallbacks) }`. */
export interface IUI {
  /** Held controls from keyboard and touch together. */
  readonly input: SwimInput;
  showMenu(): void;
  showRace(state: RaceState): void;
  /** Once a frame while racing. */
  update(state: RaceState, events: SimEvent[], dt: number): void;
  showResults(state: RaceState): void;
}
