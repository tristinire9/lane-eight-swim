import { expect, it } from 'vitest';
import { POOL_LENGTH } from '../src/types';
import type { SimEvent } from '../src/types';
import { RaceSim } from '../src/sim/race';
import { alternate, config, drive, keys, me, start } from './helpers';

/** Swims to the wall and taps W at `at` metres from it (null: never). */
function turn(at: number | null) {
  const sim = new RaceSim(config());
  start(sim);
  let turnStarted = 0;
  let best = 0;
  const ev = drive(sim, (t) => {
    const s = me(sim.state);
    s.air = 1;
    if (s.phase === 'turn' && !turnStarted) turnStarted = sim.state.time;
    expect(s.distance).toBeGreaterThanOrEqual(best);
    best = s.distance;
    if (s.heading < 0 && s.distance > 32) return null;
    return { ...alternate(0.68, 0.02)(t), forward: at !== null && s.phase === 'swim' && s.heading > 0 && POOL_LENGTH - s.z <= at };
  });
  const e = ev.find((x): x is Extract<SimEvent, { type: 'turn' }> => x.type === 'turn' && x.id === 3)!;
  return { quality: e.quality, to32: sim.state.time, heading: me(sim.state).heading };
}

it('judges the flip by its distance from the wall', () => {
  const good = turn(0.92), early = turn(1.9), late = turn(0.62), none = turn(null);
  expect(good.quality).toBeGreaterThan(0.95);
  expect(good.quality).toBeGreaterThan(late.quality);
  expect(late.quality).toBeGreaterThan(early.quality);
  expect(none.quality).toBe(0);
  expect(good.to32).toBeLessThan(early.to32 - 0.3);
  expect(good.to32).toBeLessThan(none.to32 - 1);
  expect(good.heading).toBe(-1);
});

it('needs a fresh press of W, and only near the wall', () => {
  const sim = new RaceSim(config());
  start(sim);
  const ev = drive(sim, (t) => (me(sim.state).heading < 0 ? null
    : { ...alternate(0.68, 0.02)(t), forward: me(sim.state).z > 21 }), 60);
  expect(ev.filter((e) => e.type === 'turn' && e.id === 3)).toMatchObject([{ quality: 0 }]);
  expect(keys().forward).toBe(false);
});
