import { LANE_COUNT } from '../types';
import type { IRaceSim, RaceConfig, RaceState, SimEvent, SwimInput, SwimmerState } from '../types';
import { Brain, npcSkill } from './brain';
import { npcField } from './field';
import { Rng } from './rng';
import { KeyLatch, Swimmer } from './swimmer';
import { T } from './tuning';

interface Entry {
  body: Swimmer;
  keys: KeyLatch;
  /** null for the player. */
  brain: Brain | null;
}

/** A swimmer's id is its lane, and `state.swimmers` is in lane order. */
export class RaceSim implements IRaceSim {
  readonly state: RaceState;
  private readonly entries: Entry[] = [];
  private readonly player: Entry;
  private events: SimEvent[] = [];
  private carry = 0;
  private marks = false;
  private readonly countdownFrom: number;
  /** Fixed steps since the gun; a count, so time carries no rounding drift. */
  private ticks = 0;

  constructor(config: RaceConfig) {
    const rng = new Rng(config.seed);
    const playerLane = Math.min(LANE_COUNT - 1, Math.max(0, Math.floor(config.playerLane)));
    const emit = (e: SimEvent): void => { this.events.push(e); };
    const others = LANE_COUNT - 1;
    const field = npcField(others, config.player, rng);
    const ranks = rng.shuffle(Array.from({ length: others }, (_, i) => (i + rng.next()) / others));
    for (let lane = 0, n = 0; lane < LANE_COUNT; lane++) {
      const isPlayer = lane === playerLane;
      const who = isPlayer ? config.player : field[n];
      const body = new Swimmer(lane, who.name, who.look, isPlayer, lane, config.distance, emit);
      const brain = isPlayer
        ? null
        : new Brain(npcSkill(config.difficulty, ranks[n], rng), new Rng(config.seed * 31 + lane + 101));
      if (!isPlayer) n++;
      this.entries.push({ body, keys: new KeyLatch(), brain });
    }
    this.player = this.entries[playerLane];
    this.countdownFrom = rng.range(T.COUNTDOWN_MIN, T.COUNTDOWN_MAX);
    this.state = {
      stage: 'ready',
      countdown: this.countdownFrom,
      time: 0,
      distance: config.distance,
      swimmers: this.entries.map((e) => e.body.s),
      playerId: playerLane,
    };
    this.rank();
  }

  step(dt: number, input: SwimInput): void {
    this.player.keys.feed(input);
    if (!(dt > 0)) return;
    this.carry += Math.min(dt, T.MAX_DT);
    // The epsilon stops 1/60 from sometimes giving one step and sometimes three.
    while (this.carry >= T.STEP - 1e-9) {
      this.carry -= T.STEP;
      this.tick();
    }
  }

  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private tick(): void {
    const st = this.state;
    if (st.stage === 'ready') {
      st.countdown = Math.max(0, st.countdown - T.STEP);
      if (!this.marks && this.countdownFrom - st.countdown >= T.MARKS_AT) {
        this.marks = true;
        this.events.push({ type: 'marks' });
      }
      if (st.countdown <= 0) {
        st.stage = 'racing';
        this.events.push({ type: 'gun' });
      }
    } else {
      st.time = ++this.ticks * T.STEP;
    }

    const time = st.stage === 'ready' ? -1 : st.time;
    for (const e of this.entries) {
      if (e.brain) e.keys.feed(e.brain.decide(st, e.body.s, T.STEP));
      e.body.step(e.keys, time);
      e.keys.consume();
    }
    this.finishers();
    if (st.stage === 'racing') this.callRace();
    this.rank();
  }

  private finishers(): void {
    const touched = this.entries
      // Someone already given an estimated time keeps it.
      .filter((e) => e.body.touchedAt !== null && e.body.s.finishTime === null)
      .sort((a, b) => a.body.touchedAt! - b.body.touchedAt!);
    for (const e of touched) {
      const s = e.body.s;
      const place = 1 + this.state.swimmers.filter((o) => o.finishTime !== null).length;
      s.finishTime = e.body.touchedAt!;
      this.events.push({ type: 'finish', id: s.id, place, time: s.finishTime });
    }
  }

  private callRace(): void {
    const st = this.state;
    const left = st.swimmers.filter((s) => s.finishTime === null);
    const player = this.player.body.s.finishTime;
    if (left.length > 0 && (player === null || st.time < player + T.TIMEOUT)) return;
    for (const s of left) {
      const pace = Math.max(0.8, s.distance / st.time);
      s.finishTime = st.time + (st.distance - s.distance) / pace;
    }
    st.stage = 'done';
  }

  private rank(): void {
    const key = (a: SwimmerState, b: SwimmerState): number => {
      if (a.finishTime !== null || b.finishTime !== null) {
        return (a.finishTime ?? Infinity) - (b.finishTime ?? Infinity) || a.id - b.id;
      }
      return b.distance - a.distance || a.id - b.id;
    };
    [...this.state.swimmers].sort(key).forEach((s, i) => { s.place = i + 1; });
  }
}
