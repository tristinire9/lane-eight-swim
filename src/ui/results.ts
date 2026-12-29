import type { Difficulty, RaceState, SwimmerState } from '../types';
import { clock, h, ordinal } from './dom';
import type { RaceStats } from './hud';

export interface ResultsInfo {
  difficulty: Difficulty;
  stats: RaceStats;
  /** Best before this race, null if there was none. */
  previousBest: number | null;
  newBest: boolean;
}

const pct = (a: number, b: number): string => (b ? `${Math.round((a / b) * 100)}%` : '-');

/** The final board. Call show() again to refresh it while the last rivals come in. */
export class Results {
  readonly el: HTMLElement;
  private readonly title = h('h2', { tabindex: -1 });
  private readonly sub = h('p', { class: 'res-sub' });
  private readonly best = h('p', { class: 'res-best' });
  private readonly body = h('tbody');
  private readonly statList = h('dl', { class: 'stats' });

  constructor(again: () => void, change: () => void) {
    this.el = h('div', { class: 'results' },
      h('section', { class: 'res-board', 'aria-label': 'Results' },
        h('header', {}, this.title, h('div', {}, this.sub, this.best)),
        h('div', { class: 'res-cols' },
          h('table', {},
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, h('span', { class: 'vh' }, 'Place')), h('th', { scope: 'col' }, 'Lane'), h('th', { scope: 'col' }, 'Swimmer'), h('th', { scope: 'col', class: 'num' }, 'Time'), h('th', { scope: 'col', class: 'num gap' }, 'Gap'))),
            this.body),
          h('aside', {}, h('h3', {}, 'Your swim'), this.statList)),
        h('footer', {},
          h('button', { type: 'button', class: 'btn start', onclick: again }, 'Race again'),
          h('button', { type: 'button', class: 'btn quiet', onclick: change }, 'Change swimmer'))));
  }

  focus(): void {
    // Not the button: the player is still hammering Space.
    this.title.focus({ preventScroll: true });
  }

  show(state: RaceState, info: ResultsInfo): void {
    const order = [...state.swimmers].sort((a, b) => a.place - b.place);
    const winner = order[0]?.finishTime ?? null;
    const me = order.find((s) => s.id === state.playerId);
    this.title.textContent = me ? `${ordinal(me.place)} place` : 'Results';
    this.sub.textContent = `${state.distance} m freestyle, ${info.difficulty}`;
    const t = me?.finishTime ?? null;
    this.best.className = info.newBest ? 'res-best new' : 'res-best';
    if (info.newBest && t !== null)
      this.best.textContent = info.previousBest === null ? 'First time on the board: your personal best' : `Personal best, by ${clock(info.previousBest - t)} s`;
    else this.best.textContent = info.previousBest !== null ? `Personal best ${clock(info.previousBest)}` : '';
    this.body.replaceChildren(...order.map((s) => this.row(s, winner, state.stage === 'done')));

    const st = info.stats;
    const turn = st.turns.length ? st.turns.reduce((a, b) => a + b, 0) / st.turns.length : null;
    const rows: [string, string][] = [
      ['Perfect strokes', pct(st.perfect, st.strokes)],
      ['Strokes taken', String(st.strokes)],
      ['Longest run', String(st.bestCombo)],
      ['Clean breaths', `${st.breaths} of ${st.breaths + st.chokes}`],
      ['Reaction', st.falseStart ? 'False start' : st.reaction === null ? '-' : `${st.reaction.toFixed(2)} s`],
    ];
    if (turn !== null) rows.push([st.turns.length > 1 ? 'Turns, average' : 'Turn', `${Math.round(turn * 100)}%`]);
    this.statList.replaceChildren(...rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
  }

  private row(s: SwimmerState, winner: number | null, done: boolean): HTMLElement {
    const t = s.finishTime;
    return h('tr', { class: s.isPlayer ? 'me' : '' },
      h('td', { class: 'pos' }, String(s.place)),
      h('td', { class: 'ln' }, String(s.lane + 1)),
      h('th', { scope: 'row' }, s.name || (s.isPlayer ? 'You' : 'Swimmer')),
      h('td', { class: 'num' }, t !== null ? clock(t) : done ? 'DNF' : 'Swimming'),
      h('td', { class: 'num gap' }, t !== null && winner !== null && t > winner ? `+${clock(t - winner)}` : ''));
  }
}
