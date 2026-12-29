/** Shared look of the hall: sunlit timber, deep navy, coral and sunflower accents. */
export const PALETTE = {
  navy: '#10244f',
  navyDeep: '#0a1737',
  coral: '#ff5a48',
  sun: '#ffc23d',
  aqua: '#25c2d6',
  white: '#f6f3ec',
  deck: '#d9d4c8',
  timber: '#c98a50',
  timberDark: '#8a5730',
} as const;

/** Distance from the pool centre line to the side walls (a little outside the outer ropes). */
export const POOL_HALF_WIDTH = 9.3;
/** Height of the pool deck above the water. */
export const DECK_Y = 0.12;
/** Inner extents of the hall. */
export const HALL = { halfWidth: 27, minZ: -13, maxZ: 38, eaves: 9.5, apex: 16 } as const;

/** Roof height at x: a shallow parabolic vault. */
export const roofY = (x: number): number =>
  HALL.eaves + (HALL.apex - HALL.eaves) * (1 - (x / HALL.halfWidth) ** 2);
