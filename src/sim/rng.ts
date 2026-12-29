/** Small seeded generator (mulberry32) so a race replays identically from its seed. */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = (Math.imul(Math.floor(seed) | 0, 0x9e3779b1) ^ 0x5bf03635) >>> 0;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  /** Roughly normal, never beyond about 2.4 standard deviations. */
  gauss(sd: number): number {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732 * sd * 0.7;
  }
  shuffle<T>(items: readonly T[]): T[] {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}
