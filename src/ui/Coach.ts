import type { GameState } from '../rules/types';
import { STEPS, type Step, type Target } from '../systems/tutorial';

/** Parts of the page the note should keep clear of, and how much each one matters. */
const KEEP_CLEAR: [string, number][] = [
  ['#card-menu:not([hidden])', 12],
  ['#actions button', 8],
  ['#combat', 6],
  ['#modal .modal-card', 6],
  ['#menu-btn', 12],
  ['.hand-card', 4],
  ['.chip', 2],
  ['#log', 1],
];
const GAP = 10;

const visible = (el: Element | null): el is HTMLElement => !!el && el.getClientRects().length > 0;

/** Training Day's note and the ring around what it talks about. */
export class Coach {
  private readonly note = document.createElement('section');
  private readonly ring = document.createElement('div');
  private step: Step | null = null;
  private state: GameState | null = null;
  private placed = '';
  private timer = 0;

  constructor(
    parent: HTMLElement,
    private readonly onNext: () => void,
    private readonly onSkip: () => void,
  ) {
    this.note.id = 'coach';
    this.note.setAttribute('aria-label', 'Tutorial');
    this.ring.id = 'coach-ring';
    this.ring.setAttribute('aria-hidden', 'true');
    this.note.hidden = this.ring.hidden = true;
    parent.append(this.ring, this.note);
  }

  show(step: Step, index: number, reading: boolean, s: GameState): void {
    this.state = s;
    const next = this.note.querySelector<HTMLElement>('[data-default]');
    if (step === this.step) {
      if (!reading) next?.remove(); // read: the rivals act now
      return; // its text is about the moment it opened
    }
    this.step = step;
    const text = typeof step.text === 'string' ? step.text : step.text(s);
    this.note.innerHTML = `
      <div role="status"><h2></h2><p></p></div>
      <div class="coach-bar"><span>${index + 1} / ${STEPS.length}</span><button type="button" data-skip>Skip tutorial</button>${
        reading ? '<button type="button" class="primary" data-default>Next</button>' : ''
      }</div>`;
    this.note.querySelector('h2')!.textContent = step.title;
    this.note.querySelector('p')!.textContent = text;
    this.note.querySelector('[data-skip]')!.addEventListener('click', () => this.onSkip());
    this.note.querySelector('[data-default]')?.addEventListener('click', () => this.onNext());
    this.note.hidden = false;
    document.body.classList.add('coached');
    this.placed = '';
    window.clearInterval(this.timer);
    // cards fly, menus open and the window turns: keep up with them
    this.timer = window.setInterval(() => this.place(), 80);
    this.place();
  }

  hide(): void {
    window.clearInterval(this.timer);
    this.step = this.state = null;
    this.note.hidden = this.ring.hidden = true;
    document.body.classList.remove('coached');
  }

  private find(t: Target | undefined): HTMLElement | null {
    if (!t || !this.state) return null;
    if ('sel' in t) {
      const el = document.querySelector(t.sel);
      return visible(el) ? el : null;
    }
    const uid = this.state.players[0].hand.find((u) => this.state!.cards[u] === t.card);
    const card = document.querySelector<HTMLElement>(`.hand-card[data-uid="${uid}"]`);
    if (!visible(card)) return null;
    const button = card.classList.contains('selected') ? document.querySelector('#card-menu .menu-actions button') : null;
    return visible(button) ? button : card;
  }

  private place(): void {
    const target = this.find(this.step?.target);
    const card = target?.classList.contains('hand-card') ?? false;
    if (card) {
      // the hand scrolls sideways on a phone
      const box = target!.parentElement!.getBoundingClientRect();
      const r = target!.getBoundingClientRect();
      if (r.left < box.left - 1 || r.right > box.right + 1) target!.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
    const r = target?.getBoundingClientRect();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const others = KEEP_CLEAR.flatMap(([sel, weight]) => [...document.querySelectorAll(sel)].filter(visible).map((el) => ({ r: el.getBoundingClientRect(), weight })));
    const key = [w, h, this.step?.id, this.note.offsetHeight, ...(r ? [r.left, r.top, r.width, r.height] : []), ...others.flatMap((o) => [o.r.left, o.r.top, o.r.height])].map((v) => (typeof v === 'number' ? Math.round(v) : v)).join();
    if (key === this.placed) return;
    this.placed = key;

    this.ring.hidden = !r;
    if (r) {
      const pad = 5;
      Object.assign(this.ring.style, {
        left: `${Math.max(1, r.left - pad)}px`,
        top: `${Math.max(1, r.top - pad)}px`,
        width: `${Math.min(w - 2, r.right + pad) - Math.max(1, r.left - pad)}px`,
        height: `${Math.min(h - 2, r.bottom + pad) - Math.max(1, r.top - pad)}px`,
      });
    }

    // try a grid of spots: never on the target, off everything else if possible, then close by
    const nw = this.note.offsetWidth;
    const nh = this.note.offsetHeight;
    const aim = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: w / 2, y: h * 0.4 };
    const hides = (x: number, y: number, q: DOMRect, gap: number) =>
      Math.max(0, Math.min(x + nw, q.right + gap) - Math.max(x, q.left - gap)) * Math.max(0, Math.min(y + nh, q.bottom + gap) - Math.max(y, q.top - gap));
    let best = { score: Infinity, x: 8, y: 8 };
    for (let i = 0; i <= 24; i++) {
      for (let j = 0; j <= 32; j++) {
        const x = 8 + ((w - 16 - nw) * i) / 24;
        const y = 8 + ((h - 16 - nh) * j) / 32;
        let score = Math.hypot(x + nw / 2 - aim.x, y + nh / 2 - aim.y);
        if (r) score += 40 * hides(x, y, r, GAP);
        for (const o of others) score += o.weight * hides(x, y, o.r, 4);
        if (score < best.score) best = { score, x, y };
      }
    }
    this.note.style.left = `${best.x}px`;
    this.note.style.top = `${best.y}px`;
  }
}
