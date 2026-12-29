import { expect, it } from 'vitest';
import { stats } from './helpers';

it('easy: a beginner wins about half the time', () => {
  const s = stats('average', 50, 'easy', 24);
  expect(s.wins).toBeGreaterThan(0.25);
  expect(s.wins).toBeLessThan(0.8);
  expect(s.time).toBeGreaterThan(27);
  expect(s.time).toBeLessThan(34);
  expect(s.spread).toBeGreaterThan(2);
}, 60000);
