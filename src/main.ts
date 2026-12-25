import '@fontsource/bangers/400.css';
import '@fontsource/comic-neue/400.css';
import '@fontsource/comic-neue/700.css';
import '@fontsource/comic-neue/700-italic.css';
import './styles.css';
import './premium.css';
import './versus.css';
import './result.css';
import './phone.css';
import { loadRemainingArt, wantArt } from './view/cardArt';
import { HEROES, heroKey } from './view/heroes';
import { boot as screen } from './ui/bootScreen';
import { Game } from './game/Game';
import { QA } from './utils/qa';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');

if (!canvas) {
  throw new Error('Missing #game-canvas element.');
}

// Cards and table labels are painted to canvases once and cached, so the comic
// lettering must be loaded before the first card is drawn.
async function boot(el: HTMLCanvasElement): Promise<Game> {
  // The title needs the lettering, the two decks on the table and the four candidates. Card pictures follow while it is
  // read. A missing picture settles at once; the limit is for a stalled one.
  await Promise.race([
    Promise.all([
      document.fonts.load('400 48px "Bangers"'),
      document.fonts.load('700 20px "Comic Neue"'),
      document.fonts.load('italic 700 20px "Comic Neue"'),
      wantArt(['back:alarm', 'back:arsenal', ...HEROES.map((h) => `hero:${heroKey({ id: h.id, look: 'm' })}`)], (part) => screen.progress(part)),
    ]),
    new Promise((resolve) => setTimeout(resolve, 20000)),
  ]);
  const game = new Game(el);
  game.start();
  screen.hide();
  void loadRemainingArt();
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

// Test hooks exist from the first script tick: until the game has booted (fonts and title pictures),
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
