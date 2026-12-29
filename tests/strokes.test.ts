import { describe, expect, it } from 'vitest';
import { LANE_WIDTH, laneX } from '../src/types';
import type { SimEvent } from '../src/types';
import { RaceSim } from '../src/sim/race';
import { alternate, atRest, botRace, config, drive, keys, me } from './helpers';

const fresh = () => {
  const sim = new RaceSim(config({ distance: 100 }));
  atRest(sim);
  return sim;
};
const grades = (ev: SimEvent[], id: number) => ev.flatMap((e) => (e.type === 'stroke' && e.id === id ? [e.grade] : []));

describe('hold or tap', () => {
  it('long strokes beat tapping over 50 m', () => {
    const long = botRace('good').player.finishTime!;
    const taps = botRace('tapper').player.finishTime!;
    expect(long).toBeLessThan(taps - 3);
  });
  it('tapping gets going quicker from rest, long strokes have the higher top speed', () => {
    const run = (hold: number, gap: number) => {
      const sim = fresh();
      const from = me(sim.state).distance;
      let early = 0, top = 0;
      drive(sim, (t) => {
        if (t <= 0.75) early = me(sim.state).distance - from;
        top = Math.max(top, me(sim.state).speed);
        return alternate(hold, gap)(t);
      }, 5);
      return { early, top };
    };
    const tap = run(0.24, 0.05);
    const long = run(0.68, 0.02);
    expect(tap.early).toBeGreaterThan(long.early + 0.01);
    expect(long.top).toBeGreaterThan(tap.top + 0.3);
  });
  it('tapping burns more stamina per metre', () => {
    const burn = (hold: number, gap: number) => {
      const sim = fresh();
      const d = me(sim.state).distance;
      drive(sim, alternate(hold, gap), 5);
      return (1 - me(sim.state).stamina) / (me(sim.state).distance - d);
    };
    expect(burn(0.24, 0.05)).toBeGreaterThan(2 * burn(0.68, 0.02));
  });
});

describe('rhythm', () => {
  it('alternating beats both arms together', () => {
    const run = (f: (t: number) => ReturnType<typeof keys>) => {
      const sim = fresh();
      const d = me(sim.state).distance;
      const ev = drive(sim, f, 7);
      return { d: me(sim.state).distance - d, grades: grades(ev, 3) };
    };
    const alt = run(alternate(0.68, 0.02));
    const both = run((t) => { const h = t % 1.3 < 0.68; return keys({ left: h, right: h }); });
    expect(alt.d).toBeGreaterThan(both.d * 1.15);
    expect(new Set(both.grades)).toEqual(new Set(['clash']));
    expect(alt.grades.slice(1)).toEqual(alt.grades.slice(1).map(() => 'perfect'));
  });
  it('grades short and late strokes', () => {
    const once = (hold: number) => {
      const sim = fresh();
      return grades(drive(sim, (t) => keys({ left: t < hold }), hold + 0.2), 3);
    };
    expect(once(0.2)).toEqual(['short']);
    expect(once(1.1)).toEqual(['late']);
  });
  it('one arm only drifts to the rope and is held in the lane', () => {
    for (const arm of ['left', 'right'] as const) {
      const sim = fresh();
      const ev = drive(sim, (t) => {
        expect(Math.abs(me(sim.state).x - laneX(3))).toBeLessThan(LANE_WIDTH / 2);
        return keys({ [arm]: t % 1.3 < 0.68 });
      }, 10);
      const ropes = ev.filter((e) => e.type === 'rope' && e.id === 3).length;
      expect(ropes).toBeGreaterThan(0);
      expect(ropes).toBeLessThan(14);
      // Pulling left turns the swimmer right, which is -x going out.
      expect(Math.sign(me(sim.state).x - laneX(3))).toBe(arm === 'left' ? -1 : 1);
    }
  });
  it('buffers a press made during the recovery', () => {
    const sim = fresh();
    const ev = drive(sim, (t) => keys({ left: t < 0.68 || t > 0.75 }), 1.5);
    expect(ev.filter((e) => e.type === 'catch' && e.id === 3)).toHaveLength(2);
  });
  it('catches a tap shorter than a fixed step', () => {
    const sim = fresh();
    sim.step(0.001, keys({ left: true }));
    sim.step(0.001, keys());
    sim.step(0.05, keys());
    const mine = sim.drainEvents().filter((e) => 'id' in e && e.id === 3);
    expect(mine.map((e) => e.type)).toEqual(['catch', 'stroke']);
  });
});
