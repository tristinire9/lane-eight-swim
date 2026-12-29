import { expect, it } from 'vitest';
import { stats } from './helpers';

it('medium: between the two', () => {
  const [easy, medium, hard] = (['easy', 'medium', 'hard'] as const).map((d) => stats('average', 50, d, 7));
  expect(easy.best).toBeGreaterThan(medium.best + 0.8);
  expect(medium.best).toBeGreaterThan(hard.best + 0.8);
  expect(easy.place).toBeLessThan(medium.place);
  expect(medium.place).toBeLessThan(hard.place);
}, 60000);
