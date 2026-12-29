import { POOL_LENGTH } from '../types';
import type { Difficulty, RaceState, SwimInput, SwimmerState } from '../types';
import type { Rng } from './rng';
import { noInput } from './swimmer';
import type { Side } from './swimmer';
import { T } from './tuning';

/** How well a scripted swimmer plays. It only ever produces key presses. */
export interface Skill {
  /** Seconds from the gun to the dive press. */
  reaction: number;
  /** Forward lean aimed for on the block. */
  lean: number;
  /** Seconds an arm key is held, and its spread. */
  hold: number;
  holdJitter: number;
  /** Seconds from one arm's release to the other's press; negative overlaps. */
  gap: number;
  gapJitter: number;
  /** Takes a breath when air falls below this. */
  breathAt: number;
  /** Aimed-for pull t of the breath press, and its spread. */
  breathT: number;
  breathJitter: number;
  /** Flip distance spread, and chance of missing the flip. */
  turnJitter: number;
  turnMiss: number;
  /** Glides until slowed to this before surfacing. */
  glideTo: number;
  /** Extra gap when stamina is low, to recover. */
  pace: number;
}

export function npcSkill(difficulty: Difficulty, rank: number, rng: Rng): Skill {
  // level 0 = clumsy, 1 = flawless. rank 0..1 spreads the field.
  const [low, high] = { easy: [0.04, 0.47], medium: [0.34, 0.72], hard: [0.62, 0.98] }[difficulty];
  const level = low + (high - low) * rank + rng.gauss(0.03);
  const mix = (bad: number, good: number): number => bad + (good - bad) * level;
  return {
    reaction: Math.max(0.13, mix(0.55, 0.17) + rng.gauss(0.05)),
    lean: T.IDEAL_LEAN + (rng.next() < 0.5 ? -1 : 0.9) * mix(0.32, 0.02) + rng.gauss(0.03),
    hold: mix(0.46, 0.69) + rng.gauss(0.012),
    holdJitter: mix(0.1, 0.02),
    gap: mix(0.2, -0.05) + rng.gauss(0.012),
    gapJitter: mix(0.08, 0.015),
    breathAt: rng.range(0.4, 0.6),
    breathT: mix(0.86, 0.95),
    breathJitter: mix(0.13, 0.03),
    turnJitter: mix(0.5, 0.08),
    turnMiss: mix(0.2, 0),
    glideTo: mix(3, 2.2),
    pace: mix(0.05, 0.02),
  };
}

export class Brain {
  private readonly out = noInput();
  private arm: Side;
  /** 'wait' = counting down the gap to the next press; 'hold' = its key is down. */
  private mode: 'wait' | 'hold' = 'wait';
  private wait = 0;
  private holdFor = 0;
  private nextGap = 0;
  /** The arm released early next, still held while the other has already caught. */
  private trailing: { side: Side; left: number } | null = null;
  private heldFor = 0;
  private breathT = -1;
  private flipAt = NaN;
  private swimming = false;

  constructor(private readonly skill: Skill, private readonly rng: Rng) {
    this.arm = rng.next() < 0.5 ? 'left' : 'right';
    this.planStroke();
  }

  private planStroke(air = 1): void {
    this.holdFor = Math.max(0.06, this.skill.hold + this.rng.gauss(this.skill.holdJitter));
    this.nextGap = this.skill.gap + this.rng.gauss(this.skill.gapJitter);
    this.breathT = this.skill.breathT + this.rng.gauss(this.skill.breathJitter);
    // Quick taps leave no room to breathe: put in one longer stroke for it.
    if (air < this.skill.breathAt && this.skill.hold < 0.4) this.holdFor = 0.6;
  }

  decide(race: RaceState, s: SwimmerState, dt: number): SwimInput {
    const o = this.out;
    const k = this.skill;
    o.breathe = false;
    if (s.phase === 'block') {
      const lean = -s.pitch;
      o.forward = lean < k.lean - 0.01;
      o.back = lean > k.lean + 0.04;
      const go = race.stage !== 'ready' && race.time >= k.reaction;
      o[this.arm] = go && !o[this.arm]; // pulses, in case a press was swallowed
      return o;
    }
    o.forward = o.back = false;
    if (s.phase !== 'swim') {
      this.stopArms();
      if (s.phase === 'turn') this.flipAt = NaN;
      return o;
    }

    // Underwater after the dive or a push-off
    const depth = -s.y;
    if (!this.swimming) {
      const slow = s.speed <= k.glideTo;
      o.back = slow && depth > 0.42;
      if (!slow || (depth > 0.62 && s.speed > 1.2)) return o;
      this.swimming = true;
      this.wait = 0;
    }
    o.back = depth > 0.55;

    // Flip turn
    if (race.distance - s.distance > POOL_LENGTH) {
      if (Number.isNaN(this.flipAt)) {
        this.flipAt = this.rng.next() < k.turnMiss ? -1 : Math.min(2.1, T.TURN_IDEAL + 0.03 + this.rng.gauss(k.turnJitter));
      }
      const wall = s.heading > 0 ? POOL_LENGTH - s.z : s.z;
      if (wall <= this.flipAt) o.forward = true;
    }

    this.strokes(s, dt);

    // Breathing, on the finishing arm. Holds its breath into the wall if it can.
    const left = race.distance - s.distance;
    const pulled = Math.max(s.left.phase === 'pull' ? s.left.t : 0, s.right.phase === 'pull' ? s.right.t : 0);
    if (s.breath.phase === 'none' && s.air < k.breathAt && depth < T.BREATH_DEPTH && (left > 5 || s.air < 0.2)
      && pulled >= this.breathT) {
      o.breathe = true;
      this.breathT = 9;
    }
    return o;
  }

  private stopArms(): void {
    this.out.left = this.out.right = false;
    this.trailing = null;
    this.mode = 'wait';
    this.wait = 0;
    this.swimming = false;
  }

  private strokes(s: SwimmerState, dt: number): void {
    const o = this.out;
    if (this.trailing && (this.trailing.left -= dt) <= 0) {
      o[this.trailing.side] = false;
      this.trailing = null;
    }
    if (this.mode === 'wait') {
      this.wait -= dt;
      if (this.wait > 0 || this.trailing?.side === this.arm) return;
      o[this.arm] = true;
      this.mode = 'hold';
      this.heldFor = 0;
      return;
    }
    // Only the time actually pulling counts: the press may have been waiting for the recovery.
    if (s[this.arm].phase === 'pull') this.heldFor += dt;
    const remaining = this.holdFor - this.heldFor;
    if (this.nextGap < 0 ? remaining > -this.nextGap : remaining > 0) return;
    if (this.nextGap < 0) this.trailing = { side: this.arm, left: remaining };
    else o[this.arm] = false;
    this.wait = Math.max(0, this.nextGap) + (s.stamina < 0.3 ? this.skill.pace : 0);
    this.arm = this.arm === 'left' ? 'right' : 'left';
    this.mode = 'wait';
    this.planStroke(s.air);
  }
}
