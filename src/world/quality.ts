/** Watches real frame times and gives up resolution, then extras, when the machine can't keep up. */
export class QualityGovernor {
  /** Multiplier on the requested pixel ratio. */
  scale = 1;
  /** 0 = everything, 1 = no shadows. */
  level = 0;
  enabled = true;
  private last = 0;
  private sum = 0;
  private n = 0;
  private slow = 0;
  private warmup = 60;
  private good = 0;
  /** A slow spell may just have been another program, so resolution gets a couple of ways back. */
  private retries = 2;

  /** Call once per rendered frame; true when something changed. */
  tick(now: number): boolean {
    const ms = now - this.last;
    this.last = now;
    // Tab switches and loading hitches say nothing about the GPU.
    if (!this.enabled || ms > 200 || ms <= 0) return false;
    if (this.warmup > 0) { this.warmup--; return false; }
    this.sum += ms;
    if (++this.n < 45) return false;
    const mean = this.sum / this.n;
    this.sum = this.n = 0;
    this.slow = mean > 19.5 ? this.slow + 1 : 0;
    this.good = mean < 17.4 ? this.good + 1 : 0;
    if (this.good > 20 && this.scale < 1 && this.level === 0 && this.retries > 0) {
      this.retries--;
      this.good = 0;
      this.scale = Math.min(1, this.scale / 0.8);
      return true;
    }
    if (this.slow < 2) return false;
    this.slow = 0;
    if (this.scale > 0.56) this.scale = Math.max(0.55, this.scale * (mean > 30 ? 0.75 : 0.87));
    else if (this.level < 1) this.level++;
    else return false;
    return true;
  }

  restart(): void { this.warmup = 45; this.sum = this.n = this.slow = 0; }
}
