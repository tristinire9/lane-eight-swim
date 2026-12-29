import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../src/types';
import { RaceSim } from '../src/sim/race';
import { Rng } from '../src/sim/rng';
import { atRest, config, drive, keys, me, start } from './helpers';

const fresh = () => {
  const sim = new RaceSim(config({ distance: 100 }));
  atRest(sim);
  return sim;
};
const mine = (ev: SimEvent[]) => ev.filter((e) => (e.type === 'breath' || e.type === 'choke') && e.id === 3);

/** One left stroke of `hold`, with a breath press at `at` seconds. */
function breatheAt(at: number, hold = 0.68) {
  const sim = fresh();
  let before = 0;
  const ev = drive(sim, (t) => {
    if (t < at) before = me(sim.state).air;
    return keys({ left: t < hold, breathe: t >= at && t < at + 0.1 });
  }, at + 0.05);
  return { ev: mine(ev), before, s: me(sim.state) };
}

describe('breathing', () => {
  it('is clean at the end of a stroke, to that side, and refills air', () => {
    const { ev, before, s } = breatheAt(0.65);
    expect(ev).toMatchObject([{ type: 'breath', side: 'left' }]);
    expect(s.air).toBeGreaterThan(Math.min(0.99, before + 0.2));
    expect(s.breath.phase).toBe('gasp');
  });
  it('is better in the middle of the window than at its edge', () => {
    const q = (at: number) => { const e = breatheAt(at).ev[0]; return e.type === 'breath' ? e.quality : -1; };
    expect(q(0.65)).toBeGreaterThan(q(0.46) + 0.3);
  });
  it('chokes when mistimed or with no stroke at all', () => {
    for (const [at, hold] of [[0.1, 0.68], [0.3, 0]] as const) {
      const { ev, before, s } = breatheAt(at, hold);
      expect(ev).toMatchObject([{ type: 'choke', reason: 'timing' }]);
      expect(s.air).toBeLessThan(before);
      expect(s.combo).toBe(0);
    }
  });
  it('chokes underwater', () => {
    const sim = new RaceSim(config());
    start(sim, 0.9);
    drive(sim, () => (me(sim.state).y < -0.6 ? null : keys({ forward: true })), 3);
    expect(me(sim.state).y).toBeLessThan(-0.55);
    expect(mine(drive(sim, (t) => keys({ breathe: t === 0 }), 0.05))).toMatchObject([{ type: 'choke', reason: 'underwater' }]);
  });
  it('gives one breath per press and per stroke', () => {
    const sim = fresh();
    expect(mine(drive(sim, (t) => keys({ left: t < 0.68, breathe: t > 0.6 }), 3))).toHaveLength(1);
  });
  it('windowOpen tells the truth, whatever is being pressed', () => {
    const rng = new Rng(5);
    const sim = new RaceSim(config({ distance: 100 }));
    start(sim);
    let input = keys();
    let clean = 0, bad = 0;
    drive(sim, () => {
      const s = me(sim.state);
      if (s.phase === 'finished') return null;
      if (rng.next() < 0.03) input = keys({ left: rng.next() < 0.5, right: rng.next() < 0.5, back: rng.next() < 0.3, forward: rng.next() < 0.1 });
      const open = s.breath.windowOpen;
      const busy = s.breath.phase !== 'none' || s.phase !== 'swim';
      const press = !input.breathe && rng.next() < 0.05;
      input = { ...input, breathe: press };
      if (press) {
        sim.drainEvents();
        sim.step(1 / 120, input);
        const got = mine(sim.drainEvents()).map((e) => e.type);
        expect(got).toEqual(open ? ['breath'] : busy ? [] : ['choke']);
        if (open) clean++; else bad++;
        input = { ...input, breathe: false };
      }
      return input;
    }, 30);
    expect(clean).toBeGreaterThan(5);
    expect(bad).toBeGreaterThan(5);
  }, 20000);
  it('running out of air slows you but never stops the race', () => {
    const sim = fresh();
    me(sim.state).air = 0;
    const d = me(sim.state).distance;
    drive(sim, (t) => keys({ left: t % 1.4 < 0.68, right: (t + 0.7) % 1.4 < 0.68 }), 5);
    expect(me(sim.state).distance - d).toBeGreaterThan(4);
  });
});
