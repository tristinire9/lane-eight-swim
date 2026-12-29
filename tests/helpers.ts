import type { Difficulty, PlayerProfile, RaceConfig, RaceDistance, RaceState, SimEvent, SwimInput } from '../src/types';
import { ScriptedPlayer } from '../src/sim/bot';
import type { BotSkill } from '../src/sim/bot';
import { RaceSim } from '../src/sim/race';

export const profile: PlayerProfile = {
  name: 'Tester',
  look: {
    skin: '#c68a5e', hairStyle: 'cap', hairColor: '#ffffff', suitStyle: 'jammers', suitPattern: 'plain',
    suitColor: '#1d4ed8', suitAccent: '#ffffff', goggles: true, goggleColor: '#111111', height: 1, build: 1,
  },
};
export const config = (over: Partial<RaceConfig> = {}): RaceConfig => ({
  distance: 50, difficulty: 'medium', player: profile, playerLane: 3, seed: 1, ...over,
});
export const keys = (over: Partial<SwimInput> = {}): SwimInput => ({
  left: false, right: false, forward: false, back: false, breathe: false, ...over,
});
export const me = (st: RaceState) => st.swimmers.find((s) => s.id === st.playerId)!;

export function botRace(skill: BotSkill, over: Partial<RaceConfig> = {}, dt = 1 / 60,
  watch?: (sim: RaceSim, events: SimEvent[]) => void) {
  const cfg = config(over);
  const sim = new RaceSim(cfg);
  const bot = new ScriptedPlayer(skill, cfg.seed);
  const events: SimEvent[] = [];
  for (let t = 0; t < 200 && sim.state.stage !== 'done'; t += dt) {
    sim.step(dt, bot.next(sim.state, dt));
    const e = sim.drainEvents();
    events.push(...e);
    watch?.(sim, e);
  }
  return { sim, events, player: me(sim.state) };
}

/** Steps with input from `f` until it returns null, or `max` seconds pass. */
export function drive(sim: RaceSim, f: (t: number, sim: RaceSim) => SwimInput | null, max = 60, dt = 1 / 120): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i * dt < max; i++) {
    const input = f(i * dt, sim);
    if (!input) break;
    sim.step(dt, input);
    events.push(...sim.drainEvents());
  }
  return events;
}

/** Runs to the gun, leaning to `lean`, then dives. Returns on the first step in the water. */
export function start(sim: RaceSim, lean = 0.5): SimEvent[] {
  let pulse = false;
  return drive(sim, () => {
    const s = me(sim.state);
    if (s.phase === 'swim') return null;
    if (s.phase === 'block' && sim.state.stage === 'racing') pulse = !pulse;
    else pulse = false;
    return keys({ left: pulse, forward: -s.pitch < lean - 0.005, back: -s.pitch > lean + 0.02 });
  });
}

/** Dives, then glides until almost stopped at the surface. */
export function atRest(sim: RaceSim): void {
  start(sim);
  drive(sim, () => (me(sim.state).speed < 0.25 ? null : keys()));
}

export function stats(skill: BotSkill, distance: RaceDistance, difficulty: Difficulty, races: number) {
  const times: number[] = [];
  let wins = 0, place = 0, spread = 0;
  const field: number[] = [];
  for (let seed = 1; seed <= races; seed++) {
    const { sim, player } = botRace(skill, { distance, difficulty, seed });
    times.push(player.finishTime!);
    if (player.place === 1) wins++;
    place += player.place / races;
    const f = sim.state.swimmers.filter((s) => !s.isPlayer).map((s) => s.finishTime!).sort((a, b) => a - b);
    field.push(f[0]);
    spread += (f[6] - f[0]) / races;
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return { time: mean(times), min: Math.min(...times), max: Math.max(...times), wins: wins / races, place, best: mean(field), spread };
}

/** Alternates arms forever: hold, then a gap before the other arm. */
export const alternate = (hold: number, gap: number) => (t: number): SwimInput => {
  const p = hold + gap;
  const c = t % (2 * p);
  return keys({ left: c < hold, right: c >= p && c < p + hold });
};
