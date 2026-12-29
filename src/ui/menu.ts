import type { Difficulty, HairStyle, RaceDistance, SuitPattern, SuitStyle, SwimmerLook } from '../types';
import { Bound, clock, h, keyText, svg } from './dom';
import { bestKey, BUILD, cleanName, DIFFICULTIES, DISTANCES, HAIR_STYLES, HEIGHT, NAME_MAX, SUIT_PATTERNS, SUIT_STYLES, type Save } from './storage';

type Swatch = readonly [hex: string, name: string];

const SKIN: readonly Swatch[] = [
  ['#fbe3d1', 'Porcelain'], ['#f3cdb0', 'Fair'], ['#e3b08a', 'Light tan'], ['#d09a70', 'Honey'], ['#b9794f', 'Tan'],
  ['#9c6240', 'Bronze'], ['#7d4a2f', 'Brown'], ['#5f3724', 'Deep brown'], ['#452719', 'Espresso'], ['#2f1b13', 'Ebony'],
];
const HAIR: readonly Swatch[] = [
  ['#17120f', 'Black'], ['#3a2418', 'Dark brown'], ['#6b4226', 'Brown'], ['#a0522d', 'Auburn'], ['#c4602b', 'Ginger'],
  ['#d9b36c', 'Blond'], ['#efe0b9', 'Platinum'], ['#9aa1a6', 'Grey'], ['#1f9bb8', 'Teal'], ['#d23f7f', 'Pink'],
];
const KIT: readonly Swatch[] = [
  ['#0b3a5b', 'Navy'], ['#0f86c4', 'Pool blue'], ['#19b3a6', 'Turquoise'], ['#1f8a4c', 'Green'], ['#ffd128', 'Yellow'],
  ['#ff4b1f', 'Vermilion'], ['#c4122f', 'Red'], ['#d23f7f', 'Pink'], ['#f4f7f6', 'White'], ['#14181b', 'Black'],
];
const LENS: readonly Swatch[] = [
  ['#1f2a33', 'Smoke'], ['#0f86c4', 'Blue'], ['#19b3a6', 'Turquoise'], ['#ffb000', 'Amber'], ['#ff4b1f', 'Red'], ['#c7d6dc', 'Mirror'],
];
const HAIR_NAMES: Record<HairStyle, string> = { cap: 'Swim cap', short: 'Short', long: 'Long', bun: 'Bun', mohawk: 'Mohawk', bald: 'Shaved' };
const SUIT_NAMES: Record<SuitStyle, string> = { briefs: 'Briefs', jammers: 'Jammers', onepiece: 'One-piece', fullsuit: 'Full suit' };
const PATTERN_NAMES: Record<SuitPattern, string> = { plain: 'Plain', stripe: 'Stripe', split: 'Split', chevron: 'Chevron' };
const LEVELS: Record<Difficulty, [string, string]> = {
  easy: ['Easy', 'Club night. Rivals fade if you keep a rhythm.'],
  medium: ['Medium', 'Regional heat. Clean strokes and turns win it.'],
  hard: ['Hard', 'National final. You need nearly all of it perfect.'],
};
const TURNS: Record<RaceDistance, string> = { 25: 'No turns', 50: '1 turn', 100: '3 turns' };

const HEAD = '<path class="skin" d="M20 9c6 0 9 4.500 9 11 0 7-4 12-9 12s-9-5-9-12c0-6.500 3-11 9-11z"/>';
const HAIR_ICONS: Record<HairStyle, string> = {
  cap: HEAD + '<path class="hair" d="M10 19C10 10 14 6 20 6s10 4 10 13c-6-2.500-14-2.500-20 0z"/>',
  short: HEAD + '<path class="hair" d="M10 20C8 10 13 6 20 6s12 4 10 14l-2-5c-5 1-9 0-12-2-1 2-3 3-4 3z"/>',
  long: '<path class="hair" d="M20 5C11 5 8 12 8 20v15h24V20C32 12 29 5 20 5z"/>' + HEAD + '<path class="hair" d="M10.500 19C10 11 14 7 20 7s10 4 9.500 12c-4-1-7-3-9-6-2 3-6 5-10 6z"/>',
  bun: '<circle class="hair" cx="20" cy="5.500" r="4.500"/>' + HEAD + '<path class="hair" d="M10.500 18C10 11 14 7.500 20 7.500S30 11 29.500 18c-5-5-14-5-19 0z"/>',
  mohawk: HEAD + '<path class="hair" d="M16.500 14 17 2.500l3 2 3-2 .500 11.500c-2-1-5-1-7 0z"/>',
  bald: HEAD,
};
const BODY = '<path class="skin" d="M10 3h20l-2.500 12 1.500 8v15h-7V27h-4v11h-7V23l1.500-8z"/>';
const SUIT_ICONS: Record<SuitStyle, string> = {
  briefs: BODY + '<path class="suit" d="M11.200 21.500h17.600l.400 4-7.200 3h-4l-7.200-3z"/>',
  jammers: BODY + '<path class="suit" d="M11.300 21h17.400l.300 2v10.500h-7V27h-4v6.500h-7V23z"/>',
  onepiece: BODY + '<path class="suit" d="M13 3h3l1.500 5h5L24 3h3l.800 5-1.300 7 1.500 8v2.500l-6 3h-4l-6-3V23l1.500-8-1.300-7z"/>',
  fullsuit: BODY + '<path class="suit" d="M13 3h3l1.500 4h5L24 3h3l1.500 7-1 5 1.500 8v14.500h-7V27h-4v10.500h-7V23l1.500-8-1-5z"/>',
};
const PATTERN_ICONS: Record<SuitPattern, string> = {
  plain: '<path class="suit" d="M4 8h32v24H4z"/>',
  stripe: '<path class="suit" d="M4 8h32v24H4z"/><path class="accent" d="M4 17h32v6H4z"/>',
  split: '<path class="suit" d="M4 8h16v24H4z"/><path class="accent" d="M20 8h16v24H20z"/>',
  chevron: '<path class="suit" d="M4 8h32v24H4z"/><path class="accent" d="M4 11l16 11 16-11v8L20 30 4 19z"/>',
};

const TABS = ['swimmer', 'kit', 'race', 'howto'] as const;
type Tab = (typeof TABS)[number];
const TAB_NAMES: Record<Tab, string> = { swimmer: 'Swimmer', kit: 'Kit', race: 'Race', howto: 'How to swim' };

export interface MenuEvents {
  changed(): void;
  start(): void;
  rotate(delta: number): void;
}

const pick = <T>(all: readonly T[]): T => all[Math.floor(Math.random() * all.length)];

/** The customise-and-choose-a-race screen. Edits `save` in place and reports every change. */
export class Menu {
  readonly el: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly summary: Bound;
  private readonly plate: Bound;
  private readonly best: Bound;
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private readonly pages = new Map<Tab, HTMLElement>();
  private readonly nameField: HTMLInputElement;
  private readonly syncers: (() => void)[] = [];
  /** So that trying a cap and going back keeps your hair colour, and the other way round. */
  private capColor = '#ff4b1f';
  private naturalColor = '#3a2418';

  constructor(private readonly save: Save, private readonly on: MenuEvents) {
    this.remember();
    this.nameField = h('input', {
      id: 'le-name', type: 'text', maxlength: NAME_MAX, autocomplete: 'off', spellcheck: 'false', placeholder: 'You', enterkeyhint: 'done',
      oninput: () => {
        this.save.profile.name = cleanName(this.nameField.value);
        this.changed();
      },
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Enter') this.nameField.blur();
      },
    });
    const summary = h('span', { class: 'start-sub' });
    const plate = h('span', { class: 'third-name' });
    const best = h('p', { class: 'best' });
    this.summary = new Bound(summary);
    this.plate = new Bound(plate);
    this.best = new Bound(best);

    const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Set up your race' });
    for (const t of TABS) {
      const b = h('button', { type: 'button', role: 'tab', id: `le-tab-${t}`, 'aria-controls': `le-page-${t}`, onclick: () => this.open(t) }, TAB_NAMES[t]);
      this.tabs.set(t, b);
      tablist.append(b);
    }
    tablist.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const i = TABS.findIndex((t) => this.tabs.get(t) === document.activeElement);
      const next = TABS[(i + step + TABS.length) % TABS.length];
      this.open(next);
      this.tabs.get(next)!.focus();
    });
    this.pages.set('swimmer', this.swimmerPage());
    this.pages.set('kit', this.kitPage());
    this.pages.set('race', this.racePage(best));
    this.pages.set('howto', this.howtoPage());
    for (const [t, p] of this.pages) {
      p.id = `le-page-${t}`;
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', `le-tab-${t}`);
    }

    this.panel = h('section', { class: 'panel', 'aria-label': 'Lane Eight' },
      h('header', { class: 'brand' }, h('span', { class: 'plate', 'aria-hidden': 'true' }, '8'), h('h1', {}, 'Lane Eight')),
      tablist,
      h('div', { class: 'pages' }, ...this.pages.values()),
      h('footer', { class: 'go-row' },
        h('button', { type: 'button', class: 'btn quiet', onclick: () => this.randomise() }, 'Randomise'),
        h('button', { type: 'button', class: 'btn start', onclick: () => this.on.start() }, h('span', { class: 'start-word' }, 'Start race'), summary)));

    const stage = h('div', { class: 'stage' },
      h('div', { class: 'third' }, h('span', { class: 'third-tag' }, 'Your swimmer'), h('span', { class: 'third-hint' }, 'Drag to turn'), plate));
    let lastX = 0;
    let dragging = -1;
    stage.addEventListener('pointerdown', (e) => {
      if (dragging !== -1) return;
      dragging = e.pointerId;
      lastX = e.clientX;
      stage.setPointerCapture(e.pointerId);
      stage.classList.add('dragging');
    });
    stage.addEventListener('pointermove', (e) => {
      if (e.pointerId !== dragging) return;
      const d = e.clientX - lastX;
      lastX = e.clientX;
      if (d) this.on.rotate(d * 0.011);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== dragging) return;
      dragging = -1;
      stage.classList.remove('dragging');
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);

    this.el = h('div', { class: 'menu' }, stage, this.panel);
    this.open('swimmer');
    this.sync();
  }

  open(tab: Tab): void {
    for (const t of TABS) {
      const on = t === tab;
      this.tabs.get(t)!.setAttribute('aria-selected', String(on));
      this.tabs.get(t)!.tabIndex = on ? 0 : -1;
      this.pages.get(t)!.hidden = !on;
    }
    this.pages.get(tab)!.parentElement?.scrollTo(0, 0);
  }

  /** Puts every control in step with the saved choices. */
  sync(): void {
    if (document.activeElement !== this.nameField) this.nameField.value = this.save.profile.name;
    for (const s of this.syncers) s();
    const { look, name } = this.save.profile;
    this.el.style.setProperty('--skin', look.skin);
    this.el.style.setProperty('--hair', look.hairColor);
    this.el.style.setProperty('--suit', look.suitColor);
    this.el.style.setProperty('--accent', look.suitAccent);
    this.plate.setText(name.trim() || 'You');
    const { distance, difficulty } = this.save;
    this.summary.setText(`${distance} m, ${LEVELS[difficulty][0].toLowerCase()}`);
    const best = this.save.bests[bestKey(distance, difficulty)];
    this.best.setText(best ? `Your best here: ${clock(best)}` : 'No time set here yet.');
  }

  private get look(): SwimmerLook {
    return this.save.profile.look;
  }

  private remember(): void {
    if (this.look.hairStyle === 'cap') this.capColor = this.look.hairColor;
    else this.naturalColor = this.look.hairColor;
  }

  private changed(): void {
    this.remember();
    this.sync();
    this.on.changed();
  }

  private randomise(): void {
    const l = this.look;
    l.skin = pick(SKIN)[0];
    l.hairStyle = pick(HAIR_STYLES);
    l.hairColor = pick(l.hairStyle === 'cap' ? KIT : HAIR)[0];
    l.suitStyle = pick(SUIT_STYLES);
    l.suitPattern = pick(SUIT_PATTERNS);
    l.suitColor = pick(KIT)[0];
    l.suitAccent = pick(KIT.filter(([c]) => c !== l.suitColor))[0];
    l.goggles = Math.random() < 0.8;
    l.goggleColor = pick(LENS)[0];
    l.height = HEIGHT[0] + Math.random() * (HEIGHT[1] - HEIGHT[0]);
    l.build = BUILD[0] + Math.random() * (BUILD[1] - BUILD[0]);
    this.changed();
  }

  private swimmerPage(): HTMLElement {
    const natural = this.swatches('Hair colour', HAIR, () => this.look.hairColor, (c) => (this.look.hairColor = c));
    const cap = this.swatches('Cap colour', KIT, () => this.look.hairColor, (c) => (this.look.hairColor = c));
    this.syncers.push(() => {
      natural.hidden = this.look.hairStyle === 'cap' || this.look.hairStyle === 'bald';
      cap.hidden = this.look.hairStyle !== 'cap';
    });
    return h('div', { class: 'page' },
      h('div', { class: 'field' }, h('label', { class: 'legend', for: 'le-name' }, 'Name'), this.nameField),
      this.swatches('Skin', SKIN, () => this.look.skin, (c) => (this.look.skin = c)),
      this.choices('Hair', HAIR_STYLES, HAIR_NAMES, () => this.look.hairStyle, (v) => {
        const was = this.look.hairStyle;
        this.look.hairStyle = v;
        if (v === 'cap' && was !== 'cap') this.look.hairColor = this.capColor;
        if (v !== 'cap' && was === 'cap') this.look.hairColor = this.naturalColor;
      }, HAIR_ICONS),
      natural, cap,
      h('div', { class: 'pair' },
        this.slider('Height', HEIGHT, 'Short', 'Tall', () => this.look.height, (v) => (this.look.height = v)),
        this.slider('Build', BUILD, 'Lean', 'Broad', () => this.look.build, (v) => (this.look.build = v))));
  }

  private kitPage(): HTMLElement {
    const lens = this.swatches('Lens colour', LENS, () => this.look.goggleColor, (c) => (this.look.goggleColor = c));
    this.syncers.push(() => {
      lens.hidden = !this.look.goggles;
    });
    return h('div', { class: 'page' },
      this.choices('Suit', SUIT_STYLES, SUIT_NAMES, () => this.look.suitStyle, (v) => (this.look.suitStyle = v), SUIT_ICONS),
      this.choices('Pattern', SUIT_PATTERNS, PATTERN_NAMES, () => this.look.suitPattern, (v) => (this.look.suitPattern = v), PATTERN_ICONS),
      this.swatches('Main colour', KIT, () => this.look.suitColor, (c) => (this.look.suitColor = c)),
      this.swatches('Second colour', KIT, () => this.look.suitAccent, (c) => (this.look.suitAccent = c)),
      this.choices('Goggles', ['on', 'off'] as const, { on: 'On', off: 'Off' }, () => (this.look.goggles ? 'on' : 'off'), (v) => (this.look.goggles = v === 'on')),
      lens);
  }

  private racePage(best: HTMLElement): HTMLElement {
    const distance = this.group('Distance', 'le-distance', 'distances', DISTANCES,
      (d) => [h('span', { class: 'big' }, String(d)), h('span', { class: 'sub' }, TURNS[d])], (d) => `${d} metres, ${TURNS[d].toLowerCase()}`,
      () => this.save.distance, (d) => (this.save.distance = d));
    const level = this.group('Rivals', 'le-difficulty', 'levels', DIFFICULTIES,
      (d) => [h('span', { class: 'level' }, LEVELS[d][0]), h('span', { class: 'sub' }, LEVELS[d][1])], null,
      () => this.save.difficulty, (d) => (this.save.difficulty = d));
    return h('div', { class: 'page' }, distance, level, best);
  }

  private howtoPage(): HTMLElement {
    /** One wording for keys, one for fingers. */
    const both = (key: string, touch: string): HTMLElement => h('span', {}, h('span', { class: 'hide-touch' }, keyText(key)), h('span', { class: 'only-touch' }, touch));
    const row = (keys: string[], title: string, text: string): HTMLElement =>
      h('li', {}, h('span', { class: 'caps hide-touch' }, ...keys.map((k) => h('kbd', {}, k))), h('div', {}, h('strong', {}, title), h('p', {}, keyText(text))));
    return h('div', { class: 'page howto' },
      h('ul', { class: 'keys-list' },
        row(['A', 'D'], 'Left arm, right arm', 'Hold for the whole pull and let go in the yellow. A quick tap is a quick, weak stroke.'),
        row(['Space'], 'Breathe', 'Only as an arm finishes its pull, when the lamp in the middle lights up. Any other time you swallow water.'),
        row(['W', 'S'], 'Dive, rise', 'Tipping forward takes you down, back brings you up. Deep is smooth, but there is no air and your arms do less.')),
      h('ul', { class: 'tips' },
        h('li', {}, h('strong', {}, 'Rhythm: '), 'catch with one arm as the other finishes. Both at once clash.'),
        h('li', {}, h('strong', {}, 'Start: '), both('hold [W] to lean, then hit [A] or [D] on the beep. Not before it.', 'hold Dive to lean, then hit either arm on the beep. Not before it.')),
        h('li', {}, h('strong', {}, 'Turn: '), both('tap [W] about a metre from the wall.', 'tap Dive about a metre from the wall.')),
        h('li', { class: 'hide-touch' }, keyText('[C] camera, [Esc] pause, [R] restart. Arrow keys work too.'))));
  }

  /** A set of radio buttons, whatever they look like. Arrow keys and focus come from the browser. */
  private group<T extends string | number>(
    label: string, name: string, cls: string, all: readonly T[], body: (v: T) => (Node | string)[], aria: ((v: T) => string) | null,
    get: () => T, set: (v: T) => void,
  ): HTMLFieldSetElement {
    const inputs = all.map((v) => {
      const input = h('input', { type: 'radio', name, value: v, 'aria-label': aria?.(v) });
      input.addEventListener('change', () => {
        set(v);
        this.changed();
      });
      return input;
    });
    this.syncers.push(() => all.forEach((v, i) => (inputs[i].checked = get() === v)));
    return h('fieldset', {}, h('legend', { class: 'legend' }, label),
      h('div', { class: cls }, ...all.map((v, i) => h('label', {}, inputs[i], h('span', { class: 'face' }, ...body(v))))));
  }

  private choices<T extends string>(label: string, all: readonly T[], names: Record<T, string>, get: () => T, set: (v: T) => void, icons?: Record<T, string>): HTMLFieldSetElement {
    return this.group(label, `le-${label.toLowerCase()}`, !icons ? 'choices plain' : all.length === 6 ? 'choices six' : 'choices', all,
      (v) => (icons ? [svg(icons === (HAIR_ICONS as unknown) ? '4 0 32 36' : '3 2 34 37', icons[v], 'art'), names[v]] : [names[v]]), null, get, set);
  }

  private swatches(label: string, all: readonly Swatch[], get: () => string, set: (c: string) => void): HTMLFieldSetElement {
    const name = `le-${label.toLowerCase().replace(' ', '-')}`;
    const inputs = all.map(([hex, title]) => {
      const input = h('input', { type: 'radio', name, value: hex, 'aria-label': title });
      input.addEventListener('change', () => {
        set(hex);
        this.changed();
      });
      return input;
    });
    const custom = h('input', { type: 'color', 'aria-label': `${label}: any colour` });
    custom.addEventListener('input', () => {
      set(custom.value);
      this.changed();
    });
    const other = h('label', { class: 'other', title: 'Any colour' }, custom, h('span', { class: 'dot' }));
    this.syncers.push(() => {
      const c = get();
      const i = all.findIndex(([hex]) => hex === c);
      inputs.forEach((el, j) => (el.checked = i === j));
      custom.value = c;
      other.classList.toggle('on', i < 0);
      other.style.setProperty('--c', c);
    });
    return h('fieldset', {}, h('legend', { class: 'legend' }, label),
      h('div', { class: 'swatches' },
        ...all.map(([hex, title], i) => h('label', { style: `--c:${hex}`, title }, inputs[i], h('span', { class: 'dot' }))), other));
  }

  private slider(label: string, [min, max]: readonly [number, number], lo: string, hi: string, get: () => number, set: (v: number) => void): HTMLElement {
    const id = `le-${label.toLowerCase()}`;
    const input = h('input', { id, type: 'range', min, max, step: 0.01 });
    const say = (): void => {
      const t = (get() - min) / (max - min);
      input.setAttribute('aria-valuetext', t < 0.3 ? lo : t > 0.7 ? hi : 'Average');
    };
    input.addEventListener('input', () => {
      set(Number(input.value));
      this.changed();
    });
    this.syncers.push(() => {
      input.value = String(get());
      say();
    });
    return h('div', { class: 'field' }, h('label', { class: 'legend', for: id }, label), input,
      h('div', { class: 'ends', 'aria-hidden': 'true' }, h('span', {}, lo), h('span', {}, hi)));
  }
}
