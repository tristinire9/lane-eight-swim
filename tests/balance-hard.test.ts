import { expect, it } from 'vitest';
import { stats } from './helpers';

it('hard: winnable with near-perfect swimming, not without', () => {
  const good = stats('good', 50, 'hard', 20);
  expect(good.wins).toBeGreaterThan(0.05);
  expect(good.wins).toBeLessThan(0.8);
  expect(good.time).toBeGreaterThan(23.5);
  expect(good.time).toBeLessThan(27);
  expect(stats('average', 50, 'hard', 4).wins).toBe(0);
}, 60000);
