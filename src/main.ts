import '@fontsource/bangers/400.css';
import '@fontsource/comic-neue/400.css';
import '@fontsource/comic-neue/700.css';
import '@fontsource/comic-neue/700-italic.css';
import './styles.css';
import './premium.css';
import { loadCardArt } from './view/cardArt';
import { Game } from './game/Game';
import { QA } from './utils/qa';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');

if (!canvas) {
  throw new Error('Missing #game-canvas element.');
}

// Cards and table labels are painted to canvases once and cached, so the comic
// lettering must be loaded before the first card is drawn.
async function boot(el: HTMLCanvasElement): Promise<Game> {
  // Fonts and card illustrations both feed the cached card canvases, so the game waits for them
  // behind the loading screen. A missing picture settles at once; the limit is for a stalled one.
  const bar = document.querySelector<HTMLElement>('#boot-bar i');
  await Promise.race([
    Promise.all([
      document.fonts.load('400 48px "Bangers"'),
      document.fonts.load('700 20px "Comic Neue"'),
      document.fonts.load('italic 700 20px "Comic Neue"'),
      loadCardArt((part) => {
        if (bar) bar.style.transform = `scaleX(${part})`;
      }),
    ]),
    new Promise((resolve) => setTimeout(resolve, 60000)),
  ]);
  const game = new Game(el);
  game.start();
  document.querySelector('#boot')?.remove();
  return game;
}

const booting = boot(canvas);

// Nothing else can tell the player why the page stays empty.
booting.catch((error: unknown) => {
  console.error(error);
  document.querySelector('#boot')?.classList.add('failed');
  const text = document.querySelector('#boot-text');
  if (!text) return;
  text.textContent = /webgl/i.test(String(error))
    ? 'This game needs WebGL. Turn on hardware acceleration in your browser settings, or try another browser.'
    : 'The game could not start. Please reload the page.';
});

// Test hooks exist from the first script tick: until the game has booted (fonts and card art),
// each call waits for it and then forwards to the hooks the Game installs.
if (QA && !window.__THREE_GAME_TEST_HOOKS__) {
  const real = () => booting.then(() => window.__THREE_GAME_TEST_HOOKS__!);
  window.__THREE_GAME_TEST_HOOKS__ = {
    seed: async (v) => (await real()).seed(v),
    setState: async (name) => (await real()).setState(name),
    setPausedForScreenshot: async (p) => (await real()).setPausedForScreenshot(p),
    setReducedMotion: async (e) => (await real()).setReducedMotion(e),
    hideDebugUi: async (h) => (await real()).hideDebugUi(h),
    setBotDelay: (ms) => void real().then((h) => h.setBotDelay(ms)),
  };
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    void booting.then((game) => game.dispose());
  });
}
