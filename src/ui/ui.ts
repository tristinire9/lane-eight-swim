import { GameAudio } from '../audio/audio';
import type { IUI, PlayerProfile, RaceState, SimEvent, SwimInput, UICallbacks } from '../types';
import { h, keyText, svg } from './dom';
import { Hud } from './hud';
import { Controls, isTyping } from './input';
import { Menu } from './menu';
import { Results } from './results';
import { bestKey, loadSave, writeSave } from './storage';
import './font.css';
import './style.css';

type Screen = 'none' | 'menu' | 'race' | 'results';

const ICON = {
  camera: '<path d="M4 8h4l2-3h6l2 3h4v12H4z"/><circle cx="13" cy="13.500" r="3.500"/>',
  pause: '<path d="M8 5v16M18 5v16"/>',
  sound: '<path d="M4 10h4l6-5v16l-6-5H4z"/><path class="on" d="M17.500 9.500c2 2 2 5 0 7M20.500 7c3.500 3.500 3.500 8.500 0 12"/><path class="off" d="M18 10l6 6M24 10l-6 6"/>',
};

/**
 * All 2D interface: menu, race display, pause and results, plus input and sound.
 * The owner calls showRace() after onStart/onRestart, showMenu() after onMenu, and update() every frame.
 */
export class UI implements IUI {
  readonly input: SwimInput;
  readonly audio = new GameAudio();

  private readonly controls = new Controls();
  private readonly save = loadSave();
  private readonly menu: Menu;
  private readonly hud: Hud;
  private readonly results: Results;
  private readonly pauseBox: HTMLElement;
  private readonly resumeButton: HTMLButtonElement;
  private readonly soundButton: HTMLButtonElement;
  private screen: Screen = 'none';
  private paused = false;
  private stage: RaceState['stage'] = 'ready';
  private restartOffered = 0;
  private outcome: { previousBest: number | null; newBest: boolean } | null = null;
  private inCount = -1;
  private writeTimer = 0;

  constructor(private readonly root: HTMLElement, private readonly callbacks: UICallbacks) {
    this.input = this.controls.input;
    root.classList.add('le');
    root.classList.toggle('touch', matchMedia('(pointer: coarse)').matches);

    this.menu = new Menu(this.save, {
      changed: () => {
        this.persist();
        this.callbacks.onLookChanged(this.profile());
      },
      start: () => {
        this.audio.unlock();
        this.callbacks.onStart(this.profile(), this.save.distance, this.save.difficulty);
      },
      rotate: (d) => this.callbacks.onRotatePreview(d),
    });

    const button = (label: string, icon: string, cls: string, onclick: () => void): HTMLButtonElement =>
      h('button', { type: 'button', class: `sq ${cls}`, 'aria-label': label, title: label, onclick }, svg('0 0 26 26', icon));
    this.soundButton = button('Sound', ICON.sound, 'sound', () => {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      this.showMuted();
    });
    this.hud = new Hud(this.controls, this.save.learned, () => this.persist(), h('div', { class: 'sys' },
      button('Change camera (C)', ICON.camera, '', () => this.callbacks.onCamera()),
      button('Pause (Esc)', ICON.pause, '', () => this.pause(true))));
    this.results = new Results(() => this.restart(), () => this.toMenu());

    this.resumeButton = h('button', { type: 'button', class: 'btn start', onclick: () => this.pause(false) }, 'Resume');
    const keys: [string, string][] = [['[A] [D]', 'left arm, right arm: hold for the full pull'], ['[Space]', 'breathe, when the lamp lights'], ['[W] [S]', 'tip forward, tip back'], ['[C]', 'camera'], ['[R]', 'restart']];
    this.pauseBox = h('div', { class: 'pause', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Paused' },
      h('div', { class: 'pause-card' },
        h('h2', {}, 'Paused'),
        h('div', { class: 'pause-btns' }, this.resumeButton,
          h('button', { type: 'button', class: 'btn', onclick: () => this.restart() }, 'Restart'),
          h('button', { type: 'button', class: 'btn', onclick: () => this.toMenu() }, 'Menu')),
        h('ul', { class: 'pause-keys hide-touch' }, ...keys.map(([k, v]) => h('li', {}, h('span', {}, keyText(k)), v)))));
    this.pauseBox.addEventListener('keydown', (e) => this.trapFocus(e));

    root.replaceChildren(this.menu.el, this.hud.el, this.results.el, this.pauseBox, this.soundButton);
    this.show('none');
    this.showMuted();

    this.controls.onKeyboard = () => this.setTouch(false);
    addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.setTouch(true);
    }, true);
    // Browsers only allow sound after a gesture.
    for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, () => this.audio.unlock(), { capture: true, passive: true });
    addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause(true);
    });
    addEventListener('pagehide', () => this.flush());
    this.setTouch(root.classList.contains('touch'));
  }

  showMenu(): void {
    this.closePause();
    this.show('menu');
    this.menu.sync();
    this.audio.update(null, [], 1);
    this.callbacks.onLookChanged(this.profile());
  }

  showRace(state: RaceState): void {
    this.closePause();
    this.outcome = null;
    this.inCount = -1;
    this.stage = state.stage;
    this.hud.begin(state);
    this.show('race');
    // Leave no button focused for Space to press.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  update(state: RaceState, events: SimEvent[], dt: number): void {
    this.controls.frame();
    this.audio.update(state, events, dt);
    this.stage = state.stage;
    if (this.screen === 'race') this.hud.update(state, events, dt);
    else if (this.screen === 'results') this.fillResults(state);
  }

  showResults(state: RaceState): void {
    this.closePause();
    if (!this.outcome) {
      const time = state.swimmers.find((s) => s.id === state.playerId)?.finishTime ?? null;
      const key = bestKey(state.distance, this.save.difficulty);
      const previousBest = this.save.bests[key] ?? null;
      const newBest = time !== null && (previousBest === null || time < previousBest);
      if (newBest) {
        this.save.bests[key] = time;
        this.persist();
      }
      this.outcome = { previousBest, newBest };
    }
    this.inCount = -1;
    this.fillResults(state);
    if (this.screen !== 'results') {
      this.show('results');
      this.restartOffered = performance.now();
      this.results.focus();
    }
  }

  private fillResults(state: RaceState): void {
    let n = state.stage === 'done' ? 100 : 0;
    for (const s of state.swimmers) if (s.finishTime !== null) n++;
    if (n === this.inCount || !this.outcome) return;
    this.inCount = n;
    this.results.show(state, { difficulty: this.save.difficulty, stats: this.hud.stats, ...this.outcome });
  }

  private show(screen: Screen): void {
    this.screen = screen;
    this.root.dataset.screen = screen;
    this.controls.enabled = screen === 'race';
    this.menu.el.hidden = screen !== 'menu';
    this.hud.el.hidden = screen !== 'race';
    this.results.el.hidden = screen !== 'results';
    this.pauseBox.hidden = true;
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.screen === 'race') {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        e.preventDefault();
        this.pause(!this.paused);
      } else if (e.code === 'KeyR') this.restart();
      else if (e.code === 'KeyC' && !this.paused) this.callbacks.onCamera();
    } else if (this.screen === 'results' && e.code === 'KeyR' && performance.now() - this.restartOffered > 500) this.restart();
  }

  private pause(on: boolean): void {
    if (this.screen !== 'race' || on === this.paused || (on && this.stage === 'done')) return;
    if (!on) {
      this.closePause();
      return;
    }
    this.paused = true;
    this.controls.enabled = false;
    this.pauseBox.hidden = false;
    this.hud.el.inert = true;
    this.audio.setPaused(true);
    this.resumeButton.focus();
    this.callbacks.onPause(true);
  }

  private closePause(): void {
    if (!this.paused) return;
    this.paused = false;
    this.pauseBox.hidden = true;
    this.hud.el.inert = false;
    this.controls.enabled = this.screen === 'race';
    this.audio.setPaused(false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.callbacks.onPause(false);
  }

  private restart(): void {
    this.closePause();
    this.callbacks.onRestart();
  }

  private toMenu(): void {
    this.closePause();
    this.callbacks.onMenu();
  }

  private trapFocus(e: KeyboardEvent): void {
    if (e.key !== 'Tab') return;
    const all = [...this.pauseBox.querySelectorAll('button'), this.soundButton];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    all[(i + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
  }

  private profile(): PlayerProfile {
    return { name: this.save.profile.name.trim() || 'You', look: { ...this.save.profile.look } };
  }

  private setTouch(on: boolean): void {
    this.hud.touch = on;
    this.root.classList.toggle('touch', on);
  }

  private showMuted(): void {
    this.soundButton.classList.toggle('muted', this.audio.muted);
    this.soundButton.setAttribute('aria-pressed', String(this.audio.muted));
    this.soundButton.setAttribute('aria-label', this.audio.muted ? 'Sound is off. Turn it on' : 'Mute');
    this.soundButton.title = this.audio.muted ? 'Turn sound on' : 'Mute';
  }

  /** Sliders and colour pickers fire continuously; storage doesn't need every step. */
  private persist(): void {
    clearTimeout(this.writeTimer);
    this.writeTimer = window.setTimeout(() => this.flush(), 250);
  }

  private flush(): void {
    clearTimeout(this.writeTimer);
    writeSave(this.save);
  }
}
