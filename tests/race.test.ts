import { describe, expect, it } from 'vitest';
import { LANE_COUNT, LANE_WIDTH, POOL_DEPTH, POOL_LENGTH, laneX } from '../src/types';
import type { Difficulty, RaceDistance } from '../src/types';
import { RaceSim } from '../src/sim/race';
import { Rng } from '../src/sim/rng';
import { botRace, config, keys, me } from './helpers';

const numbers = (o: unknown): number[] =>
  typeof o === 'number' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(numbers) : [];

function check(sim: RaceSim) {
  const places = new Set<number>();
  for (const s of sim.state.swimmers) {
    for (const n of numbers(s)) if (!Number.isFinite(n)) throw new Error(`${s.name}: ${JSON.stringify(s)}`);
    const ok = Math.abs(s.x - laneX(s.lane)) < LANE_WIDTH / 2 - 0.3 && s.z >= -0.5 && s.z <= POOL_LENGTH
      && s.y > -POOL_DEPTH && s.y < 3 && s.air >= 0 && s.air <= 1 && s.stamina >= 0 && s.stamina <= 1
      && s.distance >= 0 && s.distance <= sim.state.distance && s.left.t >= 0 && s.left.t <= 1;
    if (!ok) throw new Error(`out of bounds: ${JSON.stringify(s)}`);
    places.add(s.place);
  }
  expect(places.size).toBe(LANE_COUNT);
}

describe('whole races', () => {
  for (const distance of [25, 50, 100] as RaceDistance[]) {
    for (const difficulty of ['easy', 'medium', 'hard'] as Difficulty[]) {
      it(`${distance} m ${difficulty} finishes`, () => {
        let n = 0;
        const last = new Map<number, number>();
        const { sim, events } = botRace('average', { distance, difficulty, seed: distance }, 1 / 60, (s) => {
          for (const w of s.state.swimmers) {
            if (w.distance < (last.get(w.id) ?? 0)) throw new Error('distance went back');
            last.set(w.id, w.distance);
          }
          if (n++ % 6 === 0) check(s);
        });
        expect(sim.state.stage).toBe('done');
        const byPlace = [...sim.state.swimmers].sort((a, b) => a.place - b.place).map((s) => s.finishTime!);
        expect(byPlace).toEqual([...byPlace].sort((a, b) => a - b));
        for (const e of events) if (e.type === 'finish') {
          const s = sim.state.swimmers.find((w) => w.id === e.id)!;
          expect([e.place, e.time]).toEqual([s.place, s.finishTime]);
        }
      });
    }
  }

  it('survives random key mashing', () => {
    const rng = new Rng(9);
    const sim = new RaceSim(config({ distance: 100, playerLane: 0 }));
    let input = keys();
    for (let i = 0; i < 6000 && sim.state.stage !== 'done'; i++) {
      if (rng.next() < 0.2) {
        input = keys({ left: rng.next() < 0.5, right: rng.next() < 0.5, forward: rng.next() < 0.5, back: rng.next() < 0.3, breathe: rng.next() < 0.3 });
      }
      sim.step(rng.range(0.001, 0.04), input);
      if (i % 5 === 0) check(sim);
    }
    expect(me(sim.state).distance).toBeGreaterThan(5);
  });

  it('carries on without a player who never dives', () => {
    const sim = new RaceSim(config({ distance: 25 }));
    for (let i = 0; i < 60 * 40; i++) sim.step(1 / 60, keys());
    expect(sim.state.stage).toBe('racing');
    expect(sim.state.swimmers.filter((s) => s.finishTime !== null)).toHaveLength(7);
  });

  it('is deterministic, and different for another seed', () => {
    const run = (seed: number) => { const r = botRace('average', { seed }); return JSON.stringify([r.sim.state, r.events]); };
    expect(run(4)).toBe(run(4));
    expect(run(4)).not.toBe(run(5));
  });

  it('hardly depends on the frame rate', () => {
    // NPCs don't see the frame rate at all; the player's inputs are only sampled at it.
    const times = [1 / 240, 1 / 144, 1 / 60, 1 / 30].map((dt) => botRace('good', { seed: 2 }, dt));
    const npc = times.map((r) => r.sim.state.swimmers.filter((s) => !s.isPlayer && s.finishTime! < 26).map((s) => s.finishTime));
    for (const n of npc) expect(n).toEqual(npc[0]);
    const mine = times.map((r) => r.player.finishTime!);
    expect(Math.max(...mine) - Math.min(...mine)).toBeLessThan(1.2);
  });

  it('casts a varied field', () => {
    const looks = new RaceSim(config()).state.swimmers.filter((s) => !s.isPlayer);
    expect(new Set(looks.map((s) => s.name)).size).toBe(7);
    expect(new Set(looks.map((s) => s.look.suitColor)).size).toBe(7);
    expect(new Set(looks.map((s) => s.look.hairStyle)).size).toBe(6);
    expect(new Set(looks.map((s) => s.look.suitStyle)).size).toBe(4);
  });
});
