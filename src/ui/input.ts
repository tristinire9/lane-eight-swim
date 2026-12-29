import type { SwimInput } from '../types';

export type Action = keyof SwimInput;

const KEYS: Record<string, Action> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  Space: 'breathe',
};
/** A tap counts as held for at least this long, so a fixed-step simulation always gets a step in. */
const MIN_TAP_MS = 24;
const ACTIONS: readonly Action[] = ['left', 'right', 'forward', 'back', 'breathe'];

export const isTyping = (t: EventTarget | null): boolean =>
  t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && !/^(radio|checkbox|range|color|button)$/.test(t.type));

/** Held controls from keyboard and touch pads. Several sources can hold one action at once. */
export class Controls {
  /** Live view: read it whenever, it never needs fetching again. */
  readonly input: SwimInput;
  private held = new Map<Action, Set<string>>(ACTIONS.map((a) => [a, new Set()]));
  /** Pressed, and not yet seen by the game for long enough. */
  private latch = new Map<Action, { at: number; read: boolean }>();
  private _enabled = false;
  onChange: (action: Action, down: boolean) => void = () => {};
  onKeyboard: () => void = () => {};

  constructor() {
    const read = (a: Action): boolean => {
      const l = this.latch.get(a);
      if (l) l.read = true;
      return l !== undefined || this.held.get(a)!.size > 0;
    };
    this.input = {
      get left() { return read('left'); },
      get right() { return read('right'); },
      get forward() { return read('forward'); },
      get back() { return read('back'); },
      get breathe() { return read('breathe'); },
    };
    addEventListener('keydown', (e) => {
      const a = KEYS[e.code];
      if (!a || !this._enabled || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault(); // no page scroll, no pressing whichever button has focus
      if (e.repeat) return;
      this.onKeyboard();
      this.press(a, e.code);
    });
    addEventListener('keyup', (e) => {
      const a = KEYS[e.code];
      if (!a) return;
      if (this._enabled && !isTyping(e.target)) e.preventDefault();
      this.release(a, e.code);
    });
    addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
  }

  set enabled(on: boolean) {
    this._enabled = on;
    if (!on) this.clear();
  }

  press(a: Action, source: string): void {
    if (!this._enabled) return;
    const set = this.held.get(a)!;
    const first = set.size === 0;
    set.add(source);
    if (!first) return;
    this.latch.set(a, { at: performance.now(), read: false });
    this.onChange(a, true);
  }

  release(a: Action, source: string): void {
    const set = this.held.get(a)!;
    if (set.delete(source) && set.size === 0) this.onChange(a, false);
  }

  clear(): void {
    this.latch.clear();
    for (const a of ACTIONS) {
      const set = this.held.get(a)!;
      if (set.size) {
        set.clear();
        this.onChange(a, false);
      }
    }
  }

  /** Once a frame: lets go of taps the game has seen. */
  frame(): void {
    if (!this.latch.size) return;
    const now = performance.now();
    for (const [a, l] of this.latch) if (l.read && now - l.at >= MIN_TAP_MS) this.latch.delete(a);
  }

  /** Makes an element a hold-to-press pad. Each finger is captured by the pad it landed on. */
  bindPad(el: HTMLElement, a: Action): void {
    const end = (e: PointerEvent): void => this.release(a, `p${e.pointerId}`);
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer has already gone */
      }
      this.press(a, `p${e.pointerId}`);
    });
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS starts selection and its magnifier from touchstart, whatever pointer events say.
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  }
}
