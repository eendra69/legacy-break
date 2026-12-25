/** One hero (or villain) in the line-up. */
export interface Fighter {
  name: string;
  title: string;
  art: string;
  color: string;
  /** Vertical focus of the picture, percent. */
  focus: number;
  you?: boolean;
}

/** Milliseconds the line-up stays, entrance included, and what its exit takes. */
const STAY = { intro: 2100, duel: 2300 };
const EXIT = 280;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Points of a comic burst, as a clip-path. */
const STAR = Array.from({ length: 28 }, (_, i) => {
  const a = (i / 28) * Math.PI * 2 - Math.PI / 2;
  const r = i % 2 ? 34 : i % 4 ? 44 : 50;
  return `${(50 + Math.cos(a) * r).toFixed(1)}% ${(50 + Math.sin(a) * r).toFixed(1)}%`;
}).join(',');

/**
 * The line-up before a match and the duel before the Final Showdown: comic panels slam in from
 * both sides. A tap or any key skips it; the match waits until it is gone.
 */
export class Versus {
  private el: HTMLElement | null = null;
  private timers: number[] = [];
  private done: (() => void) | null = null;
  private readonly onKey = (e: KeyboardEvent) => {
    if (['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) this.leave();
  };

  constructor(private readonly ui: HTMLElement) {}

  get isOpen(): boolean {
    return this.el !== null;
  }

  /** Resolves when the panels are gone, by themselves, by a tap, or through `skip`. */
  play(kind: 'intro' | 'duel', fighters: Fighter[], pace: number): Promise<void> {
    this.skip();
    const el = document.createElement('div');
    el.id = 'versus';
    el.className = `${kind} n${fighters.length}`;
    el.style.setProperty('--n', String(fighters.length));
    el.innerHTML = `
      <div class="vs-panels">${fighters
        .map(
          (f, i) => `
        <figure class="${f.you ? 'you' : ''}" style="--i:${i};--from:${i % 2 ? 1 : -1};--c:${f.color}">
          <img alt="" src="${f.art}" style="--focus:${f.focus}%" />
          <figcaption><b>${esc(f.name)}</b><small>${esc(f.title)}</small></figcaption>
        </figure>`,
        )
        .join('')}</div>
      ${kind === 'duel' ? '<i class="vs-bolt" aria-hidden="true"></i>' : ''}
      <div class="vs-star" aria-hidden="true"><i style="clip-path:polygon(${STAR})"></i><i style="clip-path:polygon(${STAR})"></i><strong>VS</strong></div>
      <p class="vs-head" role="status">${kind === 'duel' ? 'Final Showdown' : 'One team. One leader.'}</p>
      <p class="vs-skip">Tap to skip</p>`;
    el.addEventListener('click', () => this.leave());
    window.addEventListener('keydown', this.onKey, true);
    this.ui.append(el);
    this.el = el;
    this.timers.push(window.setTimeout(() => this.leave(), STAY[kind] * pace));
    return new Promise((r) => (this.done = r));
  }

  private leave(): void {
    if (!this.el || this.el.classList.contains('out')) return;
    this.el.classList.add('out');
    this.timers.push(window.setTimeout(() => this.skip(), EXIT));
  }

  /** Take it down at once. */
  skip(): void {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.timers = [];
    window.removeEventListener('keydown', this.onKey, true);
    this.el?.remove();
    this.el = null;
    const done = this.done;
    this.done = null;
    done?.();
  }
}
