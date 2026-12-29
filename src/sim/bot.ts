import type { RaceState, SwimInput } from '../types';
import { Brain } from './brain';
import type { Skill } from './brain';
import { Rng } from './rng';
import { noInput } from './swimmer';

export type BotSkill = 'good' | 'average' | 'tapper' | 'idle';

const GOOD: Skill = {
  reaction: 0.2, lean: 0.5, hold: 0.67, holdJitter: 0.03, gap: -0.03, gapJitter: 0.025,
  breathAt: 0.55, breathT: 0.93, breathJitter: 0.03, turnJitter: 0.12, turnMiss: 0, glideTo: 2.2, pace: 0,
};
/** Someone's first few races: alternates arms, timing roughly right. */
const AVERAGE: Skill = {
  reaction: 0.4, lean: 0.3, hold: 0.56, holdJitter: 0.1, gap: 0.07, gapJitter: 0.07,
  breathAt: 0.45, breathT: 0.9, breathJitter: 0.13, turnJitter: 0.5, turnMiss: 0.15, glideTo: 2.7, pace: 0,
};
const TAPPER: Skill = { ...GOOD, hold: 0.24, holdJitter: 0.02, gap: 0.03, gapJitter: 0.01, breathT: 0.75 };

/** Plays the player's swimmer through key presses alone: tests, attract mode, demos. */
export class ScriptedPlayer {
  private readonly brain: Brain | null;
  constructor(skill: BotSkill, seed = 1) {
    const params = { good: GOOD, average: AVERAGE, tapper: TAPPER, idle: null }[skill];
    this.brain = params && new Brain(params, new Rng(seed + 7919));
  }
  /** Call once per sim step() with the same dt, before it. The returned object is reused. */
  next(state: RaceState, dt: number): SwimInput {
    const me = state.swimmers.find((s) => s.id === state.playerId);
    return this.brain && me ? this.brain.decide(state, me, dt) : noInput();
  }
}
