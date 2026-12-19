import '@fontsource/bangers/400.css';
import '@fontsource/comic-neue/400.css';
import '@fontsource/comic-neue/700.css';
import '@fontsource/comic-neue/700-italic.css';
import './styles.css';
import './premium.css';
import { loadCardArt } from './view/cardArt';
import { Game } from './game/Game';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');

if (!canvas) {
  throw new Error('Missing #game-canvas element.');
}

// Cards and table labels are painted to canvases once and cached, so the comic
// lettering must be loaded before the first card is drawn.
async function boot(el: HTMLCanvasElement): Promise<Game> {
  // fonts and card illustrations both feed the cached card canvases; load them together
  await Promise.race([
    Promise.all([
      document.fonts.load('400 48px "Bangers"'),
      document.fonts.load('700 20px "Comic Neue"'),
      document.fonts.load('italic 700 20px "Comic Neue"'),
      loadCardArt(),
    ]),
    new Promise((resolve) => setTimeout(resolve, 4000)),
  ]);
  const game = new Game(el);
  game.start();
  return game;
}

const booting = boot(canvas);

// Test hooks exist from the first script tick: until the game has booted (fonts and card art),
// each call waits for it and then forwards to the hooks the Game installs.
if (!window.__THREE_GAME_TEST_HOOKS__) {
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
