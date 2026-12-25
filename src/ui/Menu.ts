import { saveSettings, type Settings } from '../systems/settings';

export interface MenuCallbacks {
  /** Whether the game fills the screen; null where it cannot or need not. */
  fullScreen(): boolean | null;
  onFullScreen(): void;
  onChange(s: Settings): void;
  /** The effects slider was let go: play a short sample. */
  onSample(): void;
  onRestart(): void;
  onQuit(): void;
  onClose(): void;
}

const SLIDERS = { volume: 'Sound effects', music: 'Music' } as const;

const CHOICES = {
  speed: { label: 'Game speed', options: [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']] },
  motion: { label: 'Motion', options: [['system', 'Auto'], ['full', 'Full'], ['reduced', 'Reduced']] },
} as const;

/** Pause menu and settings. A native modal dialog: it traps focus and closes on Escape. */
export class Menu {
  private readonly dialog = document.createElement('dialog');
  private armed: HTMLButtonElement | null = null;

  constructor(
    parent: HTMLElement,
    private readonly settings: Settings,
    private readonly cb: MenuCallbacks,
  ) {
    this.dialog.id = 'menu';
    this.dialog.setAttribute('aria-labelledby', 'menu-title');
    parent.append(this.dialog);
    this.dialog.addEventListener('close', () => {
      if (!this.dialog.open) this.cb.onClose(); // still open: it was only raised, see below
    });
    // a page that fills the screen is laid over windows that were already open: put the menu back on top
    document.addEventListener('fullscreenchange', () => {
      if (!this.dialog.open) return;
      this.dialog.close();
      this.dialog.showModal();
      const fill = this.dialog.querySelector('[data-menu=fill]');
      if (fill) fill.textContent = this.fillLabel;
    });
    this.dialog.addEventListener('pointerdown', (e) => {
      if (e.target === this.dialog) this.close(); // the backdrop
    });
  }

  private get fillLabel(): string {
    return this.cb.fullScreen() ? 'Leave full screen' : 'Full screen';
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  open(inMatch: boolean): void {
    if (this.dialog.open) return;
    this.armed = null;
    this.dialog.innerHTML = `
      <div class="modal-card">
        <p class="kicker">${inMatch ? 'The match is paused' : 'Legacy Break'}</p>
        <h2 id="menu-title">${inMatch ? 'Paused' : 'Settings'}</h2>
        ${(['volume', 'music'] as const)
          .map(
            (k) => `<div class="setting">
          <label for="set-${k}">${SLIDERS[k]}</label>
          <div class="volume"><input id="set-${k}" data-level="${k}" type="range" min="0" max="100" step="5" value="${this.settings[k]}"><output for="set-${k}"></output></div>
        </div>`,
          )
          .join('')}
        ${(['speed', 'motion'] as const)
          .map(
            (k) => `<div class="setting"><span id="set-${k}">${CHOICES[k].label}</span>
          <div class="seg" role="radiogroup" aria-labelledby="set-${k}">${CHOICES[k].options
            .map(([v, text]) => `<button type="button" role="radio" data-set="${k}" data-value="${v}">${text}</button>`)
            .join('')}</div></div>`,
          )
          .join('')}
        <p class="hint">Auto follows the motion setting of your device.</p>
        <div class="menu-row">
          <button type="button" class="primary big" data-menu="close" autofocus>${inMatch ? 'Resume' : 'Done'}</button>
          ${
            inMatch
              ? `<button type="button" data-menu="restart" data-ask="Lose this match?">Restart</button>
          <button type="button" data-menu="quit" data-ask="Lose this match?">Quit to title</button>`
              : ''
          }
          ${this.cb.fullScreen() === null ? '' : `<button type="button" data-menu="fill">${this.fillLabel}</button>`}
        </div>
      </div>`;
    this.wire();
    this.dialog.showModal();
  }

  close(): void {
    this.dialog.close();
  }

  private wire(): void {
    for (const slider of this.dialog.querySelectorAll<HTMLInputElement>('[data-level]')) {
      const key = slider.dataset.level as 'volume' | 'music';
      const out = slider.nextElementSibling!;
      const show = () => (out.textContent = this.settings[key] ? `${this.settings[key]}%` : 'Off');
      show();
      slider.addEventListener('input', () => {
        this.settings[key] = Number(slider.value);
        show();
        this.changed();
      });
      if (key === 'volume') slider.addEventListener('change', () => this.cb.onSample());
    }

    const radios = this.dialog.querySelectorAll<HTMLButtonElement>('[data-set]');
    const mark = () =>
      radios.forEach((b) => b.setAttribute('aria-checked', String(this.settings[b.dataset.set as 'speed' | 'motion'] === b.dataset.value)));
    mark();
    radios.forEach((b) =>
      b.addEventListener('click', () => {
        Object.assign(this.settings, { [b.dataset.set!]: b.dataset.value });
        mark();
        this.changed();
      }),
    );
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-menu]').forEach((b) => b.addEventListener('click', () => this.press(b)));
  }

  /** Restart and Quit throw the match away, so they need a second press. */
  private press(b: HTMLButtonElement): void {
    const act = b.dataset.menu;
    if (b.dataset.ask && this.armed !== b) {
      if (this.armed) this.armed.textContent = this.armed.dataset.label!;
      this.armed = b;
      b.dataset.label = b.textContent!;
      b.textContent = b.dataset.ask;
      return;
    }
    this.close();
    if (act === 'restart') this.cb.onRestart();
    if (act === 'quit') this.cb.onQuit();
    if (act === 'fill') this.cb.onFullScreen();
  }

  private changed(): void {
    saveSettings(this.settings);
    this.cb.onChange(this.settings);
  }
}
