import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../src/types';
import { RaceSim } from '../src/sim/race';
import { config, drive, keys, me, start } from './helpers';

const dive = (ev: SimEvent[]) => ev.find((e): e is Extract<SimEvent, { type: 'dive' }> => e.type === 'dive' && e.id === 3);

describe('start', () => {
  it('calls marks, then the gun after 3 to 4.5 s, varying by seed', () => {
    const delays = [1, 2, 3, 4].map((seed) => {
      const sim = new RaceSim(config({ seed }));
      let t = 0;
      const ev = drive(sim, (now) => { t = now; return sim.state.stage === 'racing' ? null : keys(); }, 6);
      expect(ev.map((e) => e.type)).toEqual(['marks', 'gun']);
      return t;
    });
    for (const d of delays) { expect(d).toBeGreaterThan(2.9); expect(d).toBeLessThan(4.6); }
    expect(new Set(delays).size).toBeGreaterThan(1);
  });
  it('leaves an idle player on the block', () => {
    const sim = new RaceSim(config());
    drive(sim, () => keys(), 12);
    expect(me(sim.state).phase).toBe('block');
    expect(me(sim.state).distance).toBe(0);
  });
  it('penalises a false start once and still lets the swimmer go', () => {
    const sim = new RaceSim(config());
    const ev = drive(sim, (t) => {
      if (me(sim.state).phase !== 'block') return null;
      return keys({ left: (t > 1 && t < 1.2) || (t > 1.5 && t < 1.6) || (sim.state.stage === 'racing' && sim.state.time > 0.2) });
    }, 10);
    expect(ev.filter((e) => e.type === 'falseStart')).toMatchObject([{ id: 3 }]);
    expect(dive(ev)!.reaction).toBeCloseTo(1, 1);
  });
  it('rewards a moderate lean', () => {
    const at = (lean: number) => {
      const sim = new RaceSim(config());
      const quality = dive(start(sim, lean))!.quality;
      const speed = me(sim.state).speed;
      let deepest = 0;
      const from = sim.state.time;
      drive(sim, () => { deepest = Math.min(deepest, me(sim.state).y); return sim.state.time > from + 2.5 ? null : keys(); });
      return { quality, speed, deepest, distance: me(sim.state).distance };
    };
    const flop = at(0), ideal = at(0.5), steep = at(1.04);
    expect(ideal.quality).toBeGreaterThan(0.95);
    expect(flop.quality).toBeLessThan(0.1);
    expect(steep.quality).toBeLessThan(0.4);
    expect(ideal.speed).toBeGreaterThan(4);
    expect(ideal.distance).toBeGreaterThan(flop.distance + 1);
    expect(ideal.distance).toBeGreaterThan(steep.distance + 0.5);
    expect(steep.deepest).toBeLessThan(ideal.deepest - 0.2);
  });
  it('steers depth with pitch', () => {
    const run = (forward: boolean) => {
      const sim = new RaceSim(config());
      start(sim);
      drive(sim, () => keys({ forward, back: !forward }), 0.8);
      return me(sim.state);
    };
    const down = run(true), up = run(false);
    expect(down.y).toBeLessThan(up.y - 0.5);
    expect(down.pitch).toBeLessThan(0);
    expect(up.pitch).toBeGreaterThan(0);
  });
});
