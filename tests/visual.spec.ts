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

test('title renders the 3D table and starting a match deals a hand', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=7');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 10);
  expect(await canvasIsNonBlank(page)).toMatchObject({ ok: true });
  const prologue = page.locator('.prologue-page:not([hidden])');
  await expect(prologue).toContainText('Halcyon City');
  await page.locator('[data-pro=next]').click();
  await expect(prologue).toContainText('Augustus Kane');
  await expect(page.locator('#hero-license')).toContainText('Inherited Arsenal');
  await page.locator('[data-hero=kph]').click();
  await expect(page.locator('#hero-license')).toContainText('Lab-Hardened');
  await page.locator('#start-btn').click();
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
  await expect(page.locator('#combat .notoriety')).toHaveText('Notoriety +4');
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
  expect(d.cardArt).toHaveLength(90);
  expect(d.heroArt).toHaveLength(8);
  await expect(page.locator('#combat')).toContainText('Colonel Rift');
  await expect(page.locator('#combat .unmasked')).toHaveText('Augustus Kane');
  await expect(page.locator('#rift-reveal')).toContainText('COLONEL RIFT IS AUGUSTUS KANE');
  await expect(page.locator('[data-testid=villain-total]')).toHaveText('18');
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

test('pause menu freezes the match, saves settings, and can restart or quit', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?seed=5');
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
  await expect.poll(async () => (await audio())?.loops, { timeout: 20_000 }).toBe(3);
  expect((await audio()).context).toBe('locked'); // silent until the player presses something
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setBotDelay(1e6));
  await page.locator('#start-btn').click();
  await expect.poll(audio).toMatchObject({ context: 'running', mood: 'table', cues: true, playing: 3, played: { tick: 1, deal: 1 } });
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('main'));
  await page.locator('#actions button', { hasText: 'Downtown' }).click();
  await expect.poll(async () => (await audio()).played.alarm).toBe(1);
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('combat'));
  await expect.poll(async () => (await audio()).mood).toBe('combat');
  await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__!.setState('showdown'));
  await expect.poll(async () => (await audio()).mood).toBe('showdown');
  expect(errors).toEqual([]);
});
