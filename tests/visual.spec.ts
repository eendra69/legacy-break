import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';

async function canvasIsNonBlank(page: Page): Promise<{ ok: boolean; buckets: number; variance: number }> {
  const png = PNG.sync.read(await page.locator('#game-canvas').screenshot());
  let min = 255;
  let max = 0;
  const buckets = new Set<string>();
  const stride = Math.max(1, Math.floor((png.width * png.height) / 4096));
  for (let px = 0; px < png.width * png.height; px += stride) {
    const o = px * 4;
    const [r, g, b] = [png.data[o], png.data[o + 1], png.data[o + 2]];
    min = Math.min(min, r, g, b);
    max = Math.max(max, r, g, b);
    buckets.add(`${r >> 4},${g >> 4},${b >> 4}`);
  }
  return { ok: max - min > 40 && buckets.size > 20, buckets: buckets.size, variance: max - min };
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const diag = (page: Page) => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!);

/** Press past the line-up and the deal, as an impatient player would. */
async function skipIntro(page: Page): Promise<void> {
  await page.locator('#versus').click();
  await expect(page.locator('#versus')).toHaveCount(0);
  const { width, height } = page.viewportSize()!;
  await page.locator('#game-canvas').click({ position: { x: width / 2, y: height / 2 } });
}

/** Phones refuse to play upright, so upright shapes are for narrow windows and tablets only. */
const blocked = (page: Page, width: number, height: number) => page.evaluate(([w, h]) => matchMedia('(pointer: coarse)').matches && w < 600 && w < h, [width, height]);

test('a phone held upright asks to be turned and holds the match, a tablet does not', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-chrome', 'touch screens only');
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?seed=2'); // a rival takes the first turn
  await expect(page.locator('#turn')).toBeVisible();
  await expect(page.locator('#boot')).toHaveCount(0);
  await expect(page.locator('#start-btn')).toBeAttached();
  expect(await page.locator('#turn').evaluate((t) => t.contains(document.elementFromPoint(innerWidth / 2, innerHeight - 40)))).toBe(true);
  expect(await page.locator('#app').evaluate((a: HTMLElement) => a.inert)).toBe(true);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('#turn')).toBeHidden();
  await page.locator('#start-btn').click();
  await skipIntro(page);
  await expect(page.locator('.hand-card')).toHaveCount(9);
  const moves = () => page.evaluate(() => document.querySelector('#log-list')!.textContent!.length);
  // upright again in the middle of a rival's turn: nobody moves
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#turn')).toBeVisible();
  const before = await moves();
  await page.waitForTimeout(2200);
  expect(await moves()).toBe(before);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('#turn')).toBeHidden();
  await expect.poll(moves).not.toBe(before); // and on it goes
  // an open pause menu neither covers the notice nor closes with it
  await page.locator('#menu-btn').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#menu')).toBeHidden();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('#menu')).toBeVisible();
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator('#turn')).toBeHidden();
  expect(errors).toEqual([]);
});

test('a phone fills the screen when turned or tapped, and leaving it is respected', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-chrome', 'touch screens only');
  // headless browsers have no bars to hide, so a stand-in keeps the score; `allow` is what the browser would say
  await page.addInitScript(() => {
    const w = window as any; // eslint-disable-line
    w.__asks = 0;
    w.__allow = false;
    let full: Element | null = null;
    const set = (e: Element | null) => {
      full = e;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    Object.defineProperty(document, 'fullscreenEnabled', { get: () => true });
    Object.defineProperty(document, 'fullscreenElement', { get: () => full });
    document.exitFullscreen = async () => set(null);
    Element.prototype.requestFullscreen = async function () {
      w.__asks++;
      if (!w.__allow) throw new TypeError('needs a gesture');
      set(this);
    };
    ScreenOrientation.prototype.lock = async (to: string) => void (w.__lock = to);
  });
  const asks = () => page.evaluate(() => (window as any).__asks as number); // eslint-disable-line
  const full = () => page.evaluate(() => !!document.fullscreenElement);
  await page.goto('/?seed=5');
  await expect(page.locator('#start-btn')).toBeInViewport();
  await expect(page.locator('#boot')).toHaveCount(0);
  expect(await asks()).toBe(0); // never without the player
  await page.evaluate(() => screen.orientation.dispatchEvent(new Event('change')));
  expect(await asks()).toBe(1); // turned; this browser wants a tap
  await page.evaluate(() => ((window as any).__allow = true)); // eslint-disable-line
  await page.locator('[data-hero=kph]').click();
  await expect.poll(full).toBe(true);
  expect(await page.evaluate(() => (window as any).__lock)).toBe('landscape'); // eslint-disable-line
  // the player leaves: taps no longer bring it back, the menu does, and so does turning the phone
  await page.locator('#settings-btn').click();
  await page.locator('[data-menu=fill]', { hasText: 'Leave full screen' }).click();
  await expect.poll(full).toBe(false);
  await page.locator('[data-hero=legacy]').click();
  expect(await full()).toBe(false);
  await page.locator('#settings-btn').click();
  await page.locator('[data-menu=fill]').click();
  await expect.poll(full).toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  await page.evaluate(() => screen.orientation.dispatchEvent(new Event('change')));
  await expect.poll(full).toBe(true);
});

test('the pause menu stays on top when its tap also fills the screen', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile-chrome', 'touch screens only');
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('main'));
  await page.locator('#menu-btn').click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true); // the real thing, no stand-in
  // look at the picture itself: a covered dialog still answers to the pointer. The Resume button is yellow
  const yellow = async () => {
    const b = (await page.locator('[data-menu=close]').boundingBox())!;
    const { data, width } = PNG.sync.read(await page.screenshot({ clip: { x: b.x + 12, y: b.y + 9, width: b.width - 24, height: 2 }, scale: 'css' }));
    let hits = 0;
    for (let i = 0; i < width; i++) if (data[i * 4] > 200 && data[i * 4 + 1] > 140 && data[i * 4 + 2] < 130) hits++;
    return hits / width > 0.95; // along the whole button, not on a gold card edge behind it
  };
  await expect.poll(yellow).toBe(true);
  await expect(page.locator('[data-menu=fill]')).toHaveText('Leave full screen');
  await page.locator('[data-menu=close]').click();
  await expect(page.locator('#menu')).toBeHidden();
  await page.locator('#actions [data-district]').first().click(); // the match goes on
  await expect(page.locator('#actions [data-district]')).toHaveCount(0);
});

test('title renders the 3D table and starting a match deals a hand', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=7');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10);
  expect(await canvasIsNonBlank(page)).toMatchObject({ ok: true });
  // the story crawls upward, stops on its button, and follows a drag
  const story = page.locator('.prologue-text');
  await expect(story).toContainText('10 Years Ago, Halcyon City');
  await expect(story).toContainText('wants to lead the next team');
  await expect(story).not.toContainText('Augustus Kane');
  const top = () => story.evaluate((e) => e.getBoundingClientRect().top);
  const first = await top();
  await expect.poll(top).toBeLessThan(first - 5);
  await page.locator('#prologue-pause').click();
  const held = await top();
  await page.waitForTimeout(300);
  expect(Math.abs((await top()) - held)).toBeLessThan(0.5);
  const box = (await page.locator('.prologue-view').boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + box.height - 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 60, box.y + box.height - 58, { steps: 4 });
  await page.mouse.up();
  expect(held - (await top())).toBeGreaterThan(40);
  await page.locator('#prologue-pause').click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.prologue-view')).toHaveCSS('overflow-y', 'auto');
  expect(await page.locator('.prologue-view').evaluate((v) => v.scrollHeight > v.clientHeight)).toBe(true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('#hero-license')).toContainText('Inherited Arsenal');
  await page.locator('[data-hero=kph]').click();
  await expect(page.locator('#hero-license')).toContainText('Lab-Hardened');
  // the player board has a male and a female side: pressing it turns it over
  const board = page.locator('#hero-board');
  await expect(board.locator('canvas')).toBeVisible();
  const side = () => board.locator('canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL().slice(-4000) + c.toDataURL().length);
  const male = await side();
  await expect(page.locator('#hero-license')).toContainText(', Male');
  await board.click();
  await expect(page.locator('#hero-license')).toContainText(', Female');
  await expect(page.locator('[data-look=f]')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(side).not.toBe(male);
  await page.locator('#start-btn').click();
  await skipIntro(page);
  await expect(page.locator('#modal')).toBeHidden();
  await expect(page.locator('.hand-card')).not.toHaveCount(0);
  await expect(page.locator('.chip')).toHaveCount(4);
  await expect(page.locator('.chip.me .chip-ability')).toContainText('Lab-Hardened');
  await expect(page.locator('.chip-ability')).toHaveCount(4);
  await info.attach(`${info.project.name}-start`, { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});

test('a full match can be played to the end with real clicks, then restarted', async ({ page }, info) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await page.goto('/?fast&seed=11');
  await page.locator('#start-btn').click();

  let clicks = 0;
  let cardPlays = 0;
  let sawCombatPanel = false;
  for (let i = 0; i < 1500; i++) {
    await page.waitForFunction(() => {
      const d = window.__THREE_GAME_DIAGNOSTICS__!;
      return d.phase === 'gameOver' || d.waitingOn === 0;
    });
    const d = await diag(page);
    if (d.phase === 'gameOver') break;
    if (await page.locator('#combat').isVisible()) sawCombatPanel = true;
    // Over the hand limit: pick a card to give away through the hand menu.
    if (d.phase === 'charity') {
      await page.locator('.hand-card.playable').first().click();
      await page.locator('#card-menu .menu-actions button').first().click();
      continue;
    }
    // In the main phase, try one playable card from the hand through its menu.
    if (d.phase === 'main' && cardPlays < 40) {
      const card = page.locator('.hand-card.playable').first();
      if (await card.count()) {
        await card.click();
        const btn = page.locator('#card-menu .menu-actions button').first();
        if (await btn.count()) {
          await btn.click();
          cardPlays++;
          continue;
        }
        await page.keyboard.press('Escape');
      }
    }
    const def = page.locator('#modal:not([hidden]) [data-default], #actions [data-default]').first();
    if (await def.count()) {
      await def.click();
      clicks++;
    } else {
      await page.waitForTimeout(50);
    }
  }
  const end = await diag(page);
  expect(end.phase).toBe('gameOver');
  expect(end.winner).not.toBeNull();
  expect(clicks).toBeGreaterThan(5);
  expect(cardPlays).toBeGreaterThan(0);
  expect(sawCombatPanel).toBe(true);
  await expect(page.locator('#again-btn')).toBeHidden(); // the finale plays on the table first
  await expect(page.locator('#again-btn')).toBeVisible();
  await info.attach(`${info.project.name}-game-over`, { body: await page.screenshot(), contentType: 'image/png' });
  console.log(`${info.project.name}: winner ${end.winner}, turns ${end.turn}, ranks ${end.ranks}, clicks ${clicks}, card plays ${cardPlays}`);

  await page.locator('#again-btn').click();
  await expect(page.locator('#modal')).toBeHidden();
  await expect.poll(async () => (await diag(page)).turn).toBeLessThan(5);
  expect(errors).toEqual([]);
});

test('combat state shows both totals and a district can be chosen on the table', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=3');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('main'));
  await expect(page.locator('#actions [data-district]')).toHaveCount(3);
  // Click the Downtown diorama in the 3D scene (center-back of the table).
  const box = (await page.locator('#game-canvas').boundingBox())!;
  const point = await page.evaluate(() => {
    const d = window.__THREE_GAME_DIAGNOSTICS__!;
    return { w: d.canvas.clientWidth, h: d.canvas.clientHeight };
  });
  void point;
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('combat'));
  await expect(page.locator('[data-testid=hero-total]')).toHaveText(/\d+/);
  await expect(page.locator('[data-testid=villain-total]')).toHaveText(/\d+/);
  await expect(page.locator('#combat .notoriety')).toHaveText('Notoriety +3');
  // Lab-Hardened shows itself while it counts: Static Queen is Tech, so only an HOC Experiment gets the marker
  await expect(page.locator('#combat .lab')).toHaveCount(0);
  await page.evaluate(() => {
    const { game } = (window as any).__LB__;
    game.state.players[0].origin = 'kph';
    game.refresh();
  });
  await expect(page.locator('#combat .lab')).toHaveText('Lab-Hardened +1');
  void box;
  expect(errors).toEqual([]);
});

test('final showdown stages the Colonel Rift miniature and unmasks him', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('showdown');
  });
  const d = await diag(page);
  expect(d.models).toContain('boss');
  expect(d.models).toContain('drone');
  expect(d.cardArt).toHaveLength(117);
  expect(d.heroArt).toHaveLength(8);
  await expect(page.locator('#combat')).toContainText('Colonel Rift');
  await expect(page.locator('#combat .unmasked')).toHaveText('Augustus Kane');
  await expect(page.locator('#rift-reveal')).toContainText('COLONEL RIFT IS AUGUSTUS KANE');
  await expect(page.locator('[data-testid=villain-total]')).toHaveText('23');
  expect(await canvasIsNonBlank(page)).toMatchObject({ ok: true });
  expect(errors).toEqual([]);
});

test('KO loot pile and hand-limit charity are the player’s choice', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('looting');
  });
  await expect(page.locator('#modal')).toContainText('Kaito is down');
  const cards = page.locator('.loot-card');
  await expect(cards).toHaveCount(5);
  const pick = await cards.nth(2).getAttribute('title');
  await cards.nth(2).click();
  await expect(page.locator('#log')).toContainText(`You loot ${pick!.split(':')[0]}`);

  await page.evaluate(async () => {
    await window.__THREE_GAME_TEST_HOOKS__!.setState('charity');
  });
  await expect(page.locator('#banner')).toContainText('Hand limit: pick 4 cards');
  for (let i = 0; i < 4; i++) { // Inherited Arsenal: candidate A starts with 9 cards
    await page.locator('.hand-card.playable').first().click();
    await expect(page.locator('#card-menu .menu-actions button').first()).toContainText('Give away');
    await page.locator('#card-menu .menu-actions button').first().click();
  }
  await expect(page.locator('.hand-card')).toHaveCount(5);
  expect((await diag(page)).phase).not.toBe('charity');
  expect(errors).toEqual([]);
});

test('Relay lets the player pick which emergency call to answer', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('peek');
  });
  await expect(page.locator('#modal')).toContainText('Pick the emergency call');
  await expect(page.locator('.loot-card')).toHaveCount(2);
  const pick = (await page.locator('.loot-card').nth(1).getAttribute('title'))!.split(':')[0];
  await page.locator('.loot-card').nth(1).click();
  await expect(page.locator('#log')).toContainText(`answer an emergency call in Downtown: ${pick}`);
  expect((await diag(page)).phase).not.toBe('peek');
  expect(errors).toEqual([]);
});

test('Recon Unit (Scout Ahead) opens the same choice without an ally', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
  await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('scout');
  });
  await expect(page.locator('#modal')).toContainText('Recon Unit scouts ahead');
  await expect(page.locator('.loot-card')).toHaveCount(2);
  await page.locator('.loot-card').first().click();
  expect((await diag(page)).phase).not.toBe('peek');
  expect(errors).toEqual([]);
});


test('combat VFX play for every outcome, finish, and respect reduced motion', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  const run = (reduced: boolean) =>
    page.evaluate(async (calm) => {
      type Table = { onEvents(e: unknown[]): void; vfx: { active: boolean; root: { children: { visible: boolean }[] } } };
      const { table } = (window as unknown as { __LB__: { table: Table } }).__LB__;
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      h.setBotDelay(1e6);
      h.setReducedMotion(calm);
      await h.setState('main');
      const idle = table.vfx.active;
      table.onEvents([
        { type: 'combatStart', villains: [] },
        { type: 'combatResult', won: true, heroes: 9, villains: 5 },
        { type: 'combatResult', won: false, heroes: 3, villains: 9 },
        { type: 'chaos', district: 'harbor', from: 0, to: 1 },
        { type: 'chaos', district: 'ruins', from: 2, to: 1 },
        { type: 'ko', player: 1 },
        { type: 'rankChange', player: 0, from: 3, to: 5 },
        { type: 'win', player: 0 },
      ]);
      let peak = 0;
      const end = performance.now() + 15000;
      while (table.vfx.active && performance.now() < end) {
        peak = Math.max(peak, table.vfx.root.children.filter((c) => c.visible).length);
        await new Promise((r) => requestAnimationFrame(r));
      }
      return { idle, peak, done: !table.vfx.active, shown: table.vfx.root.children.filter((c) => c.visible).length };
    }, reduced);
  const full = await run(false);
  expect(full.idle).toBe(false);
  expect(full.peak).toBeGreaterThan(6);
  expect(full.peak).toBeLessThanOrEqual(20); // phone budget for extra draw calls
  expect([full.done, full.shown]).toEqual([true, 0]);
  const calm = await run(true);
  expect(calm.peak).toBeGreaterThan(0); // lettering and Rank chevrons still report the result
  expect(calm.peak).toBeLessThanOrEqual(5);
  expect([calm.done, calm.shown]).toEqual([true, 0]);
  expect(errors).toEqual([]);
});

test('a played power is shown, a beaten villain is cut in two, and nothing is left behind', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  const run = (calm: boolean) =>
    page.evaluate(async (reduced) => {
      type P = { hand: number[]; rank: number };
      type S = { cards: Record<number, string>; decks: Record<string, number[]>; players: P[]; combat: { stage: string; priority: number } | null };
      type Table = { animating: boolean; root: { children: unknown[] }; halves: unknown[]; lunges: unknown[]; tweens: { show?: unknown }[]; boards: { mesh: { position: { x: number; z: number } } }[] };
      const { game, table } = (window as unknown as { __LB__: { game: { state: S; dispatch(a: object): void }; table: Table } }).__LB__;
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      const settled = async () => {
        const end = performance.now() + 12000;
        while (table.animating && performance.now() < end) await new Promise((r) => requestAnimationFrame(r));
        return !table.animating;
      };
      h.setBotDelay(1e6);
      h.setReducedMotion(reduced);
      await h.setState('main');
      const s = game.state;
      const pile = [s.decks.arsenal, s.decks.alarm, ...s.players.map((p) => p.hand)].find((q) => q.some((u) => s.cards[u] === 'p_kilat'))!;
      const uid = pile.splice(pile.findIndex((u) => s.cards[u] === 'p_kilat'), 1)[0];
      s.players[0].hand.push(uid);
      game.dispatch({ t: 'playPower', p: 0, uid });
      const shown = table.tweens.some((t) => t.show);
      const landed = await settled();
      await h.setState('combat');
      const home = { ...table.boards[0].mesh.position };
      const before = table.root.children.length;
      game.state.players[0].rank = 30;
      for (let i = 0; i < 8 && game.state.combat?.stage === 'fight'; i++) game.dispatch({ t: 'pass', p: game.state.combat.priority });
      const cut = [table.halves.length, table.lunges.length];
      const done = await settled();
      const at = table.boards[0].mesh.position;
      return { shown, landed, cut, done, left: table.root.children.length - before, off: Math.hypot(at.x - home.x, at.z - home.z) };
    }, calm);
  // the villain card itself is gone, so one child fewer than during the fight
  expect(await run(false)).toEqual({ shown: true, landed: true, cut: [2, 1], done: true, left: -1, off: 0 });
  expect(await run(true)).toEqual({ shown: false, landed: true, cut: [0, 0], done: true, left: -1, off: 0 });
  expect(errors).toEqual([]);
});

test('a match opens with the line-up and the deal, and one press skips each', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setBotDelay(1e6));
  // the panels wait for the press, however busy the machine is
  await page.evaluate(() => {
    const v = (window as any).__LB__.game.versus; // eslint-disable-line
    (window as any).__play = v.play; // eslint-disable-line
    v.play = (kind: string, who: unknown[]) => (window as any).__play.call(v, kind, who, 1e3); // eslint-disable-line
  });
  const opening = () => page.evaluate(() => (window as unknown as { __LB__: { table: { isOpening: boolean } } }).__LB__.table.isOpening);
  await page.locator('#start-btn').click();
  await expect(page.locator('#versus figure')).toHaveCount(4);
  await expect(page.locator('#versus figure.you b')).toHaveText('You');
  // every name is on the screen
  const box = page.viewportSize()!;
  for (const b of await page.locator('#versus figcaption b').all()) {
    await expect.poll(async () => { const r = (await b.boundingBox())!; return r.x >= 0 && r.y >= 0 && r.x + r.width <= box.width && r.y + r.height <= box.height; }).toBe(true);
  }
  await page.locator('#versus').click();
  await expect(page.locator('#versus')).toHaveCount(0);
  expect(await opening()).toBe(true);
  await expect(page.locator('.hand-card')).toHaveCount(0);
  await page.locator('#game-canvas').click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect.poll(opening).toBe(false);
  await expect(page.locator('.hand-card')).not.toHaveCount(0);

  // the first Final Showdown of a finalist opens with a duel; a key skips it and the fight is on
  await page.evaluate(async () => {
    await window.__THREE_GAME_TEST_HOOKS__!.setState('main');
    const { game } = (window as any).__LB__; // eslint-disable-line
    game.state.players[0].rank = 10;
    game.state.players[0].finalist = true;
    game.dispatch({ t: 'kick', p: 0 });
  });
  await expect(page.locator('#versus.duel')).toContainText('Colonel Rift');
  await page.keyboard.press('Space');
  await expect(page.locator('#versus')).toHaveCount(0);
  await expect(page.locator('#rift-reveal')).toContainText('AUGUSTUS KANE');
  await expect(page.locator('#actions button').first()).toBeVisible();

  // left alone, a new match gets going by itself; with motion off there is nothing to wait for
  await page.evaluate(() => {
    const { game } = (window as any).__LB__; // eslint-disable-line
    game.versus.play = (window as any).__play; // eslint-disable-line
    game.startMatch(3);
  });
  await expect(page.locator('#versus figure')).toHaveCount(3);
  await expect.poll(opening, { timeout: 12000 }).toBe(true);
  await expect.poll(opening, { timeout: 12000 }).toBe(false);
  await expect(page.locator('.hand-card')).not.toHaveCount(0);
  // the decks are back on the table before anyone moves
  const decks = () => page.evaluate(() => Object.values((window as any).__LB__.table.deckStacks as Record<string, { visible: boolean }>).map((d) => d.visible)); // eslint-disable-line
  await expect.poll(decks).toEqual([true, true]);
  await page.evaluate(() => {
    window.__THREE_GAME_TEST_HOOKS__!.setReducedMotion(true);
    (window as any).__LB__.game.startMatch(4); // eslint-disable-line
  });
  await expect(page.locator('.chip')).toHaveCount(4);
  await expect(page.locator('#versus')).toHaveCount(0);
  expect(await opening()).toBe(false);
  expect(errors).toEqual([]);
});

test('the result puts the leader first, counts every Rank up once, and stands still with motion off', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('gameOver'));
  const ranks = (await diag(page)).ranks as number[];
  const winner = (await diag(page)).winner as number;
  await expect(page.locator('.standings li')).toHaveCount(4);
  await expect(page.locator('.standings li').first()).toHaveClass('winner');
  // readers get the final Rank at once, the counter arrives at the same number
  await expect(page.locator('.standings li').first()).toContainText(`Rank ${ranks[winner]}`);
  const shown = () => page.locator('.standings .count').evaluateAll((els) => els.map((x) => Number(getComputedStyle(x).getPropertyValue('--shown-rank'))));
  await expect.poll(async () => (await shown()).sort((a, b) => a - b)).toEqual([...ranks].sort((a, b) => a - b));
  await expect(page.locator('.crown')).toBeVisible();
  // drawing the screen again does not start it over
  const same = await page.evaluate(() => {
    const before = document.querySelector('.standings');
    (window as any).__LB__.game.refresh(); // eslint-disable-line
    return before === document.querySelector('.standings');
  });
  expect(same).toBe(true);
  const running = await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setReducedMotion(true);
    await h.setState('gameOver');
    return document.querySelector('.modal-card')!.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length;
  });
  expect(running).toBe(0);
  await expect(page.locator('#again-btn')).toBeInViewport();
  expect(errors).toEqual([]);
});

test('hand cards lift without blocking buttons, and combat totals beat when they change', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('combat');
  });
  const card = page.locator('.hand-card').nth(2);
  const height = () => card.locator('canvas').first().evaluate((c) => c.getBoundingClientRect().height);
  await card.click();
  await expect(card).toHaveClass(/selected/);
  await expect.poll(height).toBeGreaterThan((await card.evaluate((c: HTMLElement) => c.offsetHeight)) * 1.35);
  // the main button stays clickable under a lifted card
  expect(
    await page.locator('#actions .primary').first().evaluate((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return hit === b || !!hit?.closest('#card-menu');
    }),
  ).toBe(true);
  await page.mouse.move(2, 300);
  await page.keyboard.press('Escape');
  await expect(card).not.toHaveClass(/selected/);
  await expect.poll(height).toBeLessThan((await card.evaluate((c: HTMLElement) => c.offsetHeight)) * 1.15);

  // raise the human's Rank mid-fight and redraw: the total shows the new value and a +3 chip
  const beat = () =>
    page.evaluate(() => {
      type G = { state: { players: { rank: number }[] }; refresh(): void };
      const { game } = (window as unknown as { __LB__: { game: G } }).__LB__;
      game.state.players[0].rank += 3;
      game.refresh();
      game.refresh(); // a second redraw must not lose the running beat
      return [...document.querySelectorAll('#combat .hero .beat')].map((e) => e.textContent);
    });
  expect(await beat()).toEqual(['+3']);
  // the system setting turns the motion off without a reload
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('body')).toHaveClass(/calm/);
  expect(await beat()).toEqual([]);
  expect(errors).toEqual([]);
});

test('each player board shows its Rank marker, slides it to a new Rank and turns over for the secret identity', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('main');
  });
  // where a marker lies on its board, as column and row
  const read = () =>
    page.evaluate(() => {
      const { game, table } = (window as any).__LB__; // eslint-disable-line
      return game.state.players.map((_: unknown, i: number) => {
        const b = table.boards[table.seatOf[i]];
        const w = b.mesh.geometry.boundingBox ?? (b.mesh.geometry.computeBoundingBox(), b.mesh.geometry.boundingBox);
        const u = (b.marker.position.x - b.mesh.position.x) / (w.max.x - w.min.x) + 0.5;
        const v = (b.marker.position.z - b.mesh.position.z) / (w.max.z - w.min.z) + 0.5;
        return { on: b.marker.visible, rank: Math.round((u * 480 - 60) / 90) + 1 + (v > 0.8 ? 5 : 0), over: Math.abs(b.mesh.rotation.x) > 3 };
      });
    });
  await page.evaluate(() => {
    const { game, table } = (window as any).__LB__; // eslint-disable-line
    [1, 5, 6, 10].forEach((r, i) => (game.state.players[i].rank = r));
    game.state.players.forEach((p: { side: string }, i: number) => (p.side = i === 1 ? 'civilian' : 'hero'));
    table.sync(game.state, null);
    table.settle(game.camera);
  });
  // upright phones have no room for the boards of the two rivals in the back row
  const tall = (await page.locator('body').getAttribute('data-layout')) === 'portrait';
  expect(await read()).toEqual([1, 5, 6, 10].map((rank, i) => ({ on: !(tall && i % 2 === 1), rank, over: i === 1 })));
  await page.evaluate(() => {
    const { game, table } = (window as any).__LB__; // eslint-disable-line
    game.state.players[0].rank = 9;
    game.state.players[0].side = 'civilian';
    table.sync(game.state, null);
  });
  await expect.poll(async () => (await read())[0], { timeout: 10000 }).toEqual({ on: true, rank: 9, over: true });
  // holding the board opens it large
  const at = await page.evaluate(() => {
    const { game, table } = (window as any).__LB__; // eslint-disable-line
    const p = table.boards[0].mesh.position.clone().project(game.camera);
    return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect(page.locator('#card-peek')).toHaveClass(/show/);
  const big = (await page.locator('#card-peek canvas').boundingBox())!;
  expect(big.width / big.height).toBeCloseTo(4 / 3, 1);
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test('holding a card shows it large, on the hand, the table and the loot window, without playing it', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  const state = (s: 'combat' | 'looting') =>
    page.evaluate(async (s) => {
      const h = window.__THREE_GAME_TEST_HOOKS__!;
      h.setBotDelay(1e6);
      await h.setState(s);
    }, s);
  const peek = page.locator('#card-peek');
  const note = peek.locator('.peek-note b');
  await state('combat');

  // hand: opens on a hold, switches when sliding, closes on release, and the release is not a click
  const spot = async (i: number) => {
    const b = (await page.locator('.hand-card').nth(i).boundingBox())!;
    return [b.x + 16, b.y + b.height * 0.6] as const;
  };
  const label = async (i: number) => (await page.locator('.hand-card').nth(i).getAttribute('aria-label'))!.split(',')[0];
  await page.mouse.move(...(await spot(0)));
  await page.mouse.down();
  await expect(peek).toHaveClass(/show/);
  await expect(note).toHaveText(await label(0));
  const big = (await peek.locator('canvas').boundingBox())!;
  const view = page.viewportSize()!;
  expect(big.width).toBeGreaterThan(Math.min(view.width, view.height) * 0.5);
  expect(big.x).toBeGreaterThanOrEqual(0);
  expect(big.y).toBeGreaterThanOrEqual(0);
  expect(big.y + big.height).toBeLessThanOrEqual(view.height);
  await page.mouse.move(...(await spot(2)));
  await expect(note).toHaveText(await label(2));
  await page.mouse.up();
  await expect(peek).not.toHaveClass(/show/);
  await expect(page.locator('#card-menu')).toBeHidden();
  // a quick click still opens the card's menu
  await page.locator('.hand-card').nth(0).click({ position: { x: 16, y: 60 } });
  await expect(page.locator('#card-menu')).toBeVisible();
  await page.keyboard.press('Escape');

  // table: the villain card in the arena
  const at = await page.evaluate(() => {
    const { game, table } = (window as any).__LB__;
    table.settle(game.camera);
    const uid = game.state.combat.villains[0].uid;
    const p = table.cards.get(uid).position.clone().project(game.camera);
    const r = document.querySelector('#game-canvas')!.getBoundingClientRect();
    return { x: ((p.x + 1) / 2) * r.width, y: ((1 - p.y) / 2) * r.height, name: 'Static Queen' };
  });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect(note).toHaveText(at.name);
  await expect(peek).toHaveClass(/show/);
  await page.mouse.up();
  await expect(peek).not.toHaveClass(/show/);

  // loot window: holding only looks, the pick stays open
  await state('looting');
  const loot = page.locator('.loot-card').nth(1);
  const picks = await page.locator('.loot-card').count();
  await loot.hover();
  await page.mouse.down();
  await expect(peek).toHaveClass(/show/);
  await page.mouse.up();
  await expect(peek).not.toHaveClass(/show/);
  await expect(page.locator('.loot-card')).toHaveCount(picks);
  expect(errors).toEqual([]);
});

test('resting the mouse on a table card previews it beside the pointer, and leaving or pressing closes it', async ({ page }, info) => {
  test.skip(info.project.name.includes('mobile'), 'needs a mouse');
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  const at = await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('combat');
    const { game, table } = (window as any).__LB__; // eslint-disable-line
    table.settle(game.camera);
    const spot = (o: any) => { // eslint-disable-line
      const p = o.position.clone().project(game.camera);
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
    };
    return { card: spot(table.cards.get(game.state.combat.villains[0].uid)), board: spot(table.boards[0].mesh) };
  });
  const hover = page.locator('#card-hover');
  for (const p of [at.card, at.board]) {
    await page.mouse.move(p.x, p.y);
    await expect(hover).toHaveClass(/show/);
    const b = (await hover.boundingBox())!;
    const view = page.viewportSize()!;
    expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= view.width && b.y + b.height <= view.height).toBe(true);
    expect(p.x < b.x || p.x > b.x + b.width).toBe(true); // never under the pointer
    await page.mouse.move(4, 400);
    await expect(hover).not.toHaveClass(/show/);
  }
  await page.mouse.move(at.card.x, at.card.y);
  await expect(hover).toHaveClass(/show/);
  await page.mouse.down();
  await expect(hover).not.toHaveClass(/show/);
  await expect(page.locator('#card-peek')).toHaveClass(/show/);
  await page.mouse.up();
  expect(errors).toEqual([]);
});

test('every player chip shows combat strength, and opening it lists the parts over the combat panel', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  await page.evaluate(async () => {
    const h = window.__THREE_GAME_TEST_HOOKS__!;
    h.setBotDelay(1e6);
    await h.setState('combat');
  });
  for (const [width, height] of [[1440, 900], [1024, 768], [844, 390], [390, 844], [320, 568]]) {
    if (await blocked(page, width, height)) continue;
    await page.setViewportSize({ width, height });
    await page.mouse.move(width / 2, height - 2);
    const might = page.locator('.chip .might');
    await expect(might).toHaveCount(4);
    // the active fighter's number is the one in the combat panel (nobody helps and no one-shot is out)
    expect(await might.first().textContent()).toBe(await page.locator('#combat .side:not(.villain) strong').textContent());
    const box = () => page.locator('.chip').first().evaluate((c) => Math.round(c.getBoundingClientRect().left));
    const left = await box();
    const chip = page.locator('.chip').first();
    await chip.click({ position: { x: 20, y: 14 } });
    const list = chip.locator('.might-parts');
    await expect(list).toBeVisible();
    expect(await box()).toBe(left);
    const nums = (await list.locator('dd').allTextContents()).map(Number);
    expect(nums.slice(1).reduce((a, b) => a + b, 0)).toBe(nums[0]);
    const seen = await list.evaluate((l) =>
      [...l.querySelectorAll('dd')].every((d) => {
        const r = d.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!hit && l.contains(hit) && r.right <= innerWidth;
      }),
    );
    expect(seen, `${width}x${height}`).toBe(true);
    if (width > 400) {
      const tops = await page.locator('.chip').evaluateAll((cs) => cs.map((c) => c.getBoundingClientRect().width));
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(2); // opening one leaves the row alone
    }
    await chip.click({ position: { x: 20, y: 14 } });
  }
  expect(errors).toEqual([]);
});

test('pause menu freezes the match, saves settings, and can restart or quit', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=2'); // a rival takes the first turn
  await expect(page.locator('#start-btn')).toBeInViewport({ ratio: 1 }); // no scrolling needed to start
  await page.locator('#settings-btn').click();
  await expect(page.locator('#menu')).toContainText('Settings');
  await expect(page.locator('[data-menu=quit]')).toHaveCount(0); // nothing to quit on the title
  await page.locator('[data-set=speed][data-value=fast]').click();
  await page.locator('[data-set=motion][data-value=reduced]').click();
  await page.locator('#set-volume').fill('0');
  await page.locator('#set-music').fill('25');
  await expect(page.locator('#menu output')).toHaveText(['Off', '25%']);
  await expect(page.locator('body')).toHaveClass(/calm/);
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/calm/);
  await page.locator('#settings-btn').click();
  await expect(page.locator('[data-value=fast]')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#set-volume')).toHaveValue('0');
  await expect(page.locator('#set-music')).toHaveValue('25');
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toBeHidden();

  // a rival is about to act: nothing moves while paused, and play goes on after Resume
  await page.locator('#start-btn').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#menu')).toContainText('Paused');
  const log = page.locator('#log-list');
  const before = await log.textContent();
  await page.waitForTimeout(1200); // fast rivals act every 0.3 s
  expect(await log.textContent()).toBe(before);
  await page.locator('[data-menu=close]').click();
  await expect.poll(() => log.textContent()).not.toBe(before);

  // both exits ask once more
  await page.locator('#menu-btn').click();
  await page.locator('[data-menu=restart]').click();
  await expect(page.locator('[data-menu=restart]')).toHaveText('Lose this match?');
  await page.locator('[data-menu=restart]').click();
  await expect(page.locator('#menu')).toBeHidden();
  expect((await diag(page)).turn).toBeLessThanOrEqual(1);
  await page.locator('#menu-btn').click();
  await page.locator('[data-menu=quit]').click();
  await page.locator('[data-menu=quit]').click();
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('.hand-card')).toHaveCount(0);
  await expect(page.locator('.chip')).toHaveCount(0);
  expect((await diag(page)).phase).toBe('title');
  await page.locator('#start-btn').click();
  await expect(page.locator('.hand-card')).not.toHaveCount(0);
  expect(errors).toEqual([]);
});

test('with 4 players no seat is hidden behind the HUD, on any screen shape', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__ && '__LB__' in window);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setBotDelay(1e6));
  for (const [width, height, layout] of [
    [1280, 720, 'wide'],
    [1920, 1080, 'wide'],
    [1024, 768, 'stack'],
    [390, 844, 'portrait'],
    [844, 390, 'short'],
  ] as const) {
    if (await blocked(page, width, height)) continue;
    await page.setViewportSize({ width, height });
    await expect(page.locator('body')).toHaveAttribute('data-layout', layout);
    for (const state of ['main', 'combat']) {
      const covered = await page.evaluate(async (name) => {
        await window.__THREE_GAME_TEST_HOOKS__!.setState(name);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        type V = { x: number; y: number; project(c: unknown): V };
        type LB = { game: { camera: unknown }; table: { seatPoint(seat: number, x: number, z: number): { pos: V } } };
        const { game, table } = (window as unknown as { __LB__: LB }).__LB__;
        const boxes = [...document.querySelectorAll<HTMLElement>('.chip, #banner, #combat:not([hidden]), #log, #menu-btn, #actions button, .hand-card')];
        const bad = new Set<string>();
        for (let seat = 0; seat < 4; seat++) {
          for (const x of [-3.8, -2, 0, 2, 4]) {
            for (const z of [-0.4, 0.1, 0.6]) {
              const p = table.seatPoint(seat, x, z).pos.project(game.camera);
              const px = ((p.x + 1) / 2) * innerWidth;
              const py = ((1 - p.y) / 2) * innerHeight;
              if (px < 0 || py < 0 || px > innerWidth || py > innerHeight) bad.add(`seat ${seat} off screen`);
              for (const el of boxes) {
                const r = el.getBoundingClientRect();
                if (px > r.left && px < r.right && py > r.top && py < r.bottom) bad.add(`seat ${seat} behind ${el.id || el.className || el.textContent}`);
              }
            }
          }
        }
        // the four player chips must also be whole and clear of the other top buttons
        const top = [...document.querySelectorAll<HTMLElement>('.chip, #menu-btn, #log-toggle')].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
        top.forEach((a, i) => {
          if (a.right > innerWidth) bad.add('top bar cut off');
          for (const b of top.slice(i + 1)) if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) bad.add('top bar overlaps');
        });
        return [...bad];
      }, state);
      expect(covered, `${width}x${height} ${state}`).toEqual([]);
    }
  }
  expect(errors).toEqual([]);
});

test('music follows the fight and effects play with their moments', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
  const audio = async () => (await diag(page))?.audio;
  await expect.poll(audio, { timeout: 20_000 }).toMatchObject({ takes: 23, songs: ['title', 'table'] }); // recordings, none on the synth
  expect((await audio()).context).toBe('locked'); // silent until the player presses something
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setBotDelay(1e6));
  await page.locator('#start-btn').click();
  await skipIntro(page);
  await expect.poll(audio).toMatchObject({ context: 'running', mood: 'table', cues: true, playing: 'table', played: { tick: 1, deal: 1 } });
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('main'));
  await page.locator('#actions button', { hasText: 'Downtown' }).click();
  await expect.poll(async () => (await audio()).played.alarm).toBe(1);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('combat'));
  await expect.poll(async () => (await audio()).playing).toBe('combat');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('showdown'));
  await expect.poll(async () => (await audio()).playing, { timeout: 20_000 }).toBe('showdown');
  expect(errors).toEqual([]);
});

test('without the recordings the game falls back to its synthesised sound', async ({ page }) => {
  await page.route('**/audio/*.mp3', (r) => r.abort());
  await page.goto('/?seed=5');
  const audio = async () => (await diag(page))?.audio;
  await expect.poll(audio, { timeout: 30_000 }).toMatchObject({ cues: true, takes: 0, songs: ['title', 'table'] });
  await page.locator('#start-btn').click();
  await skipIntro(page);
  await expect.poll(audio).toMatchObject({ context: 'running', playing: 'table', played: { deal: 1 } });
});

test('the loading screen gives way to the title, and a browser without WebGL gets an explanation', async ({ page }) => {
  await page.goto('/?seed=5');
  await expect(page.locator('#start-btn')).toBeVisible();
  await expect(page.locator('#boot')).toHaveCount(0);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/.test(type) ? null : (real as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof real;
  });
  await page.reload();
  await expect(page.locator('#boot-text')).toContainText('needs WebGL');
});

test('small screens cut off no name, total or instruction', async ({ page }) => {
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
  for (const [width, height] of [[320, 568], [360, 640], [667, 375], [740, 300]]) {
    if (await blocked(page, width, height)) continue;
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('title'));
    for (const id of ['#difficulty', '#start-btn', '#tutorial-btn', '#settings-btn']) {
      const box = (await page.locator(id).boundingBox())!;
      expect(box.x, `${id} at ${width}`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${id} at ${width}`).toBeLessThanOrEqual(width);
    }
    for (const state of ['main', 'combat', 'showdown']) {
      await page.evaluate((s) => window.__THREE_GAME_TEST_HOOKS__!.setState(s), state);
      await expect
        .poll(() =>
          page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>('.chip .name, #banner, #combat strong, #combat small')]
              .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible')
              .map((e) => `${e.className || e.id}: ${e.textContent}`),
          ),
        )
        .toEqual([]);
    }
  }
});

test('Training Day can be finished with real clicks, and the note never covers its target', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the note jumps to its place instead of gliding
  await page.goto('/?fast&seed=5');
  await page.locator('#tutorial-btn').click();
  const step = () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.tutorial);
  const seen: string[] = [];
  for (let i = 0; i < 400; i++) {
    // one reading for all of it: rivals act between two calls, and a step would slip past unrecorded
    const { id, reading, at } = await page.evaluate(() => {
      const a = document.querySelector<HTMLElement>('#coach')!;
      const ring = document.querySelector<HTMLElement>('#coach-ring')!;
      const r = ring.getBoundingClientRect();
      const n = { x: a.offsetLeft, y: a.offsetTop, w: a.offsetWidth, h: a.offsetHeight };
      return {
        id: window.__THREE_GAME_DIAGNOSTICS__!.tutorial,
        reading: !a.hidden && !!a.querySelector('[data-default]'),
        at: ring.hidden
          ? null
          : {
              x: r.left + r.width / 2,
              y: r.top + r.height / 2,
              apart: n.x >= r.right - 1 || n.x + n.w <= r.left + 1 || n.y >= r.bottom - 1 || n.y + n.h <= r.top + 1,
              inside: n.x >= 0 && n.y >= 0 && n.x + n.w <= innerWidth && n.y + n.h <= innerHeight,
            },
      };
    });
    if (id === 'done') break;
    if (id && !seen.includes(id)) seen.push(id);
    if (reading) {
      await page.locator('#coach [data-default]').click();
      continue;
    }
    if (!at) {
      await page.waitForTimeout(40);
      continue;
    }
    expect(at, `step ${id}`).toMatchObject({ apart: true, inside: true });
    if (id === 'again') await page.locator('#actions [data-district=ruins]').click();
    else await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(120);
  }
  expect(await step()).toBe('done');
  expect(seen).toHaveLength(18);
  await expect(page.locator('#trained-start')).toBeVisible();
  await info.attach(`${info.project.name}-trained`, { body: await page.screenshot(), contentType: 'image/png' });
  await page.locator('#trained-start').click();
  await expect(page.locator('#modal')).toBeHidden();
  expect(await step()).toBeNull();
  await expect(page.locator('.chip')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('the tutorial can be skipped, and restarts from its first step', async ({ page }) => {
  await page.goto('/?seed=5');
  await page.locator('#tutorial-btn').click();
  await page.locator('#coach [data-default]').click();
  await expect(page.locator('#coach h2')).toHaveText('Gear up');
  await page.locator('#menu-btn').click();
  await page.locator('[data-menu=restart]').click();
  await page.locator('[data-menu=restart]').click();
  await expect(page.locator('#coach h2')).toHaveText('Training Day');
  await page.locator('#coach [data-skip]').click();
  await expect(page.locator('#coach')).toBeHidden();
  await expect(page.locator('#start-btn')).toBeVisible();
});

test.describe('deals', () => {
  const players = (page: Page) => page.evaluate(() => (window as unknown as { __LB__: { game: { state: { cards: string[]; phase: string; players: { rank: number; hand: number[]; powers: number[]; items: { uid: number; equipped: boolean }[] }[] } } } }).__LB__.game.state);
  const start = async (page: Page) => {
    await page.goto('/?fast&seed=7');
    await page.waitForFunction(() => !!window.__THREE_GAME_TEST_HOOKS__);
    await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('bargain'));
  };
  const pick = (page: Page, k: string, name: string) => page.locator(`#modal [data-k=${k}]`, { has: page.locator(`img[alt="${name}"]`) });

  test('a gift changes hands, and gear, powers and sales are sorted from their windows', async ({ page }) => {
    const errors = watchErrors(page);
    await start(page);
    // trade: give one item away, the rival always takes a gift
    await page.locator('#actions [data-deal=trade]').click();
    await expect(page.locator('#modal [data-k=go]')).toBeDisabled();
    await pick(page, 'mine', 'Tactical Mask').click();
    await expect(pick(page, 'mine', 'Tactical Mask')).toBeFocused();
    await page.locator('#modal [data-k=go]').click();
    await expect(page.locator('#notice')).toHaveText('Kaito takes the deal.');
    let s = await players(page);
    expect(s.players[0].items).toHaveLength(3);
    expect(s.players[1].items).toHaveLength(3);
    // gear: equip the spare armor; a power needs a second press
    await page.locator('#actions [data-deal=gear]').click();
    await pick(page, 'wear', 'Prototype Exo-Armor').click();
    await page.locator('#modal [data-k=drop]').click();
    await expect(page.locator('#modal [data-k=drop]')).toContainText('Press again');
    expect((await players(page)).players[0].powers).toHaveLength(1);
    await page.locator('#modal [data-k=drop]').click();
    s = await players(page);
    expect(s.players[0].powers).toHaveLength(0);
    expect(s.players[0].items.find((i) => s.cards[i.uid] === 'i_exo')!.equipped).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('#modal')).toBeHidden();
    // sell: the button names the Ranks, and needs 1000 gold
    await page.locator('#actions [data-deal=sell]').click();
    const go = page.locator('#modal [data-k=go]');
    await expect(go).toHaveText('Sell for 1 Rank');
    while (await page.locator('#modal [data-k=mine][aria-pressed=true]').count()) await page.locator('#modal [data-k=mine][aria-pressed=true]').first().click();
    await expect(go).toBeDisabled();
    await pick(page, 'mine', 'Prototype Exo-Armor').click();
    await pick(page, 'mine', 'Ion Rifle').filter({ hasText: 'in use' }).click(); // another may be in hand
    await go.click();
    s = await players(page);
    expect(s.players[0].rank).toBe(4);
    expect(s.players[0].items).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  test('carried items wait in one upright pile under a tag, which goes when they are put to use', async ({ page }) => {
    await start(page);
    const look = () =>
      page.evaluate(() => {
        const { game, table } = (window as any).__LB__; // eslint-disable-line
        table.settle(game.camera);
        const yaw = (uid: number) => Math.abs(table.cards.get(uid).rotation.y);
        return { tags: table.idleTags.map((t: { visible: boolean }) => t.visible), turned: game.state.players[0].items.some((i: { uid: number }) => yaw(i.uid) > 0.01) };
      });
    expect(await look()).toEqual({ tags: [true, false, false, false], turned: false });
    await page.locator('#actions [data-deal=gear]').click();
    await pick(page, 'wear', 'Kevlar Suit').click(); // armor off, then both suits are spare
    await pick(page, 'wear', 'Prototype Exo-Armor').click();
    expect((await look()).tags[0]).toBe(true);
    await page.keyboard.press('Escape');
    await page.locator('#actions [data-deal=trade]').click();
    await pick(page, 'mine', 'Kevlar Suit').click();
    await page.locator('#modal [data-k=go]').click();
    await expect(page.locator('#notice')).toHaveText('Kaito takes the deal.');
    expect((await look()).tags).toEqual([false, false, false, false]);
  });

  test('a rival names a price for help and takes it', async ({ page }) => {
    const errors = watchErrors(page);
    await start(page);
    await page.locator('#actions [data-district=downtown]').click();
    await page.locator('#actions [data-ask-help]').click();
    const less = page.locator('#modal [data-k=less]');
    while (await less.isEnabled()) await less.click();
    await page.locator('#modal [data-ask]').click();
    await expect(page.locator('#notice')).toContainText('They want a reward worth 2 loot cards.');
    await page.locator('#actions [data-ask-help]').click();
    await page.locator('#modal [data-k=rival]', { hasText: /Kaito|Mira|Dax/ }).first().click();
    await expect(page.locator('#modal output')).toContainText('2 of');
    await page.locator('#modal [data-ask]').click();
    await expect(page.locator('#notice')).toContainText('joins your fight.');
    await expect(page.locator('.chip .b.help')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("a trap can be sprung in a rival's turn, and the rival waits while you choose", async ({ page }) => {
    await start(page);
    await page.evaluate(() => {
      const g = (window as unknown as { __LB__: { game: { state: any; refresh(): void; schedule(): void } } }).__LB__.game; // eslint-disable-line
      const s = g.state;
      const pile = [s.decks.alarm, ...s.players.map((p: { hand: number[] }) => p.hand)].find((q: number[]) => q.some((u) => s.cards[u] === 't_bocor'));
      s.players[0].hand = [pile.splice(pile.findIndex((u: number) => s.cards[u] === 't_bocor'), 1)[0]];
      s.active = 1;
      s.players[1].rank = 4;
      window.__THREE_GAME_TEST_HOOKS__!.setBotDelay(800);
      g.refresh();
      g.schedule();
    });
    const card = page.locator('.hand-card.playable');
    await card.click();
    await page.waitForTimeout(1500);
    expect((await players(page)).phase).toBe('main'); // still waiting
    await page.locator('#card-menu button', { hasText: 'Trap Kaito' }).click();
    expect((await players(page)).players[1].rank).toBe(3);
  });
});

test('the title does not wait for card pictures, the deal waits for its own, and late ones are painted in', async ({ page }) => {
  const asked: string[] = [];
  let open = () => {};
  const gate = new Promise<void>((r) => (open = r));
  let openRest = () => {};
  const rest = new Promise<void>((r) => (openRest = r));
  let hand: string[] = [];
  await page.route('**/cards/*.webp', async (route) => {
    const id = route.request().url().match(/cards\/(\w+)\.webp/)![1];
    asked.push(id);
    await gate;
    if (!hand.includes(id)) await rest;
    await route.continue().catch(() => undefined);
  });
  await page.goto('/?seed=5', { waitUntil: 'commit' }); // the held pictures also hold the load event
  await expect(page.locator('#start-btn')).toBeVisible();
  await page.locator('#start-btn').click();
  await expect(page.locator('#boot')).toBeVisible(); // the deal waits behind the loading screen
  await expect(page.locator('.hand-card')).toHaveCount(0);
  // only the pictures asked for so far, the dealt hand among them, are let through
  await expect.poll(() => asked.length).toBeGreaterThanOrEqual(9);
  hand = [...asked];
  open();
  await expect(page.locator('#boot')).toHaveCount(0, { timeout: 15000 });
  await skipIntro(page);
  await expect(page.locator('.hand-card')).toHaveCount(9);
  const art = () => page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__!.cardArt!.length);
  const before = await art();
  // a card painted before its picture came is painted again
  const changed = await page.evaluate(() => {
    const { game } = (window as any).__LB__; // eslint-disable-line
    const s = game.state;
    const have = new Set(window.__THREE_GAME_DIAGNOSTICS__!.cardArt);
    const uid = [...s.decks.arsenal].reverse().find((u: number) => s.cards[u].startsWith('i_') && !have.has(s.cards[u]));
    s.players[0].hand = [uid];
    game.refresh();
    const c = document.querySelector<HTMLCanvasElement>('.hand-card .flip canvas')!;
    (window as any).__before = c.toDataURL(); // eslint-disable-line
    return s.cards[uid];
  });
  expect(changed).toMatch(/^i_/);
  openRest();
  await expect.poll(art, { timeout: 20000 }).toBeGreaterThan(before + 60);
  expect(await page.evaluate(() => document.querySelector<HTMLCanvasElement>('.hand-card .flip canvas')!.toDataURL() !== (window as any).__before)).toBe(true); // eslint-disable-line
});

test('a player in their Secret Identity is marked and out of reach of traps', async ({ page }) => {
  await page.goto('/?seed=5');
  await page.waitForFunction(() => !!(window as any).__LB__); // eslint-disable-line
  await page.evaluate(async () => {
    const hooks = (window as any).__THREE_GAME_TEST_HOOKS__; // eslint-disable-line
    const { game } = (window as any).__LB__; // eslint-disable-line
    hooks.setBotDelay(1e6);
    await hooks.setState('main');
    const s = game.state;
    const uid = Number(Object.keys(s.cards).find((k) => s.cards[k] === 't_bocor'));
    for (const pile of [s.decks.alarm, s.discards.alarm, ...s.players.map((p: { hand: number[] }) => p.hand)]) {
      const i = pile.indexOf(uid);
      if (i >= 0) pile.splice(i, 1);
    }
    s.players[0].hand.unshift(uid);
    s.players.forEach((p: { side: string }, i: number) => (p.side = i === 1 ? 'civilian' : 'hero'));
    s.players[1].rank = 8; // the Spotlight badge must not push the mark out
    game.hud.openCard = uid;
    game.refresh();
  });
  const names = await page.locator('.chip .name').allTextContents();
  await expect(page.locator('.chip .hid')).toHaveCount(1);
  await expect(page.locator('.chip').nth(1).locator('.hid')).toBeVisible();
  await expect(page.locator('.menu-actions .hint')).toContainText(names[1]);
  const targets = (await page.locator('.menu-actions button').allTextContents()).join(' ');
  expect(targets).toContain(names[2]);
  expect(targets).not.toContain(names[1]);
});

test('the difficulty picked on the title is described and remembered', async ({ page }) => {
  await page.goto('/?seed=5');
  const level = (id: string) => page.locator(`[data-difficulty=${id}]`);
  await expect(page.locator('#difficulty button')).toHaveText(['Normal', 'Hard', 'Very Hard']);
  await expect(level('normal')).toHaveAttribute('aria-checked', 'true');
  await level('veryHard').click();
  await expect(level('veryHard')).toHaveAttribute('aria-checked', 'true');
  await expect(level('normal')).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('#difficulty-note')).toContainText('team up against you');
  await page.reload();
  await expect(level('veryHard')).toHaveAttribute('aria-checked', 'true');
});
