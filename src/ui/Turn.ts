// Phones play sideways. The notice itself (#turn) is in index.html, shown by a media query alone, so it is up before
// this script arrives. Keep UPRIGHT the same as the query there. Tablets and narrow desktop windows are left alone.

const UPRIGHT = '(pointer: coarse) and (orientation: portrait) and (max-width: 599px)';

type LockableOrientation = ScreenOrientation & { lock?: (to: 'landscape') => Promise<void> };

/** Knows whether a phone is held upright, blocks the game meanwhile, and offers to turn the picture where the browser can. */
export class Turn {
  private readonly query = window.matchMedia(UPRIGHT);
  private waiting: (() => void)[] = [];
  private readonly apply = () => {
    const app = document.querySelector<HTMLElement>('#app');
    if (app) app.inert = this.upright; // no key or screen reader reaches the match behind the notice
    this.onChange(this.upright);
    if (this.upright) return;
    this.waiting.forEach((go) => go());
    this.waiting = [];
  };

  constructor(private readonly onChange: (upright: boolean) => void) {
    this.query.addEventListener('change', this.apply);
    const btn = document.querySelector<HTMLButtonElement>('#turn-btn');
    const screenTurn = screen.orientation as LockableOrientation | undefined;
    if (btn && screenTurn?.lock && document.fullscreenEnabled) {
      btn.hidden = false;
      btn.addEventListener('click', () => void this.turnScreen(btn, screenTurn));
    }
    if (this.upright) this.apply();
  }

  get upright(): boolean {
    return this.query.matches;
  }

  /** Resolves at once, or when the phone is next held sideways. */
  sideways(): Promise<void> {
    return this.upright ? new Promise((go) => this.waiting.push(go)) : Promise.resolve();
  }

  dispose(): void {
    this.query.removeEventListener('change', this.apply);
  }

  /** Browsers only turn the picture for a page that fills the screen. */
  private async turnScreen(btn: HTMLButtonElement, orientation: LockableOrientation): Promise<void> {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await orientation.lock!('landscape');
    } catch {
      btn.hidden = true; // this browser refuses: turning the phone is the only way
      if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    }
  }
}
