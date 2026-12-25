// Phones play sideways. The notice itself (#turn) is in index.html, shown by a media query alone, so it is up before
// this script arrives. Keep UPRIGHT the same as the query there. Tablets and narrow desktop windows are left alone.

const UPRIGHT = '(pointer: coarse) and (orientation: portrait) and (max-width: 599px)';

type LockableOrientation = ScreenOrientation & { lock?: (to: 'landscape') => Promise<void> };

/**
 * Knows whether a phone is held upright, blocks the game meanwhile, and fills the screen where the browser can.
 * Browsers grant full screen only in answer to the player: turning the phone counts in Chrome for Android, a tap counts
 * everywhere, so both ask. iPhones have no full screen for pages.
 */
export class Turn {
  private readonly query = window.matchMedia(UPRIGHT);
  private waiting: (() => void)[] = [];
  /** The player left full screen: only turning the phone or the menu brings it back. */
  private declined = false;
  private readonly orientation = screen.orientation as LockableOrientation | undefined;
  /** A phone whose browser can show a page without its bars. */
  readonly canFill = document.fullscreenEnabled && window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
  private readonly onTurned = () => {
    if (!this.orientation?.type.startsWith('landscape')) return;
    this.declined = false;
    void this.fill();
  };
  private readonly onTap = () => {
    if (!this.upright && !this.declined) void this.fill();
  };
  private readonly onFilled = () => {
    this.declined = !this.filled;
  };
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
    if (this.canFill) {
      this.orientation?.addEventListener('change', this.onTurned);
      document.addEventListener('click', this.onTap, true);
      document.addEventListener('fullscreenchange', this.onFilled);
      if (btn && this.orientation?.lock) {
        btn.hidden = false;
        btn.addEventListener('click', () => void this.turnScreen(btn));
      }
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
    this.orientation?.removeEventListener('change', this.onTurned);
    document.removeEventListener('click', this.onTap, true);
    document.removeEventListener('fullscreenchange', this.onFilled);
  }

  get filled(): boolean {
    return document.fullscreenElement !== null;
  }

  /** The menu's button. */
  toggleFill(): void {
    if (this.filled) void this.leave();
    else void this.fill();
  }

  /** Fill the screen and keep it sideways. False if the browser refused to turn or to fill. */
  private async fill(): Promise<boolean> {
    if (this.filled) return true;
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await this.orientation?.lock?.('landscape');
      return true;
    } catch {
      return false; // refused this time: the next tap asks again
    }
  }

  private async leave(): Promise<void> {
    if (this.filled) await document.exitFullscreen().catch(() => undefined);
  }

  /** The notice's button. Browsers only turn the picture for a page that fills the screen. */
  private async turnScreen(btn: HTMLButtonElement): Promise<void> {
    if (await this.fill()) return;
    btn.hidden = true; // this browser refuses: turning the phone is the only way
    await this.leave();
  }
}
