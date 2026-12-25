import { QA } from '../utils/qa';
import { boot } from '../ui/bootScreen';
import { cardArtLoaded, cardFace, closeUp, hasArt, heroArtLoaded, heroBoard, kindLabel, loadRemainingArt, setLateArtHandler, wantArt } from '../view/cardArt';
import { assignHeroes, HERO_BY_ID, heroKey, heroUrl, type HeroPick } from '../view/heroes';
import * as THREE from 'three';
import { Loop } from '../core/Loop';
import { createRenderer, resizeRenderer, studioEnvironment } from '../core/Renderer';
import { heuristicBot, RIVAL_BOT } from '../rules/bots';
import { CARD_BY_ID } from '../rules/cards';
import { ORIGINS } from '../rules/origins';
import { apply, createGame, isLegal, legalActions, whoActs } from '../rules/engine';
import type { Action, DistrictId, GameState } from '../rules/types';
import { GameAudio } from '../audio/GameAudio';
import { loadSettings, PACE, saveSettings } from '../systems/settings';
import { Tutorial, tutorialBot, tutorialGame } from '../systems/tutorial';
import { CardPeek, type PeekCard } from '../ui/CardPeek';
import { Coach } from '../ui/Coach';
import { Hud } from '../ui/Hud';
import { Menu } from '../ui/Menu';
import { layoutFor } from '../ui/layout';
import { Turn } from '../ui/Turn';
import { Versus, type Fighter } from '../ui/Versus';
import { TableScene, VIEW_BOUNDS } from '../view/TableScene';

const HUMAN = 0;
/** The last blow and the winner's burst play on the table before the result window opens. */
const FINALE_MS = 3000;
const RIVALS = ['Kaito', 'Mira', 'Dax'];
const params = new URLSearchParams(window.location.search);

/** Owns the match: engine state, bot pacing, 3D table, HUD and audio. */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 120);
  private readonly table: TableScene;
  private readonly hud: Hud;
  private readonly menu: Menu;
  private readonly coach: Coach;
  /** Set while Training Day runs. */
  private tutorial: Tutorial | null = null;
  private readonly audio = new GameAudio();
  private readonly settings = loadSettings();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly camBase = new THREE.Vector3();
  private readonly camTarget = new THREE.Vector3(0, 0, 0.2);
  private readonly loop = new Loop(
    (dt) => this.update(dt),
    () => this.renderer.render(this.scene, this.camera),
  );
  private state: GameState | null = null;
  private timer: number | null = null;
  private seed = Number(params.get('seed') ?? Math.floor(Math.random() * 1e9));
  private botDelay = params.has('fast') ? 30 : 700;
  private paused = false;
  private readonly versus = new Versus(document.querySelector<HTMLElement>('#ui')!);
  /** A phone held upright stops the match until it is sideways again. */
  private readonly turn: Turn;
  /** Finalists whose first duel with Colonel Rift has had its panels. */
  private readonly dueled = new Set<number>();
  /** The middle of the fight, where the camera leans in. */
  private readonly camFocus = new THREE.Vector3(0, 0.6, 0.8);
  private readonly camLook = new THREE.Vector3();
  /** Counts deals, so only the last start pressed begins. */
  private dealing = 0;
  /** Set while a deal waits for its pictures: 'pause' if the player asked for the menu meanwhile. */
  private waiting: 'deal' | 'pause' | null = null;
  private frame = 0;
  private framed = '';
  private heroPick: HeroPick = { id: 'legacy', look: 'm' };
  private heroes: HeroPick[] = [];
  private readonly calmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly applySettings = () => {
    const { motion, volume, music } = this.settings;
    this.setReducedMotion(motion === 'system' ? this.calmQuery.matches : motion === 'reduced');
    this.audio.setVolumes(volume, music);
  };
  /** Every button ticks; a hand card sounds like a card. */
  private readonly onClick = (e: Event) => {
    const b = (e.target as HTMLElement).closest?.('button');
    if (b && !b.disabled) this.audio.play(b.classList.contains('hand-card') ? 'card' : 'tick');
  };
  /** Turning a phone over swaps the notch side without changing the size of the page. */
  private readonly onTurned = () => {
    this.framed = '';
  };
  private readonly onHidden = () => {
    if (document.hidden && this.state && this.state.phase !== 'gameOver') this.openMenu();
  };

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = createRenderer(canvas);
    this.scene.environment = studioEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.4;
    this.table = new TableScene(this.scene);
    this.hud = new Hud({
      onAction: (a) => this.humanAction(a),
      onStart: (n, pick) => {
        this.heroPick = pick;
        this.startMatch(n);
      },
      onDifficulty: (d) => {
        this.settings.difficulty = d;
        saveSettings(this.settings);
      },
      onDistrictHover: (id) => this.table.setHover(id as DistrictId | null),
      onMenu: () => this.openMenu(),
      onTutorial: (pick) => {
        this.heroPick = pick;
        this.startTutorial();
      },
      onLeave: () => this.quitToTitle(),
    }, this.settings.difficulty);
    this.coach = new Coach(
      document.querySelector<HTMLElement>('#ui')!,
      () => {
        this.tutorial?.next();
        this.refresh();
        this.schedule();
      },
      () => this.quitToTitle(),
    );
    this.menu = new Menu(document.querySelector<HTMLElement>('#ui')!, this.settings, {
      onChange: this.applySettings,
      onSample: () => this.audio.play('sample'),
      fullScreen: () => (this.turn.canFill ? this.turn.filled : null),
      onFullScreen: () => this.turn.toggleFill(),
      onRestart: () => (this.tutorial ? this.startTutorial() : this.startMatch(this.state!.players.length)),
      onQuit: () => this.quitToTitle(),
      onClose: () => {
        this.audio.setHushed(false);
        this.schedule();
      },
    });
    this.table.onSound = (name) => this.audio.play(name);
    document.addEventListener('click', this.onClick, true);
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('orientationchange', this.onTurned);
    canvas.addEventListener('pointermove', (e) => this.onPointer(e, false));
    canvas.addEventListener('click', (e) => (this.table.isOpening ? this.table.skipOpening() : this.onPointer(e, true)));
    new CardPeek({
      fromElement: (el) => {
        const id = this.hud.cardOf(el);
        return id === null ? null : this.peekCard(id);
      },
      fromTable: (x, y, touch) => this.peekTable(x, y, touch),
      onOpen: () => this.audio.play('card'),
    });
    this.calmQuery.addEventListener('change', this.applySettings);
    this.applySettings();
    this.turn = new Turn((upright) => {
      this.audio.setHushed(upright || this.menu.isOpen);
      if (upright) this.clearTimer();
      else if (!this.waiting) this.schedule();
    });
    resizeRenderer(this.renderer, this.camera, 2);
    this.frameCamera();
    this.table.vfx.warm(this.renderer, this.scene, this.camera);
    setLateArtHandler((id) => {
      this.table.repaintFace(id);
      this.hud.repaintCard(id);
    });
    void this.table.ready.then(() => this.table.precompile(this.renderer, this.camera));
    if (QA) this.installTestHooks();
    this.publishDiagnostics();
    if (import.meta.env.DEV) (window as unknown as { __LB__: unknown }).__LB__ = { game: this, table: this.table, THREE };
  }

  private setReducedMotion(on: boolean): void {
    this.table.reducedMotion = on;
    this.hud.setReducedMotion(on);
  }

  start(): void {
    this.loop.start();
  }

  dispose(): void {
    this.loop.stop();
    this.clearTimer();
    this.turn.dispose();
    this.calmQuery.removeEventListener('change', this.applySettings);
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('orientationchange', this.onTurned);
    document.removeEventListener('click', this.onClick, true);
    this.audio.dispose();
    this.table.dispose();
    this.renderer.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
  }

  // ------------------------------------------------------------ match flow

  private newState(players: number): GameState {
    this.heroes = assignHeroes(players, this.heroPick, this.seed);
    this.table.setHeroes(this.heroes);
    return createGame({
      seed: this.seed,
      players: [{ name: 'You', isBot: false }, ...RIVALS.slice(0, players - 1).map((name) => ({ name, isBot: true }))].map(
        (p, i) => ({ ...p, origin: this.heroes[i].id }),
      ),
    });
  }

  startMatch(players: number): void {
    this.endTutorial();
    void this.deal(this.newState(players));
    this.seed = (this.seed * 1103515245 + 12345) >>> 0; // next match differs
  }

  private startTutorial(): void {
    this.endTutorial();
    const lesson = new Tutorial();
    this.heroes = assignHeroes(3, this.heroPick, this.seed);
    this.table.setHeroes(this.heroes);
    void this.deal(tutorialGame(), lesson);
  }

  private endTutorial(): void {
    this.tutorial = null;
    this.coach.hide();
  }

  /** Start once the cards on view at the deal have their pictures; later ones are repainted as they come. */
  private async deal(state: GameState, lesson: Tutorial | null = null): Promise<void> {
    const deal = ++this.dealing;
    const shown = state.players.flatMap((p) => [...(p.id === HUMAN ? p.hand : []), ...p.items.map((i) => i.uid)]);
    const art = [...this.heroes.map((h) => `hero:${heroKey(h)}`), ...new Set(shown.map((u) => state.cards[u]))];
    if (!hasArt(art)) {
      this.clearTimer();
      this.waiting = 'deal';
      const late = window.setTimeout(() => boot.show(), 120); // no flash when it is nearly there
      await Promise.race([wantArt(art, (part) => boot.progress(part)), new Promise((r) => setTimeout(r, 20000))]);
      window.clearTimeout(late);
      boot.hide();
      if (deal !== this.dealing) return; // another start was pressed meanwhile
    }
    const asked = this.waiting;
    if (!lesson && asked !== 'pause' && !document.hidden && this.showy) {
      this.waiting = 'deal';
      this.clearTimer(); // a match that is being replaced stands still behind the panels
      await this.turn.sideways();
      if (deal !== this.dealing) return;
      await this.versus.play('intro', state.players.map((p) => this.fighter(p.id, p.name)), 1 / PACE[this.settings.speed].motion);
      if (deal !== this.dealing) return;
    }
    const pause = (asked || this.waiting) && (asked === 'pause' || this.waiting === 'pause' || document.hidden);
    this.waiting = null;
    this.tutorial = lesson;
    this.begin(state);
    if (pause) this.openMenu();
  }

  /** Intros play in a normal match; not with motion off or in the sped-up test mode. */
  private get showy(): boolean {
    return !this.table.reducedMotion && !params.has('fast');
  }

  private fighter(pid: number, name: string): Fighter {
    const pick = this.heroes[pid];
    const h = HERO_BY_ID[pick.id];
    return { name, title: h.title, art: heroUrl(pick), color: h.color.base, focus: 16, you: pid === HUMAN };
  }

  private begin(state: GameState): void {
    this.clearTimer();
    this.dueled.clear();
    this.table.cancelOpening();
    this.state = state;
    this.hud.hideModal();
    this.table.hideDie();
    this.table.vfx.clear();
    this.table.sync(this.state, null);
    const go = () => {
      this.refresh();
      this.schedule();
    };
    this.hud.clearMatch();
    this.table.setDistrictChoice(false);
    if (this.showy && this.table.playOpening(state.players.length, go)) {
      this.publishDiagnostics();
      return;
    }
    this.audio.play('deal');
    go();
  }

  /** Pause the match (or just show settings on the title). Closing the menu resumes. */
  private openMenu(): void {
    if (this.waiting) {
      this.waiting = 'pause';
      return;
    }
    this.clearTimer();
    this.menu.open(this.state !== null);
    this.audio.setHushed(true);
  }

  private get halted(): boolean {
    return this.paused || this.menu.isOpen || this.versus.isOpen || this.turn.upright;
  }

  private quitToTitle(): void {
    this.clearTimer();
    this.endTutorial();
    this.table.sync(this.newState(4), null); // sweep the cards off the table
    this.table.settle(this.camera);
    this.table.hideDie();
    this.table.setDistrictChoice(false);
    this.state = null;
    this.hud.showTitle();
    this.publishDiagnostics();
  }

  private dispatch(a: Action): void {
    if (!this.state) return;
    const before = this.state.active;
    const r = apply(this.state, a);
    this.state = r.state;
    this.tutorial?.follow(r.state);
    if (a.t === 'kick') this.table.hideDie();
    this.table.sync(this.state, a, r.events);
    this.table.onEvents(r.events);
    for (const e of r.events) if (e.type === 'answer' && e.from === HUMAN && !this.tutorial) this.hud.showAnswer(r.state, e);
    for (const e of r.events) if (e.type === 'reveal' && e.player === HUMAN) this.hud.showReveal(r.state, e.target, e.uid);
    this.audio.onAction(a, a.p === HUMAN);
    if (before !== HUMAN && r.state.active === HUMAN && r.state.phase !== 'gameOver') this.audio.play('yourTurn');
    const duel = r.state.combat?.isShowdown && r.events.some((e) => e.type === 'combatStart') && !this.dueled.has(r.state.active);
    if (duel && this.showy) {
      const p = r.state.players[r.state.active];
      this.dueled.add(p.id);
      this.clearTimer();
      const rift: Fighter = { name: 'Colonel Rift', title: `Level ${r.state.config.bossLevel}`, art: `${import.meta.env.BASE_URL}cards/b_rift.webp`, color: '#4a1590', focus: 20 };
      this.audio.play('lightning');
      // the table holds still behind the panels: he rises from the portal once they are gone
      void this.versus.play('duel', [this.fighter(p.id, p.name), rift], 1 / PACE[this.settings.speed].motion).then(() => {
        if (this.state !== r.state) return;
        this.refresh();
        this.schedule();
      });
      return;
    }
    const finale = r.events.some((e) => e.type === 'win') && !this.table.reducedMotion;
    this.refresh(finale ? FINALE_MS / PACE[this.settings.speed].motion : 0);
    this.schedule();
  }

  private humanAction(a: Action): void {
    if (!this.state || this.halted || this.table.isOpening || !isLegal(this.state, a)) return;
    if (this.tutorial && !this.legalForHuman().some((x) => JSON.stringify(x) === JSON.stringify(a))) return;
    this.dispatch(a);
  }

  private legalForHuman(): Action[] {
    // a few cards may be played in a rival's turn too; the lesson keeps to its own steps
    if (!this.state || (this.tutorial && whoActs(this.state) !== HUMAN)) return [];
    const acts = legalActions(this.state, HUMAN);
    return this.tutorial ? this.tutorial.open(this.state, acts) : acts;
  }

  private refresh(finaleMs = 0): void {
    if (!this.state) return;
    const legal = this.legalForHuman();
    this.hud.render({ state: this.state, human: HUMAN, legal, waitingOn: whoActs(this.state), heroes: this.heroes, finaleMs, guided: !!this.tutorial });
    this.table.setDistrictChoice(legal.some((a) => a.t === 'kick' && a.district));
    if (this.tutorial?.step) this.coach.show(this.tutorial.step, this.tutorial.index, this.tutorial.reading, this.state);
    else this.coach.hide();
    this.publishDiagnostics();
  }

  /** Bots act after a short delay; the human only auto-passes response windows with nothing to play. */
  private schedule(): void {
    this.clearTimer();
    const s = this.state;
    if (!s || this.halted || this.table.isOpening) return;
    const pid = whoActs(s);
    if (pid === null) return;
    const wait = this.botDelay * PACE[this.settings.speed].wait;
    if (this.tutorial?.reading) return;
    if (this.tutorial && !this.tutorial.step) {
      this.timer = window.setTimeout(() => this.hud.showTrained(), wait * 2); // let the escape play out
      return;
    }
    if (pid === HUMAN) {
      const c = s.combat;
      const bystander = s.phase === 'combat' && c!.stage === 'fight' && s.active !== HUMAN && c!.helper !== HUMAN;
      const canInterfere = legalActions(s, HUMAN).some((a) => ['oneshot', 'enhance', 'wandering'].includes(a.t));
      if (bystander && !canInterfere) this.timer = window.setTimeout(() => this.dispatch({ t: 'pass', p: HUMAN }), wait * 0.4);
      return;
    }
    const quick = s.phase === 'combat' && s.combat!.stage === 'fight';
    this.timer = window.setTimeout(() => {
      if (this.hud.deciding) return this.schedule(); // the player is about to answer with a card
      if (this.state) this.dispatch(this.tutorial ? tutorialBot(this.state, pid) : RIVAL_BOT[this.settings.difficulty](this.state, pid));
    }, quick ? wait * 0.5 : wait);
  }

  private clearTimer(): void {
    if (this.timer !== null) window.clearTimeout(this.timer);
    this.timer = null;
  }

  // ------------------------------------------------------------ input & camera

  private aim(x: number, y: number): DOMRect {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return r;
  }

  private peekCard(defId: string): PeekCard {
    const d = CARD_BY_ID[defId];
    return { key: defId, name: d.name, kind: kindLabel(d), text: d.text, face: () => closeUp(() => cardFace(defId)) };
  }

  private peekTable(x: number, y: number, touch: boolean): PeekCard | null {
    const s = this.state;
    if (!s) return null;
    const r = this.aim(x, y);
    const hit = this.table.cardAt(this.raycaster, this.camera, this.pointer, touch ? new THREE.Vector2(48 / r.width, 48 / r.height) : null);
    if (!hit) return null;
    if ('defId' in hit) {
      const card = this.peekCard(hit.defId);
      return hit.idle ? { ...card, key: `${card.key}:idle`, kind: `${card.kind} · Not in use` } : card;
    }
    const p = s.players[this.table.playerAt(hit.seat)];
    const pick = p && this.heroes[p.id];
    if (!pick) return null;
    const h = HERO_BY_ID[pick.id];
    return {
      key: `hero:${p.id}:${p.side}`,
      name: h.title,
      kind: `${p.name}, ${p.side === 'hero' ? 'Hero Mode' : 'Secret Identity'}`,
      text: p.origin ? `${ORIGINS[p.origin].ability}: ${ORIGINS[p.origin].text}` : h.blurb,
      face: () => closeUp(() => heroBoard(pick, p.side, p.rank)),
    };
  }

  private onPointer(e: PointerEvent | MouseEvent, click: boolean): void {
    const legal = this.legalForHuman().filter((a): a is Extract<Action, { t: 'kick' }> => a.t === 'kick' && !!a.district);
    if (!legal.length) {
      this.canvas.style.cursor = '';
      return;
    }
    this.aim(e.clientX, e.clientY);
    const id = this.table.pickDistrict(this.raycaster);
    this.table.setHover(id);
    this.canvas.style.cursor = id ? 'pointer' : '';
    if (click && id) {
      const a = legal.find((x) => x.district === id);
      if (a) this.humanAction(a);
    }
  }

  /** Frame the cards of every seat inside the space the HUD leaves free. */
  private frameCamera(): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h || this.framed === `${w}x${h}`) return;
    this.framed = `${w}x${h}`;
    const { id, card, inset } = layoutFor(w, h);
    const css = getComputedStyle(document.documentElement); // the notch takes room from the side columns
    inset.left += parseFloat(css.getPropertyValue('--safe-l')) || 0;
    inset.right += parseFloat(css.getPropertyValue('--safe-r')) || 0;
    document.body.dataset.layout = id;
    document.body.style.setProperty('--card-w', `${card}px`);
    const portrait = id === 'portrait';
    if (this.table.setPortrait(portrait) && this.state) this.table.sync(this.state, null);

    const b = portrait ? VIEW_BOUNDS.portrait : VIEW_BOUNDS.table;
    const freeW = w - inset.left - inset.right;
    const freeH = h - inset.top - inset.bottom;
    const dir = new THREE.Vector3(0, 0.86, 0.51).normalize();
    const corner = new THREE.Vector3();
    const box = { left: 0, right: 0, top: 0, bottom: 0 };
    this.camTarget.set(0, 0, (b.back + b.front) / 2);
    this.camera.clearViewOffset();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const fits = (dist: number): boolean => {
      this.camBase.copy(this.camTarget).addScaledVector(dir, dist);
      this.camera.position.copy(this.camBase);
      this.camera.lookAt(this.camTarget);
      this.camera.updateMatrixWorld();
      Object.assign(box, { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
      for (const x of [-b.x, b.x]) {
        for (const z of [b.back, b.front]) {
          corner.set(x, 0, z).project(this.camera);
          box.left = Math.min(box.left, ((corner.x + 1) / 2) * w);
          box.right = Math.max(box.right, ((corner.x + 1) / 2) * w);
          box.top = Math.min(box.top, ((1 - corner.y) / 2) * h);
          box.bottom = Math.max(box.bottom, ((1 - corner.y) / 2) * h);
        }
      }
      return box.right - box.left <= freeW && box.bottom - box.top <= freeH;
    };
    let near = 14;
    let far = 90;
    for (let i = 0; i < 24; i++) {
      const mid = (near + far) / 2;
      if (fits(mid)) far = mid;
      else near = mid;
    }
    fits(far);
    // slide the picture so the table sits in the middle of the free space
    const dx = (box.left + box.right) / 2 - (inset.left + freeW / 2);
    const dy = (box.top + box.bottom) / 2 - (inset.top + freeH / 2);
    this.camera.setViewOffset(w, h, dx, dy, w, h);
    this.table.setViewDistance(far);
    this.table.setFreeBand((2 * inset.bottom) / h - 1, 1 - (2 * inset.top) / h);
  }

  private update(dt: number): void {
    this.frame++;
    resizeRenderer(this.renderer, this.camera, 2);
    this.frameCamera();
    this.camera.position.copy(this.camBase).lerp(this.camFocus, this.table.lean);
    this.table.update(this.halted ? 0 : dt * PACE[this.settings.speed].motion, this.camera);
    this.camera.lookAt(this.camLook.copy(this.camTarget).lerp(this.camFocus, this.table.lean * 2));
    if (this.frame % 15 === 0) this.publishDiagnostics();
  }

  // ------------------------------------------------------------ test hooks

  private installTestHooks(): void {
    window.__THREE_GAME_TEST_HOOKS__ = {
      seed: (value: number) => {
        this.seed = value >>> 0;
      },
      setState: async (name: string) => {
        await Promise.all([this.table.ready, loadRemainingArt()]);
        this.clearTimer();
        this.table.cancelOpening();
        if (name === 'title') {
          this.state = null;
          this.hud.showTitle();
        } else if (name === 'main' || name === 'combat') {
          const s = this.newState(4);
          s.active = HUMAN;
          s.log[s.log.length - 1] = `— Turn 1: ${s.players[HUMAN].name} —`;
          s.players[2].side = 'civilian'; // show both Hero ID sides in captures
          this.state = s;
          this.hud.hideModal();
          this.table.sync(s, null);
          if (name === 'combat') {
            s.players[HUMAN].rank = 4; // shows Notoriety (+3) in the combat panel
            const uid = Number(Object.keys(s.cards).find((u) => s.cards[Number(u)] === 'v_static'));
            const i = s.decks.alarm.indexOf(uid);
            if (i >= 0) s.decks.alarm.splice(i, 1);
            else {
              const hand = s.players.find((p) => p.hand.includes(uid))!.hand; // dealt out: swap it for the bottom card
              hand[hand.indexOf(uid)] = s.decks.alarm.shift()!;
            }
            s.decks.alarm.push(uid);
            this.dispatch({ t: 'kick', p: HUMAN, district: 'downtown' });
          }
        } else if (name === 'showdown') {
          // Final Showdown: the human is a Rank 10 finalist and draws Kolonel Rift.
          const s = this.newState(4);
          s.active = HUMAN;
          s.players[HUMAN].rank = 10;
          s.players[HUMAN].finalist = true;
          this.state = s;
          this.hud.hideModal();
          this.table.sync(s, null);
          this.dispatch({ t: 'kick', p: HUMAN });
        } else if (name === 'looting') {
          // Kaito was KO'd: the human (highest Rank) picks first from the open pile.
          const s = this.newState(4);
          const ko = s.players[1];
          s.active = 2;
          s.players[HUMAN].rank = 4;
          s.players[3].rank = 2;
          const pile = ko.hand.splice(0, 5);
          ko.ko = true;
          ko.needsRedeal = true;
          s.loot = { from: 1, pile, queue: [HUMAN, 3, 2], resume: 'main' };
          s.phase = 'looting';
          s.log.push(`${ko.name} is KO! Rank, unit and powers stay; the rest is looted.`);
          this.state = s;
          this.hud.hideModal();
          this.table.sync(s, null);
        } else if (name === 'peek') {
          // The human has Relay (and ECHO-9 is shown later via scan): answer a call and choose.
          const s = this.newState(4);
          s.active = HUMAN;
          const take = (id: string) => {
            const i = s.decks.arsenal.findIndex((u) => s.cards[u] === id);
            return s.decks.arsenal.splice(i, 1)[0];
          };
          s.players[HUMAN].ally = take('a_relay');
          this.state = s;
          this.hud.hideModal();
          this.table.sync(s, null);
          this.dispatch({ t: 'kick', p: HUMAN, district: 'downtown' });
        } else if (name === 'bargain') {
          // Gear on the table on both sides, and enough gold for a Rank: every deal window has something to show.
          const s = this.newState(4);
          s.active = HUMAN;
          s.players[HUMAN].rank = 3;
          const take = (id: string): number => {
            const pile = [s.decks.arsenal, s.decks.alarm, ...s.players.map((p) => p.hand)].find((q) => q.some((u) => s.cards[u] === id))!;
            return pile.splice(pile.findIndex((u) => s.cards[u] === id), 1)[0];
          };
          const put = (pid: number, id: string, equipped = true) => s.players[pid].items.push({ uid: take(id), equipped });
          put(HUMAN, 'i_topeng');
          put(HUMAN, 'i_kevlar');
          put(HUMAN, 'i_exo', false);
          put(HUMAN, 'i_ion');
          put(1, 'i_helm');
          put(1, 'i_boots');
          put(2, 'i_gauntlet');
          s.players[HUMAN].powers.push(take('p_kilat'));
          s.decks.alarm.push(take('v_kaiju')); // the next call needs help
          this.state = s;
          this.hud.hideModal();
          this.table.sync(s, null);
        } else if (name === 'scout') {
          // The human has a Recon Unit and no ally: Scout Ahead shows 2 calls.
          const s = this.newState(4);
          s.active = HUMAN;
          const i = s.decks.alarm.findIndex((u) => s.cards[u] === 'u_recon');
          s.players[HUMAN].unit = s.decks.alarm.splice(i, 1)[0];
          this.state = s;
          this.hud.hideModal();
          this.table.sync(s, null);
          this.dispatch({ t: 'kick', p: HUMAN, district: 'downtown' });
        } else if (name === 'charity') {
          // End of the human's turn with 8 cards in hand: choose 3 to give away.
          const s = this.newState(4);
          s.active = HUMAN;
          s.players[HUMAN].rank = 3;
          s.phase = 'postTurn';
          this.state = s;
          this.hud.hideModal();
          this.table.sync(s, null);
          this.dispatch({ t: 'endTurn', p: HUMAN });
        } else if (name === 'gameOver') {
          let s = this.newState(4);
          for (let i = 0; i < 20000 && s.phase !== 'gameOver'; i++) {
            const pid = whoActs(s)!;
            s = apply(s, heuristicBot(s, pid)).state;
          }
          this.state = s;
          this.table.sync(s, null);
        } else {
          throw new Error(`Unknown test state: ${name}`);
        }
        this.versus.skip();
        this.refresh();
        this.table.settle(this.camera);
        this.hud.settle();
        this.schedule();
        return { state: name };
      },
      setPausedForScreenshot: (paused: boolean) => {
        this.paused = paused;
        if (paused) this.clearTimer();
        else this.schedule();
      },
      setReducedMotion: (enabled: boolean) => {
        this.setReducedMotion(enabled);
      },
      hideDebugUi: () => undefined,
      setBotDelay: (ms: number) => {
        this.botDelay = ms;
        this.schedule();
      },
    };
  }

  private publishDiagnostics(): void {
    const info = this.renderer.info;
    const s = this.state;
    this.audio.setMood(!s ? 'title' : !s.combat ? 'table' : s.combat.villains.some((v) => v.uid === s.bossUid) ? 'showdown' : 'combat');
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      phase: s?.phase ?? 'title',
      turn: s?.turn ?? 0,
      active: s?.active ?? -1,
      waitingOn: s ? whoActs(s) : null,
      winner: s?.winner ?? null,
      tutorial: this.tutorial ? (this.tutorial.step?.id ?? 'done') : null,
      ranks: s?.players.map((p) => p.rank) ?? [],
      humanHand: s?.players[HUMAN].hand.length ?? 0,
      animating: this.table.animating,
      models: this.table.modelsLoaded,
      cardArt: cardArtLoaded(),
      heroArt: heroArtLoaded(),
      audio: { ...this.audio.status, played: { ...this.audio.played } },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
      },
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, 2),
      },
    };
  }
}
