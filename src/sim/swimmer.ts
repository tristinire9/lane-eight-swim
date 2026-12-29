import { BLOCK_HEIGHT, LANE_WIDTH, POOL_DEPTH, POOL_LENGTH, laneX } from '../types';
import type { ArmState, SimEvent, StrokeGrade, SwimInput, SwimmerLook, SwimmerState } from '../types';
import { T } from './tuning';

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const approach = (v: number, target: number, by: number): number =>
  v < target ? Math.min(target, v + by) : Math.max(target, v - by);

export type Side = 'left' | 'right';
export const noInput = (): SwimInput => ({ left: false, right: false, forward: false, back: false, breathe: false });

/** Latches one key between fixed steps, so a tap shorter than a step still counts. */
class Key {
  private now = false;
  /** Stays true for the step that sees the press, even if already let go. */
  held = false;
  pressed = false;
  released = false;

  feed(v: boolean): void {
    if (v !== this.now) {
      if (v) this.pressed = true;
      else this.released = true;
      this.now = v;
    }
    this.held = v || this.pressed;
  }
  consume(): void {
    // Pressed and let go within one step: the release is still owed to the next one.
    this.released = this.pressed && !this.now;
    this.pressed = false;
    this.held = this.now;
  }
}

export class KeyLatch {
  readonly left = new Key();
  readonly right = new Key();
  readonly forward = new Key();
  readonly back = new Key();
  readonly breathe = new Key();

  feed(input: SwimInput): void {
    this.left.feed(input.left);
    this.right.feed(input.right);
    this.forward.feed(input.forward);
    this.back.feed(input.back);
    this.breathe.feed(input.breathe);
  }
  /** Call after each fixed step. */
  consume(): void {
    this.left.consume();
    this.right.consume();
    this.forward.consume();
    this.back.consume();
    this.breathe.consume();
  }
}

interface ArmExtra {
  /** A press waiting for the arm to be ready. */
  armed: boolean;
  /** Seconds held past the hip. */
  over: number;
  rhythm: boolean;
  clash: boolean;
  /** Breath already taken on this stroke. */
  breathed: boolean;
  /** Follow-through delivered, for the stroke event's power. */
  work: number;
}
const armExtra = (): ArmExtra => ({ armed: false, over: 0, rhythm: false, clash: false, breathed: false, work: 0 });

const followCurve = (t: number): number =>
  (T.FOLLOW_START + T.FOLLOW_GAIN * Math.pow(t, T.FOLLOW_POW)) * (1 - smooth(0.93, 1, t));
const FULL_WORK = ((): number => {
  let sum = 0;
  for (let i = 0; i < 200; i++) sum += followCurve((i + 0.5) / 200);
  return (sum / 200) * T.PULL_TIME;
})();

export const recoverTime = (reach: number): number => T.RECOVER_BASE + T.RECOVER_REACH * reach;

/** 0..1 for a forward lean in radians (positive = forward). */
export function diveQuality(lean: number): number {
  const d = (lean - T.IDEAL_LEAN) / 0.5;
  return clamp(1 - (d < 0 ? 1 : 0.75) * d * d, 0, 1);
}

/** 0..1 for the body-centre distance to the wall when the flip starts. */
export function turnQuality(wall: number): number {
  const d = wall - T.TURN_IDEAL;
  return clamp(1 - Math.pow(Math.abs(d) / (d > 0 ? 1.3 : 0.9), 1.5), 0, 1);
}

/** One swimmer's body. The player and the NPCs run exactly this code; only their inputs differ. */
export class Swimmer {
  readonly s: SwimmerState;
  /** Set for the step in which the swimmer touches at the finish: seconds since the gun. */
  touchedAt: number | null = null;
  private readonly arms: Record<Side, ArmExtra> = { left: armExtra(), right: armExtra() };
  private readonly laneCentre: number;
  private length = 0;
  private readonly lengths: number;
  /** Where the current length is measured from, body centre to the wall behind. */
  private lengthFrom = 0;
  private hold = 0;
  private diveQueued = false;
  private falseStarted = false;
  private ropeWait = 0;
  private strokesSincePush = 0;
  private flight = { vy: 0, time: 1, from: 0, to: 0, quality: 0 };
  /** Downward speed left over from the dive. */
  private sink = 0;
  private turn = { quality: 0, time: 1, fromZ: 0, fromY: 0, fromDistance: 0 };

  constructor(
    id: number,
    name: string,
    look: SwimmerLook,
    isPlayer: boolean,
    lane: number,
    private readonly raceDistance: number,
    private readonly emit: (e: SimEvent) => void,
  ) {
    this.laneCentre = laneX(lane);
    this.lengths = Math.round(raceDistance / POOL_LENGTH);
    const arm = (): ArmState => ({ phase: 'ready', t: 0, reach: 0 });
    this.s = {
      id, name, isPlayer, look, lane,
      phase: 'block', phaseTime: 0, turnT: 0,
      x: this.laneCentre, y: BLOCK_HEIGHT + T.STAND, z: T.BLOCK_Z,
      heading: 1, speed: 0, pitch: 0, roll: 0, yaw: 0,
      left: arm(), right: arm(),
      breath: { phase: 'none', side: 'right', t: 0, windowOpen: false },
      stamina: 1, air: 1, combo: 0, distance: 0, finishTime: null, place: 1,
    };
  }

  /** `time` = seconds since the gun at the end of this step, negative before it. */
  step(keys: KeyLatch, time: number): void {
    const s = this.s;
    s.phaseTime += T.STEP;
    this.touchedAt = null;
    switch (s.phase) {
      case 'block': this.onBlock(keys, time); break;
      case 'flight': this.inFlight(keys); break;
      case 'swim': this.swim(keys, time); break;
      case 'turn': this.turning(keys); break;
      case 'finished':
        s.y = approach(s.y, -0.3, T.STEP * 0.4);
        s.pitch = approach(s.pitch, 0, T.STEP);
        s.roll = approach(s.roll, 0, T.STEP);
        s.yaw = approach(s.yaw, 0, T.STEP);
        this.restArms();
        this.tickBreath();
        break;
    }
    s.breath.windowOpen = this.breathWindow() !== null;
  }

  private setPhase(phase: SwimmerState['phase']): void {
    this.s.phase = phase;
    this.s.phaseTime = 0;
  }

  // ---------------------------------------------------------------- start

  private onBlock(keys: KeyLatch, time: number): void {
    const s = this.s;
    if (keys.forward.held !== keys.back.held) {
      s.pitch = approach(s.pitch, keys.forward.held ? -T.LEAN_MAX : T.LEAN_BACK, T.LEAN_RATE * T.STEP);
    } else {
      s.pitch = approach(s.pitch, 0, T.LEAN_RELAX * T.STEP);
    }
    if (keys.left.pressed || keys.right.pressed) {
      if (time >= 0) this.diveQueued = true;
      else if (!this.falseStarted) {
        this.falseStarted = true;
        this.hold = T.FALSE_START_HOLD;
        this.emit({ type: 'falseStart', id: s.id });
      }
    }
    if (this.diveQueued && time >= this.hold) this.launch(time);
  }

  private launch(reaction: number): void {
    const s = this.s;
    const lean = -s.pitch;
    const quality = diveQuality(lean);
    s.speed = T.DIVE_SPEED + T.DIVE_SPEED_QUALITY * quality;
    const vy = 1 - 1.1 * clamp(lean, 0, T.LEAN_MAX);
    const drop = s.y;
    this.flight = {
      vy,
      time: (vy + Math.sqrt(vy * vy + 2 * T.GRAVITY * drop)) / T.GRAVITY,
      from: s.pitch,
      to: -(0.08 + 0.72 * clamp(lean, 0, T.LEAN_MAX)),
      quality,
    };
    this.setPhase('flight');
    this.emit({ type: 'dive', id: s.id, reaction, quality });
  }

  private inFlight(keys: KeyLatch): void {
    const s = this.s;
    const f = this.flight;
    this.queueArms(keys);
    f.vy -= T.GRAVITY * T.STEP;
    s.y += f.vy * T.STEP;
    s.z += s.speed * 0.95 * T.STEP;
    s.pitch = f.from + (f.to - f.from) * smooth(0, 1, s.phaseTime / f.time);
    this.updateDistance();
    if (s.y <= 0) {
      s.y = -0.02;
      this.sink = -f.vy * T.SINK * clamp(-f.from, 0, T.LEAN_MAX);
      s.pitch = f.to;
      this.setPhase('swim');
      this.strokesSincePush = 0;
      this.splash(clamp(1 - 0.55 * f.quality, 0, 1));
    }
  }

  // ---------------------------------------------------------------- swimming

  private swim(keys: KeyLatch, time: number): void {
    const s = this.s;
    // Before anything moves, so a press is judged on the state in which windowOpen was published.
    if (keys.breathe.pressed && s.breath.phase === 'none') this.breathe();
    this.tickBreath();

    if (keys.forward.pressed && this.length < this.lengths - 1 && this.wallAhead() <= T.TURN_ZONE) {
      this.startTurn(turnQuality(this.wallAhead()), false);
      return;
    }

    const thrust = this.stepArm('left', keys) + this.stepArm('right', keys);
    const pulling = s.left.phase === 'pull' || s.right.phase === 'pull';

    // Air and stamina
    const working = (s.left.phase === 'pull' && s.left.t < 1) || (s.right.phase === 'pull' && s.right.t < 1);
    s.air = clamp(s.air - (T.AIR_BASE + (working ? T.AIR_EFFORT : 0)) * T.STEP, 0, 1);
    if (!pulling && s.air > T.LOW_AIR) s.stamina = clamp(s.stamina + T.STAMINA_REST * T.STEP, 0, 1);

    // Pitch
    if (keys.forward.held !== keys.back.held) {
      s.pitch = approach(s.pitch, keys.forward.held ? T.PITCH_DOWN : T.PITCH_UP, T.PITCH_RATE * T.STEP);
    } else {
      s.pitch += (T.TRIM - s.pitch) * T.PITCH_EASE * T.STEP;
    }

    // Speed
    const depth = -s.y;
    const offTrim = s.pitch - T.BEST_PITCH;
    let k = T.DRAG_FORM + T.DRAG_WAVE * (1 - smooth(T.WAVE_TOP, T.WAVE_BOTTOM, depth));
    k *= 1 + T.PITCH_DRAG * offTrim * offTrim;
    if (s.breath.phase === 'gasp') k *= T.GASP_DRAG;
    const side = LANE_WIDTH / 2 - T.LANE_MARGIN;
    let off = s.x - this.laneCentre;
    if (Math.abs(off) >= side - 0.02) k *= T.ROPE_DRAG;
    s.speed = Math.max(0, s.speed + (thrust - k * s.speed * s.speed - T.DRAG_LINEAR) * T.STEP);

    // Depth
    s.y += (s.speed * Math.sin(s.pitch) - this.sink) * T.STEP;
    this.sink *= 1 - T.SINK_DECAY * T.STEP;
    s.y += clamp((-T.FLOAT_DEPTH - s.y) * T.BUOYANCY_GAIN, -T.BUOYANCY, T.BUOYANCY) * T.STEP;
    s.y = clamp(s.y, -POOL_DEPTH + T.FLOOR_CLEARANCE, -0.02);

    // Line. The swimmer's left is +x when heading along +z.
    const aim = clamp(-off * s.heading * T.YAW_CENTRE, -0.06, 0.06);
    s.yaw = clamp(s.yaw + (aim - s.yaw) * T.YAW_EASE * T.STEP, -T.YAW_MAX, T.YAW_MAX);
    s.x += s.heading * s.speed * Math.sin(s.yaw) * T.STEP;
    off = s.x - this.laneCentre;
    this.ropeWait -= T.STEP;
    if (Math.abs(off) >= side) {
      s.x = this.laneCentre + Math.sign(off) * side;
      s.yaw = -Math.sign(off) * s.heading * 0.03;
      if (this.ropeWait <= 0) {
        this.ropeWait = T.ROPE_EVERY;
        s.speed *= T.ROPE_BUMP;
        this.emit({ type: 'rope', id: s.id });
      }
    }

    // Roll towards the pulling arm
    const roll = (a: ArmState): number => (a.phase === 'pull' ? Math.sin(Math.PI * Math.min(a.t, 0.85)) : 0);
    s.roll += (0.55 * (roll(s.left) - roll(s.right)) - s.roll) * 7 * T.STEP;

    // Along the pool
    const vz = s.speed * Math.cos(s.pitch) * Math.cos(s.yaw);
    s.z += s.heading * vz * T.STEP;
    const last = this.length === this.lengths - 1;
    const over = (last ? T.TOUCH_GAP : T.WALL_GAP) - this.wallAhead();
    if (over >= 0) {
      s.z -= s.heading * over;
      if (last) this.finish(time - (vz > 0 ? Math.min(T.STEP, over / vz) : 0));
      else this.startTurn(0, true);
      return;
    }
    this.updateDistance();
  }

  private wallAhead(): number {
    return this.s.heading > 0 ? POOL_LENGTH - this.s.z : this.s.z;
  }

  /**
   * The body centre never travels the full 25 m (the hand or feet meet the wall first), so each
   * length's travel is scaled to 25 m raced.
   */
  private updateDistance(): void {
    const s = this.s;
    const end = POOL_LENGTH - (this.length === this.lengths - 1 ? T.TOUCH_GAP : T.WALL_GAP);
    const at = POOL_LENGTH - this.wallAhead();
    const part = clamp((at - this.lengthFrom) / (end - this.lengthFrom), 0, 1);
    s.distance = Math.max(s.distance, (this.length + part) * POOL_LENGTH);
  }

  private finish(at: number): void {
    const s = this.s;
    s.distance = this.raceDistance;
    this.touchedAt = at;
    s.speed = 0;
    this.setPhase('finished');
    this.restArms();
  }

  // ---------------------------------------------------------------- arms

  private queueArms(keys: KeyLatch): void {
    for (const side of ['left', 'right'] as const) {
      if (keys[side].released) this.arms[side].armed = false;
      if (keys[side].pressed) this.arms[side].armed = true;
    }
  }

  private restArms(): void {
    for (const side of ['left', 'right'] as const) {
      const a = this.s[side];
      if (a.phase === 'pull') { a.phase = 'recover'; a.reach = a.t; a.t = 0; }
      if (a.phase === 'recover') this.recover(a);
      this.arms[side].armed = false;
    }
  }

  private recover(a: ArmState): void {
    a.t += T.STEP / recoverTime(a.reach);
    if (a.t >= 1) { a.phase = 'ready'; a.t = 0; a.reach = 0; }
  }

  /** Advances one arm and returns its thrust, m/s^2. */
  private stepArm(side: Side, keys: KeyLatch): number {
    const s = this.s;
    const a = s[side];
    const x = this.arms[side];
    const other = s[side === 'left' ? 'right' : 'left'];
    const otherX = this.arms[side === 'left' ? 'right' : 'left'];

    if (keys[side].released) {
      if (a.phase === 'pull') this.release(side);
      else x.armed = false;
    }
    if (keys[side].pressed) x.armed = true;

    if (a.phase === 'recover') this.recover(a);
    if (a.phase === 'ready' && x.armed && keys[side].held) {
      const clash = other.phase === 'pull' && other.t < T.RHYTHM_T;
      Object.assign(x, {
        armed: false, over: 0, clash, breathed: false, work: 0,
        rhythm: !clash && (other.phase !== 'ready' || this.strokesSincePush === 0),
      });
      if (clash) {
        s.combo = 0;
        if (other.t < 0.5) otherX.clash = true;
      }
      this.strokesSincePush++;
      a.phase = 'pull'; a.t = 0; a.reach = 0;
      this.emit({ type: 'catch', id: s.id, arm: side });
    }
    if (a.phase !== 'pull') return 0;

    const t = a.t;
    a.t = Math.min(1, t + T.STEP / T.PULL_TIME);
    a.reach = a.t;
    if (t >= 1) { x.over += T.STEP; return 0; }

    const together = other.phase === 'pull' && (x.clash || otherX.clash);
    const fresh = clamp(s.stamina / T.TIRED_BELOW, 0, 1);
    let power = 1 + T.COMBO_BONUS * Math.min(s.combo, T.COMBO_MAX);
    power *= together ? T.CLASH_POWER : 1;
    power *= 1 - (1 - T.ARM_DEEP_POWER) * smooth(T.ARM_TOP, T.ARM_BOTTOM, -s.y);
    power *= T.NO_AIR_POWER + (1 - T.NO_AIR_POWER) * clamp(s.air / T.LOW_AIR, 0, 1);
    if (s.breath.phase === 'choke') power *= T.CHOKE_POWER;

    const flow = T.FOLLOW_FROM_REST + (1 - T.FOLLOW_FROM_REST) * clamp(s.speed / T.FLOW_SPEED, 0, 1);
    const follow = followCurve(t) * power * flow * (T.TIRED_FOLLOW + (1 - T.TIRED_FOLLOW) * fresh);
    const grip = t < T.CATCH_END ? Math.sin((Math.PI * t) / T.CATCH_END) : 0;
    const slip = clamp(1 - s.speed / T.CATCH_SPEED, 0, 1);
    const catching = T.CATCH * grip * slip * power * (T.TIRED_CATCH + (1 - T.TIRED_CATCH) * fresh);

    x.work += follow * T.STEP;
    // Pulling on the left turns the body to the right.
    s.yaw += (side === 'left' ? -1 : 1) * T.YAW_PUSH * (follow / FULL_WORK) * T.STEP;
    return follow + catching;
  }

  private release(side: Side): void {
    const s = this.s;
    const a = s[side];
    const x = this.arms[side];
    let grade: StrokeGrade;
    if (x.clash) grade = 'clash';
    else if (a.t < T.SHORT_REACH) grade = 'short';
    else if (x.over > T.LATE_GRACE) grade = 'late';
    else grade = x.rhythm && a.t >= T.PERFECT_REACH ? 'perfect' : 'good';
    s.combo = grade === 'perfect' || grade === 'good' ? s.combo + 1 : 0;
    const cost = T.STROKE_COST + T.SNATCH_COST * (1 - a.t);
    s.stamina = clamp(s.stamina - cost, 0, 1);
    const power = clamp(x.work / FULL_WORK, 0, 1);
    this.emit({ type: 'stroke', id: s.id, arm: side, grade, power });
    if (power > 0.75 && s.y > -T.BREATH_DEPTH) this.splash(0.08 + 0.12 * power);
    a.phase = 'recover';
    a.reach = a.t;
    a.t = 0;
  }

  // ---------------------------------------------------------------- breathing

  /** The arm and quality a breath would have right now, or null if it wouldn't be clean. */
  private breathWindow(): { side: Side; quality: number } | null {
    const s = this.s;
    if (s.phase !== 'swim' || s.breath.phase !== 'none' || -s.y > T.BREATH_DEPTH) return null;
    let best: { side: Side; quality: number } | null = null;
    for (const side of ['left', 'right'] as const) {
      const a = s[side];
      const x = this.arms[side];
      if (x.breathed || a.phase === 'ready') continue;
      // Position within the window in seconds: the end of the pull, then the start of the recovery.
      const reach = a.phase === 'pull' ? 1 : a.reach;
      const pullPart = Math.max(0, reach - T.BREATH_PULL_T) * T.PULL_TIME;
      const total = pullPart + T.BREATH_RECOVER_T * recoverTime(reach);
      let at: number;
      if (a.phase === 'pull') {
        if (a.t < T.BREATH_PULL_T || x.over > T.BREATH_HIP) continue;
        at = (a.t - T.BREATH_PULL_T) * T.PULL_TIME;
      } else {
        if (a.t > T.BREATH_RECOVER_T) continue;
        at = pullPart + a.t * recoverTime(reach);
      }
      const quality = clamp(1.25 * (1 - Math.abs((2 * at) / total - 1)), 0, 1);
      if (!best || quality > best.quality) best = { side, quality };
    }
    return best;
  }

  private breathe(): void {
    const s = this.s;
    const w = this.breathWindow();
    s.breath.t = 0;
    if (w) {
      this.arms[w.side].breathed = true;
      s.breath.phase = 'gasp';
      s.breath.side = w.side;
      s.air = clamp(s.air + T.BREATH_AIR_MIN + T.BREATH_AIR_QUALITY * w.quality, 0, 1);
      this.emit({ type: 'breath', id: s.id, side: w.side, quality: w.quality });
      return;
    }
    s.breath.phase = 'choke';
    s.air = clamp(s.air - T.CHOKE_AIR, 0, 1);
    s.speed *= T.CHOKE_SPEED;
    s.combo = 0;
    this.emit({ type: 'choke', id: s.id, reason: -s.y > T.BREATH_DEPTH ? 'underwater' : 'timing' });
  }

  private tickBreath(): void {
    const b = this.s.breath;
    if (b.phase === 'none') return;
    b.t += T.STEP / (b.phase === 'gasp' ? T.GASP_TIME : T.CHOKE_TIME);
    if (b.t >= 1) { b.phase = 'none'; b.t = 0; }
  }

  // ---------------------------------------------------------------- turn

  private startTurn(quality: number, open: boolean): void {
    const s = this.s;
    this.turn = {
      quality,
      time: open ? T.OPEN_TURN_TIME : T.TURN_TIME + T.TURN_TIME_BAD * (1 - quality)
        + T.TURN_TIME_FAR * Math.max(0, this.wallAhead() - T.TURN_IDEAL),
      fromZ: s.z, fromY: s.y, fromDistance: s.distance,
    };
    s.turnT = 0;
    this.sink = 0;
    this.setPhase('turn');
    this.restArms();
    this.splash(open ? 0.3 : 0.5);
  }

  /** `heading` stays towards the wall while tumbling and reverses at the push-off. */
  private turning(keys: KeyLatch): void {
    const s = this.s;
    const turn = this.turn;
    this.tickBreath();
    for (const side of ['left', 'right'] as const) if (s[side].phase === 'recover') this.recover(s[side]);
    this.queueArms(keys);
    s.turnT = Math.min(1, s.turnT + T.STEP / turn.time);
    const e = smooth(0, 1, s.turnT);
    const wallZ = s.heading > 0 ? POOL_LENGTH - T.WALL_GAP : T.WALL_GAP;
    s.z = turn.fromZ + (wallZ - turn.fromZ) * smooth(0, 0.6, s.turnT);
    s.y = turn.fromY + (-T.PUSH_DEPTH - turn.fromY) * e;
    s.speed *= 1 - 2.5 * T.STEP;
    s.pitch = approach(s.pitch, 0, 2 * T.STEP);
    s.roll = approach(s.roll, 0, 2 * T.STEP);
    s.yaw = approach(s.yaw, 0, T.STEP);
    s.distance = Math.max(s.distance, turn.fromDistance + ((this.length + 1) * POOL_LENGTH - turn.fromDistance) * e);
    s.air = clamp(s.air - T.AIR_BASE * T.STEP, 0, 1);
    if (s.turnT < 1) return;

    this.length++;
    this.lengthFrom = T.WALL_GAP;
    s.heading = s.heading > 0 ? -1 : 1;
    s.z = wallZ;
    s.speed = T.PUSH_SPEED + T.PUSH_SPEED_QUALITY * turn.quality;
    s.pitch = T.TRIM;
    s.yaw = 0;
    this.strokesSincePush = 0;
    this.setPhase('swim');
    this.emit({ type: 'turn', id: s.id, quality: turn.quality });
  }

  private splash(strength: number): void {
    this.emit({ type: 'splash', id: this.s.id, x: this.s.x, z: this.s.z, strength });
  }
}
