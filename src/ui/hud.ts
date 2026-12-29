import { LANE_COUNT, POOL_DEPTH, POOL_LENGTH, type ArmState, type RaceState, type SimEvent, type StrokeGrade, type SwimmerState } from '../types';
import { Bound, clock, h, keyText, ordinal, svg } from './dom';
import type { Controls } from './input';

/**
 * Where the marks sit on the stroke meters. These describe the simulation's rules (src/sim/tuning.ts:
 * SHORT_REACH, PERFECT_REACH, RHYTHM_T, LATE_GRACE, TURN_IDEAL), so change them together.
 * turnCue is a little before the ideal distance, to leave time to react.
 */
const MARKS = { good: 0.45, perfect: 0.82, catchOther: 0.72, lateAfter: 0.15, turnCue: 1.5 };

const GRADES: Record<StrokeGrade, string> = { perfect: 'Perfect', good: 'Good', short: 'Short', late: 'Late', clash: 'Clash' };
type Arm = 'left' | 'right';
const other = (a: Arm): Arm => (a === 'left' ? 'right' : 'left');

export interface RaceStats {
  strokes: number;
  perfect: number;
  good: number;
  breaths: number;
  chokes: number;
  reaction: number | null;
  falseStart: boolean;
  turns: number[];
  bestCombo: number;
}
export const newStats = (): RaceStats => ({ strokes: 0, perfect: 0, good: 0, breaths: 0, chokes: 0, reaction: null, falseStart: false, turns: [], bestCombo: 0 });

/** One arm's half of the stroke display. Fills from the outside in, so both ends meet at the breathing lamp. */
class ArmMeter {
  readonly el: HTMLElement;
  private readonly box: Bound;
  private readonly fill: Bound;
  private readonly word: Bound;
  private readonly pop: Bound;
  private flip = false;
  private popLeft = 0;
  private over = 0;

  constructor(readonly arm: Arm, private readonly key: string) {
    const fill = h('div', { class: 'fill' });
    const word = h('span', { class: 'arm-word' });
    const pop = h('span', { class: 'pop' });
    this.el = h('div', {},
      pop,
      h('div', { class: 'arm-row' },
        h('kbd', { class: 'cap' }, key),
        h('div', { class: 'track' },
          h('div', { class: 'zone zone-good', style: `--from:${MARKS.good}` }),
          h('div', { class: 'zone zone-perfect', style: `--from:${MARKS.perfect}` }),
          fill, word)));
    this.box = new Bound(this.el);
    this.fill = new Bound(fill);
    this.word = new Bound(word);
    this.pop = new Bound(pop);
  }

  grade(g: StrokeGrade): void {
    this.flip = !this.flip;
    this.popLeft = 0.75;
    this.pop.setText(GRADES[g]);
    this.pop.setClass(`pop pop-${g} ${this.flip ? 'pop-a' : 'pop-b'}`);
  }

  clear(): void {
    this.popLeft = this.over = 0;
    this.pop.setClass('pop');
    this.pop.setText('');
  }

  update(a: ArmState, cue: boolean, swimming: boolean, dt: number): void {
    if (this.popLeft > 0 && (this.popLeft -= dt) <= 0) this.pop.setClass('pop');
    this.over = a.phase === 'pull' && a.t >= 1 ? this.over + dt : 0;
    const at = a.phase === 'pull' ? a.t : a.phase === 'recover' ? a.reach * (1 - a.t) : 0;
    const sign = this.arm === 'left' ? 1 : -1;
    this.fill.setTransform(`translateX(${((at - 1) * 100 * sign).toFixed(1)}%)`);
    let state = a.phase as string;
    let word = '';
    if (a.phase === 'pull') {
      if (this.over > MARKS.lateAfter) [state, word] = ['pull late', 'Let go'];
      else if (a.t >= MARKS.perfect) [state, word] = ['pull prime', 'Release'];
      else word = 'Pull';
    } else if (a.phase === 'recover') word = 'Recover';
    else if (cue && swimming) [state, word] = ['ready cue', `Catch ${this.key}`.trim()];
    this.word.setText(word);
    this.box.setClass(`arm arm-${this.arm} ${state}`);
  }
}

const HINTS = {
  start: { key: 'Hold [W] to lean. Wait for the beep, then hit [A] or [D].', touch: 'Hold Dive to lean. Wait for the beep, then hit either arm.' },
  rise: { key: 'You are under. Hold [S] to come up.', touch: 'You are under. Hold Rise to come up.' },
  pull: { key: 'Hold [A] or [D] for the whole pull. Let go in the yellow.', touch: 'Hold an arm pad for the whole pull. Let go in the yellow.' },
  rhythm: { key: 'One arm at a time: catch with [D] as [A] finishes.', touch: 'One arm at a time: catch as the other one finishes.' },
  breathe: { key: 'Press [Space] when the middle lamp lights up.', touch: 'Tap Breathe when the middle lamp lights up.' },
  turn: { key: 'Turn coming. Tap [W] about a metre from the wall.', touch: 'Turn coming. Tap Dive about a metre from the wall.' },
} as const;
type Hint = keyof typeof HINTS;
/** Times the player has to get it right before the coach stops mentioning it, in this race and later ones. */
const LEARNED_AFTER: Record<Hint, number> = { start: 1, rise: 2, pull: 4, rhythm: 6, breathe: 2, turn: 1 };

/** Everything on screen during a race. */
export class Hud {
  readonly el: HTMLElement;
  stats = newStats();

  private readonly place: Bound;
  private readonly placeOf: Bound;
  private readonly placeBox: Bound;
  private readonly box: Bound;
  private readonly time: Bound;
  private readonly dist: Bound;
  private readonly strip: HTMLElement;
  private readonly walls: HTMLElement;
  private readonly rows: Bound[] = [];
  private readonly arms: Record<Arm, ArmMeter> = { left: new ArmMeter('left', 'A'), right: new ArmMeter('right', 'D') };
  private readonly lamp: Bound;
  private readonly lampWord: Bound;
  private readonly combo: Bound;
  private readonly energy: Bound;
  private readonly air: Bound;
  private readonly energyBox: Bound;
  private readonly airBox: Bound;
  private readonly airWord: Bound;
  private readonly diver: Bound;
  private readonly depth: Bound;
  private readonly call: Bound;
  private readonly callSub: Bound;
  private readonly callBox: Bound;
  private readonly line: HTMLElement;
  private readonly lineBox: Bound;
  private readonly wall: Bound;
  private readonly wallText: Bound;

  private callLeft = 0;
  private callFlip = false;
  private noteLeft = 0;
  private shown = '';
  private lastArm: Arm = 'right';
  private progress: Partial<Record<Hint, number>> = {};
  private deepFor = 0;
  private clashHint = 0;
  private dryFor = 0;
  /** Set by the owner; the coach words its hints for fingers or keys. */
  touch = false;

  constructor(controls: Controls, private readonly learned: string[], private readonly onLearned: () => void, buttons: HTMLElement) {
    const place = h('span', { class: 'place-n' });
    const placeOf = h('span', { class: 'place-of' });
    const time = h('span', { class: 'time' });
    const dist = h('span', { class: 'dist' });
    this.place = new Bound(place);
    this.placeOf = new Bound(placeOf);
    const placeBox = h('div', {}, place, placeOf);
    this.placeBox = new Bound(placeBox);
    this.time = new Bound(time);
    this.dist = new Bound(dist);

    this.walls = h('div', { class: 'walls' });
    this.strip = h('div', { class: 'strip', role: 'img', 'aria-label': 'Race progress by lane' }, this.walls);
    for (let i = 0; i < LANE_COUNT; i++) {
      const row = h('div', { class: 'lane' }, h('i', {}));
      this.rows.push(new Bound(row));
      this.strip.append(h('div', { class: 'lane-line' }, row));
    }

    const diver = svg('0 0 60 20', '<path d="M2 12 20 7l16 0c3 0 5 1 5 3s-2 3-5 3H20z"/><path d="M36 8 56 4l1 2-18 6z"/><circle cx="46" cy="11" r="4.500"/>', 'diver');
    const depth = h('span', { class: 'depth' });
    this.diver = new Bound(diver as unknown as HTMLElement);
    this.depth = new Bound(depth);
    const gauge = h('div', { class: 'gauge' }, h('div', { class: 'tank' }, h('div', { class: 'diver-box' }, diver)), depth);

    const lampWord = h('span', { class: 'lamp-word' });
    const lamp = h('div', { class: 'lamp' }, h('kbd', { class: 'lamp-key' }, 'Space'), lampWord);
    this.lamp = new Bound(lamp);
    this.lampWord = new Bound(lampWord);
    const combo = h('div', { class: 'combo' });
    this.combo = new Bound(combo);
    const energy = h('div', { class: 'level-fill' });
    const air = h('div', { class: 'level-fill' });
    const airWord = h('span', { class: 'level-name' }, 'Air');
    const energyBox = h('div', { class: 'level level-energy' }, h('span', { class: 'level-name' }, 'Energy'), h('div', { class: 'floats' }, energy));
    const airBox = h('div', { class: 'level level-air' }, h('div', { class: 'floats' }, air), airWord);
    this.energy = new Bound(energy);
    this.air = new Bound(air);
    this.energyBox = new Bound(energyBox);
    this.airBox = new Bound(airBox);
    this.airWord = new Bound(airWord);
    this.line = h('div', {});
    this.lineBox = new Bound(this.line);
    const deck = h('div', { class: 'deck' }, this.line,
      h('div', { class: 'console' }, this.arms.left.el, lamp, this.arms.right.el, energyBox, combo, airBox));

    const call = h('div', { class: 'call-word' });
    const callSub = h('div', { class: 'call-sub' });
    const callBox = h('div', { role: 'status' }, call, callSub);
    this.call = new Bound(call);
    this.callSub = new Bound(callSub);
    this.callBox = new Bound(callBox);
    const wallText = h('span', { class: 'wall-text' });
    const wall = h('div', {}, wallText);
    this.wall = new Bound(wall);
    this.wallText = new Bound(wallText);

    const pad = (action: 'left' | 'right' | 'forward' | 'back' | 'breathe', label: string, cls: string): HTMLElement => {
      const el = h('div', { class: `pad pad-${action} ${cls}`, role: 'button', 'aria-label': label }, h('span', {}, label));
      controls.bindPad(el, action);
      return el;
    };
    const pads = new Map([
      ['left', pad('left', 'Left arm', 'pad-arm')],
      ['right', pad('right', 'Right arm', 'pad-arm')],
      ['forward', pad('forward', 'Dive', 'pad-small')],
      ['back', pad('back', 'Rise', 'pad-small')],
      ['breathe', pad('breathe', 'Breathe', 'pad-small')],
    ] as const);
    controls.onChange = (a, down) => pads.get(a)!.classList.toggle('down', down);

    this.el = h('div', { class: 'hud' },
      h('div', { class: 'top' },
        h('div', { class: 'board' }, placeBox, h('div', { class: 'clock' }, time, dist)),
        this.strip,
        h('div', { class: 'corner' }, buttons, gauge)),
      callBox, wall, deck,
      h('div', { class: 'pads' }, ...pads.values()));
    this.box = new Bound(this.el);
  }

  /** Back to the blocks. */
  begin(state: RaceState): void {
    this.stats = newStats();
    this.callLeft = this.noteLeft = this.deepFor = this.clashHint = this.dryFor = 0;
    this.shown = '';
    this.lastArm = 'right';
    this.line.textContent = '';
    this.lineBox.setClass('line');
    this.callBox.setClass('call');
    this.call.setText('');
    this.callSub.setText('');
    this.arms.left.clear();
    this.arms.right.clear();
    this.walls.replaceChildren();
    for (let d = POOL_LENGTH; d < state.distance; d += POOL_LENGTH) this.walls.append(h('i', { style: `left:${(d / state.distance) * 100}%` }));
    for (const s of state.swimmers) {
      const tag = this.rows[s.lane].el.firstElementChild!;
      tag.className = s.isPlayer ? 'me' : '';
      tag.textContent = s.isPlayer ? String(s.lane + 1) : '';
    }
    this.update(state, [], 0);
  }

  update(state: RaceState, events: SimEvent[], dt: number): void {
    const me = state.swimmers.find((s) => s.id === state.playerId);
    if (!me) return;
    for (const e of events) this.onEvent(e, me);

    const ready = state.stage === 'ready';
    this.place.setText(ready ? 'Lane' : ordinal(me.place));
    this.placeOf.setText(ready ? String(me.lane + 1) : `/${state.swimmers.length}`);
    this.placeBox.setClass(ready ? 'place before' : 'place');
    this.box.setClass(me.phase === 'finished' ? 'hud over' : 'hud');
    this.time.setText(clock(me.finishTime ?? state.time));
    this.dist.setText(`${Math.min(state.distance, Math.floor(me.distance))} of ${state.distance} m`);
    for (const s of state.swimmers) this.rows[s.lane]?.setTransform(`translateX(${((Math.min(s.distance, state.distance) / state.distance) * 100).toFixed(1)}%)`);

    const swimming = me.phase === 'swim';
    // Whose turn it is: the arm that didn't pull last, once the one that did is far enough through.
    const next = other(this.lastArm);
    const busy = me[this.lastArm];
    const cue = busy.phase !== 'pull' || busy.t >= MARKS.catchOther;
    this.arms.left.update(me.left, cue && next === 'left', swimming, dt);
    this.arms.right.update(me.right, cue && next === 'right', swimming, dt);

    const b = me.breath;
    const lamp = b.phase === 'gasp' ? 'gasp' : b.phase === 'choke' ? 'choke' : b.windowOpen ? 'open' : '';
    this.lamp.setClass(`lamp ${lamp}`);
    this.lampWord.setText(lamp === 'gasp' ? 'Air' : lamp === 'choke' ? 'Water' : lamp === 'open' ? 'Now' : 'Breathe');
    this.combo.setText(me.combo >= 2 ? `${me.combo} in a row` : '');
    this.combo.setClass(me.combo >= 5 ? 'combo hot' : 'combo');
    if (me.combo > this.stats.bestCombo) this.stats.bestCombo = me.combo;

    const low = me.air < 0.3 && me.phase !== 'finished';
    this.energy.setTransform(`translateX(${((me.stamina - 1) * 100).toFixed(1)}%)`);
    this.air.setTransform(`translateX(${((1 - me.air) * 100).toFixed(1)}%)`);
    this.energyBox.setClass(me.stamina < 0.3 ? 'level level-energy low' : 'level level-energy');
    this.airBox.setClass(low ? 'level level-air low' : 'level level-air');
    this.airWord.setText(low ? 'Low air' : 'Air');

    const down = Math.max(0, -me.y);
    const y = Math.min(1, Math.max(-0.2, -me.y / POOL_DEPTH));
    this.diver.setTransform(`translateY(${(y * 70).toFixed(0)}cqh) rotate(${((-me.pitch * 180) / Math.PI).toFixed(0)}deg)`);
    this.depth.setText(me.y > 0.02 ? 'Above water' : `${down.toFixed(1)} m deep`);

    this.updateWall(state, me);
    if (this.callLeft > 0 && (this.callLeft -= dt) <= 0) this.callBox.setClass('call');
    if (this.noteLeft > 0) this.noteLeft -= dt;
    if (this.noteLeft <= 0) this.coach(state, me, dt);
  }

  private updateWall(state: RaceState, me: SwimmerState): void {
    const toWall = me.heading > 0 ? POOL_LENGTH - me.z : me.z;
    const turnLeft = me.distance < state.distance - POOL_LENGTH;
    if (state.stage === 'ready' || me.phase !== 'swim' || !turnLeft || toWall > 7) {
      this.wall.setClass('wall');
      return;
    }
    const now = toWall <= MARKS.turnCue;
    this.wall.setClass(now ? 'wall on now' : 'wall on');
    this.wallText.setText(now ? (this.touch ? 'Tap Dive to turn' : 'Tap W to turn') : `Turn in ${Math.ceil(toWall)} m`);
  }

  private onEvent(e: SimEvent, me: SwimmerState): void {
    if (e.type === 'marks') return this.announce('Take your marks', '', 9, 'marks');
    if (e.type === 'gun') return this.announce('Go!', '', 0.9, 'go');
    if (!('id' in e) || e.id !== me.id) return;
    const st = this.stats;
    switch (e.type) {
      case 'falseStart':
        st.falseStart = true;
        this.announce('False start', 'You are held on the block for a second', 1.8, 'bad');
        break;
      case 'dive':
        st.reaction = e.reaction;
        if (!st.falseStart) {
          this.did('start');
          this.announce('', `Reaction ${e.reaction.toFixed(2)} s`, 1.6, 'small');
        }
        break;
      case 'catch':
        this.lastArm = e.arm;
        break;
      case 'stroke':
        st.strokes++;
        if (e.grade === 'perfect') st.perfect++;
        if (e.grade === 'good') st.good++;
        this.arms[e.arm].grade(e.grade);
        if (e.grade === 'perfect') this.did('pull');
        if (e.grade === 'clash') this.clashHint = 4;
        else if (e.grade !== 'short') this.did('rhythm');
        break;
      case 'breath':
        st.breaths++;
        this.dryFor = 0;
        this.did('breathe');
        this.note('Clean breath', 'good');
        break;
      case 'choke':
        st.chokes++;
        this.note(e.reason === 'underwater' ? 'Too deep to breathe' : 'Swallowed water', 'bad');
        break;
      case 'rope':
        this.note('Lane rope', 'bad');
        break;
      case 'turn':
        st.turns.push(e.quality);
        if (e.quality > 0.45) this.did('turn');
        this.note(e.quality > 0.8 ? 'Great turn' : e.quality > 0.45 ? 'Good turn' : 'Slow turn', e.quality > 0.45 ? 'good' : 'bad');
        break;
      case 'finish':
        this.announce(ordinal(e.place), clock(e.time), 30, e.place === 1 ? 'win' : 'end');
        break;
    }
  }

  private announce(word: string, sub: string, seconds: number, kind: string): void {
    this.callFlip = !this.callFlip;
    this.call.setText(word);
    this.callSub.setText(sub);
    this.callBox.setClass(`call on call-${kind} ${this.callFlip ? 'pop-a' : 'pop-b'}`);
    this.callLeft = seconds;
  }

  private note(text: string, kind: 'good' | 'bad'): void {
    this.noteLeft = 1.1;
    this.write(text, `line on note note-${kind}`);
  }

  private write(text: string, cls: string): void {
    if (text !== this.shown) {
      this.shown = text;
      this.line.replaceChildren(keyText(text));
    }
    this.lineBox.setClass(cls);
  }

  private did(hint: Hint): void {
    if (this.learned.includes(hint)) return;
    const n = (this.progress[hint] = (this.progress[hint] ?? 0) + 1);
    if (n < LEARNED_AFTER[hint]) return;
    this.learned.push(hint);
    this.onLearned();
  }

  /** At most one short hint, about whatever matters most right now and isn't second nature yet. */
  private coach(state: RaceState, me: SwimmerState, dt: number): void {
    let hint: Hint | null = null;
    const needs = (h: Hint): boolean => !this.learned.includes(h);
    if (this.clashHint > 0) this.clashHint -= dt;
    if (me.phase === 'block') hint = 'start';
    else if (me.phase === 'swim') {
      this.dryFor += dt;
      const wasDeep = this.deepFor > 1.2;
      this.deepFor = me.y < -0.5 ? this.deepFor + dt : 0;
      if (wasDeep && this.deepFor === 0) this.did('rise');
      const toWall = me.heading > 0 ? POOL_LENGTH - me.z : me.z;
      if (me.distance < state.distance - POOL_LENGTH && toWall < 9 && needs('turn')) hint = 'turn';
      else if (this.deepFor > 1.2 && needs('rise')) hint = 'rise';
      else if (this.clashHint > 0 && needs('rhythm')) hint = 'rhythm';
      else if (me.air < 0.72 && this.dryFor > 3 && needs('breathe')) hint = 'breathe';
      else if (needs('pull')) hint = 'pull';
      else if (needs('breathe')) hint = 'breathe';
    }
    if (hint && needs(hint)) this.write(HINTS[hint][this.touch ? 'touch' : 'key'], 'line on coach');
    else this.lineBox.setClass('line');
  }
}
