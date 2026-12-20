import { cardPicture } from '../view/cardArt';

/** A card as the close-up shows it. */
export interface PeekCard {
  key: string;
  name: string;
  kind: string;
  text: string;
  face: () => HTMLCanvasElement;
}

export interface PeekSources {
  /** The card under a page element (hand, loot window), if any. */
  fromElement(el: Element): PeekCard | null;
  /** The card on the 3D table at a screen point, if any. Touch is allowed to miss a little. */
  fromTable(x: number, y: number, touch: boolean): PeekCard | null;
  onOpen(): void;
}

/** Milliseconds a card must be held before it opens; shorter is a normal click. */
const HOLD = 300;
/** Pixels the pointer may drift during the hold; more means scrolling or dragging. */
const DRIFT = 10;
/** Milliseconds a mouse must rest on a table card before its preview opens. */
const REST = 180;

/** Rest the mouse on a table card for a preview. Hold any card to see it large; slide to another card to switch; let go to close. */
export class CardPeek {
  private readonly root = document.createElement('div');
  private press: { id: number; x: number; y: number; timer: number; card: PeekCard } | null = null;
  private shown: string | null = null;
  private readonly hover = document.createElement('div');
  private hovered: string | null = null;
  private rest = 0;
  /** The click that follows letting go must not play or pick the card. */
  private swallow = false;

  constructor(private readonly src: PeekSources) {
    this.root.id = 'card-peek';
    this.root.setAttribute('role', 'status');
    this.hover.id = 'card-hover';
    this.hover.setAttribute('aria-hidden', 'true'); // the hold opens the version that is read out
    document.getElementById('ui')!.append(this.root, this.hover);
    document.addEventListener('pointermove', (e) => this.hoverMove(e));
    document.documentElement.addEventListener('pointerleave', () => this.hoverEnd());
    window.addEventListener('wheel', () => this.hoverEnd(), { passive: true });

    document.addEventListener('pointerdown', (e) => this.down(e));
    document.addEventListener('pointermove', (e) => this.move(e));
    document.addEventListener('pointerup', (e) => e.pointerId === this.press?.id && this.release());
    document.addEventListener('pointercancel', (e) => e.pointerId === this.press?.id && this.release());
    window.addEventListener('blur', () => this.release());
    window.addEventListener(
      'click',
      (e) => {
        if (!this.swallow || e.detail === 0) return; // detail 0: keyboard or script, not this press
        this.swallow = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      },
      true,
    );
    // phones: a hold must not open the browser's own menu or start scrolling the hand
    document.addEventListener('contextmenu', (e) => this.press && e.preventDefault());
    document.addEventListener('touchmove', (e) => this.shown !== null && e.cancelable && e.preventDefault(), { passive: false });
  }

  private at(e: PointerEvent): PeekCard | null {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el) return null;
    return el.id === 'game-canvas' ? this.src.fromTable(e.clientX, e.clientY, e.pointerType !== 'mouse') : this.src.fromElement(el);
  }

  private hoverMove(e: PointerEvent): void {
    window.clearTimeout(this.rest);
    if (e.pointerType !== 'mouse' || e.buttons || this.press || (e.target as Element).id !== 'game-canvas') return this.hoverEnd();
    if (this.hovered !== null && this.src.fromTable(e.clientX, e.clientY, false)?.key !== this.hovered) this.hoverEnd();
    if (this.hovered === null) this.rest = window.setTimeout(() => this.hoverShow(e.clientX, e.clientY), REST);
  }

  private hoverShow(x: number, y: number): void {
    // the table may have changed, or a window opened, while the mouse rested
    const card = document.elementFromPoint(x, y)?.id === 'game-canvas' ? this.src.fromTable(x, y, false) : null;
    if (!card) return;
    const pic = cardPicture(card.face());
    this.hover.classList.toggle('board', pic.width > pic.height);
    this.hover.replaceChildren(pic);
    const { offsetWidth: w, offsetHeight: h } = this.hover;
    const gap = 36;
    this.hover.style.left = `${x < window.innerWidth / 2 ? Math.min(x + gap, window.innerWidth - w - 12) : Math.max(12, x - gap - w)}px`;
    this.hover.style.top = `${Math.max(12, Math.min(y - h / 2, window.innerHeight - h - 12))}px`;
    this.hover.classList.add('show');
    this.hovered = card.key;
  }

  private hoverEnd(): void {
    window.clearTimeout(this.rest);
    this.hovered = null;
    this.hover.classList.remove('show');
  }

  private down(e: PointerEvent): void {
    this.hoverEnd();
    this.swallow = false;
    if (this.press) return this.release(); // a second finger ends the close-up
    if (e.button !== 0) return;
    const card = this.at(e);
    if (!card) return;
    const timer = window.setTimeout(() => {
      this.swallow = true;
      this.show(card);
      this.src.onOpen();
    }, HOLD);
    this.press = { id: e.pointerId, x: e.clientX, y: e.clientY, timer, card };
  }

  private move(e: PointerEvent): void {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    if (this.shown === null) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRIFT) this.release();
      return;
    }
    const card = this.at(e);
    if (card && card.key !== this.shown) this.show(card);
  }

  private show(card: PeekCard): void {
    this.shown = card.key;
    const note = document.createElement('div');
    note.className = 'peek-note';
    for (const [tag, text] of [['b', card.name], ['small', card.kind], ['p', card.text]]) {
      const el = document.createElement(tag);
      el.textContent = text;
      note.append(el);
    }
    this.root.replaceChildren(cardPicture(card.face()), note);
    this.root.classList.add('show');
  }

  private release(): void {
    if (this.press) window.clearTimeout(this.press.timer);
    this.press = null;
    this.shown = null;
    this.root.classList.remove('show');
  }
}
