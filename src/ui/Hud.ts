import { DISTRICT_INFO, combatTreasures, def, handLimitFor, hiddenFromTraps, heroTotal, notorietyBonus, spotlightHolder, jinxMod, labHardened, surgeReady, unitCard, unitCards, villainAbility, villainTotal } from '../rules/engine';
import { DIFFICULTY, type Difficulty } from '../rules/bots';
import { ORIGINS } from '../rules/origins';
import { strengthParts } from '../rules/strength';
import type { Action, GameEvent, GameState } from '../rules/types';
import { cardBack, cardFace, cardFaceUrl, cardPicture, closeUp, heroBoard, kindLabel, wantArt } from '../view/cardArt';
import { HERO_BY_ID, HEROES, heroKey, heroUrl, type HeroLook, type HeroPick } from '../view/heroes';
import { actionHandCard, actionLabel } from './actionText';
import { Deal, dealKinds, type DealKind } from './Deal';

export interface HudView {
  /** Wait this long before the result window opens (the table plays the finale). */
  finaleMs?: number;
  state: GameState | null;
  human: number;
  legal: Action[];
  waitingOn: number | null;
  heroes: HeroPick[];
  /** Training Day: only the moves of the lesson. */
  guided?: boolean;
}

export interface HudCallbacks {
  onAction(a: Action): void;
  onStart(players: number, hero: HeroPick): void;
  onDifficulty(d: Difficulty): void;
  onDistrictHover(id: string | null): void;
  onMenu(): void;
  onTutorial(hero: HeroPick): void;
  /** Back to the title screen. */
  onLeave(): void;
}

const $ = <T extends HTMLElement>(sel: string) => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`Missing ${sel}`);
  return el;
};

/** How much a hovered or opened hand card grows (matches --lift in styles.css). */
const LIFT = 1.4;
/** Milliseconds a combat total keeps beating after it changes. */
const BEAT_MS = 900;
/** End screen, seconds after the panel appears: first row, gap between rows, and how long a Rank counts. */
const STANDINGS = { from: 0.5, gap: 0.2, count: 0.5 };
/** Milliseconds a combat total takes to count to its new value. */
const COUNT_MS = 420;

/** Lore name, revealed only in the Final Showdown (shared universe with Halcyon). */
const RIFT_TRUE_NAME = 'Augustus Kane';

const PROLOGUE: { place: string; text: string }[] = [
  {
    place: '10 Years Ago, Halcyon City',
    text: 'Commander Rime’s ice siege froze the Halcyon Bridge, yet the city refused to fall. The Wardens of Halcyon—Paragon, Solara, Nocturne, and Valkyr—shattered the frozen blockade in a blaze of light and power. Beneath a clearing sky, the Neon Vigil still burned. Halcyon held.',
  },
  {
    place: 'Malice Corp',
    text: 'Far from the victory cheers, behind dark screens in a silent office, a nameless man watched the sunrise over Halcyon. A faint smile curved across his shadowed face. “My turn will come,” he whispered coldly.',
  },
  {
    place: 'Noblemure City, A Week Ago',
    text: 'Someone paid the Redline Gang to kill the city’s power. The adult hero league rushed in, with the Wardens arriving right behind them to help. Yet in the moment they stopped the attack, everything was swallowed whole. The lights flickered back on, but every single hero vanished without a trace. The press called it Blackout Day.',
  },
  {
    place: 'Today',
    text: 'The mastermind behind Blackout Day, Colonel Rift, is still out there. With the legends gone, only the teen heroes remain in the shadows of a grieving city. They are the last hope left—except every single one of them wants to lead the next team.',
  },
];
/** Reading pace of the prologue, in pixels per second. */
const CRAWL = 13;

function prologueHtml(): string {
  return `<section class="prologue" aria-label="Prologue">
    <div class="prologue-head"><p class="prologue-tag">Prologue</p>
      <button type="button" id="prologue-pause" aria-label="Pause the story" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="pause" d="M6 4h4v16H6zm8 0h4v16h-4z"/><path class="play" d="M7 4l13 8-13 8z"/></svg></button></div>
    <div class="prologue-view" tabindex="0"><div class="prologue-text">${PROLOGUE.map((p) => `<h3 aria-level="2">${p.place}</h3><p>${p.text}</p>`).join('')}</div></div>
  </section>`;
}

/** Log lines are written in the third person; turn "You fights" into "You fight". */
const IRREGULAR: Record<string, string> = { is: 'are', has: 'have', tries: 'try' };
export function secondPerson(line: string): string {
  return line
    .replace(/\bYou's\b/g, (_m, off: number) => (off === 0 ? 'Your' : 'your'))
    .replace(/\bYou ([a-z]+)\b/g, (m, verb: string) => {
      if (IRREGULAR[verb]) return `You ${IRREGULAR[verb]}`;
      if (/(ches|shes|sses|xes)$/.test(verb)) return `You ${verb.slice(0, -2)}`;
      if (/[^s]s$/.test(verb)) return `You ${verb.slice(0, -1)}`;
      return m;
    })
    .replace(/([a-z,]) You\b/g, '$1 you');
}

function esc(t: string): string {
  return t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** DOM HUD. Reads state and legal actions; dispatches actions. Holds no game rules. */
export class Hud {
  private readonly players = $('#players');
  private readonly banner = $('#banner');
  private readonly combat = $('#combat');
  private readonly actions = $('#actions');
  private readonly hand = $('#hand');
  private readonly menu = $('#card-menu');
  private readonly modal = $('#modal');
  private readonly logList = $('#log-list');
  private readonly logPanel = $('#log');
  private view: HudView = { state: null, human: 0, legal: [], waitingOn: null, heroes: [] };
  private heroPick: HeroPick = { id: 'legacy', look: 'm' };
  private revealedCombat = -1;
  private revealTimer = 0;
  /** The finished match whose result is on the screen. */
  private shownOver: GameState | null = null;
  private toastTimer = 0;
  private openCard: number | null = null;
  private openChip: number | null = null;
  private readonly deal: Deal;
  private noticeTimer = 0;
  private playerCount = 4;
  private calm = false;
  /** Last totals shown in the combat panel, and the beats still playing on them. */
  private totals: { hero: number; villain: number; winning: boolean } | null = null;
  private beats: Partial<Record<'hero' | 'villain' | 'lead', { delta: number; at: number; from: number }>> = {};

  /** The card a page element stands for (hand, loot window), for the close-up. */
  cardOf(el: Element): string | null {
    const uid = el.closest<HTMLElement>('.hand-card, .loot-card')?.dataset.uid;
    return uid === undefined ? null : (this.view.state?.cards[Number(uid)] ?? null);
  }

  /** The player is choosing what to do with a card: rivals wait. */
  get deciding(): boolean {
    return this.openCard !== null && this.view.legal.some((a) => actionHandCard(this.view.state!, a) === this.openCard);
  }

  constructor(private readonly cb: HudCallbacks, private difficulty: Difficulty) {
    this.deal = new Deal(this.modal, (a) => this.cb.onAction(a), () => this.render(this.view));
    $('#log-toggle').addEventListener('click', () => this.logPanel.classList.toggle('open'));
    document.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (this.openCard !== null && !t.closest('#card-menu') && !t.closest('.hand-card')) this.closeMenu();
    });
    this.players.addEventListener('click', (e) => {
      const chip = (e.target as HTMLElement).closest<HTMLElement>('.chip');
      if (!chip) return;
      const id = Number(chip.dataset.player);
      this.openChip = this.openChip === id ? null : id;
      for (const c of this.players.children) c.classList.toggle('open', c === chip && this.openChip === id);
    });
    $('#menu-btn').addEventListener('click', () => this.cb.onMenu());
    window.addEventListener('keydown', (e) => {
      if (document.querySelector('dialog[open]')) return; // the pause menu has its own keys
      if (e.key === 'Escape' && !e.repeat) {
        e.preventDefault(); // or the browser closes the menu with the same key press
        if (this.openCard !== null) this.closeMenu();
        else if (this.deal.open) this.deal.close();
        else this.cb.onMenu();
      }
      if (e.key === ' ') {
        const scope = this.modal.hidden ? this.actions : this.modal;
        const def = document.querySelector<HTMLButtonElement>('#coach:not([hidden]) [data-default]') ?? scope.querySelector<HTMLButtonElement>('[data-default]');
        if (def) {
          e.preventDefault();
          def.click();
        }
      }
    });
    this.showTitle();
  }

  setReducedMotion(on: boolean): void {
    this.calm = on;
    if (on) this.beats = {};
    document.body.classList.toggle('calm', on);
  }

  /** Finish running hand and combat animations (test states). */
  settle(): void {
    for (const box of [this.hand, this.combat]) for (const a of box.getAnimations({ subtree: true })) a.finish();
  }

  // ------------------------------------------------------------ modal states

  /** Wipe the last match off the screen. */
  clearMatch(): void {
    this.view = { ...this.view, state: null, legal: [], waitingOn: null };
    this.closeMenu();
    this.combat.hidden = true;
    this.totals = null;
    this.beats = {};
    this.revealedCombat = -1;
    this.deal.reset();
    for (const el of [this.players, this.banner, this.actions, this.hand, this.logList]) el.replaceChildren();
    for (const id of ['rift-reveal', 'reveal-toast']) document.getElementById(id)?.classList.remove('show');
  }

  showTitle(): void {
    this.clearMatch();
    this.modal.hidden = false;
    this.modal.className = 'modal title';
    this.modal.innerHTML = `
      <div class="modal-card">
        <div class="title-brand">
        <p class="kicker">Noblemure City · One week after Blackout Day</p>
        <h1>LEGACY<span>BREAK</span></h1>
        <p class="lede">The Hero Oversight Commission (HOC) will appoint one new Team Leader.
        Defeat supervillains, climb to Hero Rank 10, then win the Final Showdown before your rivals do.</p>
        ${prologueHtml()}
        </div>
        <div class="title-pick">
        <button type="button" id="hero-board" title="Turn the board over"></button>
        <div id="hero-license" aria-live="polite"></div>
        <div class="hero-pick" role="radiogroup" aria-label="Hero candidate">${HEROES.map(
          (h) => `<button type="button" role="radio" data-hero="${h.id}" title="${esc(h.blurb)}">
            <img alt="" src="${heroUrl({ id: h.id, look: this.heroPick.look })}" /><b>${h.letter}</b><small>${esc(h.title)}</small></button>`,
        ).join('')}</div>
        <div class="title-options">
        <div class="seg" role="radiogroup" aria-label="Hero version">
          <button type="button" data-look="m" role="radio">Male</button>
          <button type="button" data-look="f" role="radio">Female</button>
        </div>
        <div class="seg" role="radiogroup" aria-label="Number of players">
          <button type="button" data-count="3" role="radio">3 players</button>
          <button type="button" data-count="4" role="radio">4 players</button>
        </div>
        <div class="seg" id="difficulty" role="radiogroup" aria-label="Difficulty">${Object.entries(DIFFICULTY)
          .map(([id, d]) => `<button type="button" role="radio" data-difficulty="${id}" title="${esc(d.note)}">${d.label}</button>`)
          .join('')}</div>
        </div>
        <p id="difficulty-note" aria-live="polite"></p>
        </div>
        <div class="title-bar">
          <button type="button" class="primary big" id="start-btn" data-default>Start Match</button>
          <button type="button" id="tutorial-btn">Tutorial</button>
          <button type="button" id="settings-btn">Settings</button>
        </div>
      </div>`;
    const seg = this.modal.querySelectorAll<HTMLButtonElement>('[data-count]');
    const mark = () => seg.forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.count) === this.playerCount)));
    seg.forEach((b) =>
      b.addEventListener('click', () => {
        this.playerCount = Number(b.dataset.count);
        mark();
      }),
    );
    mark();
    const levels = this.modal.querySelectorAll<HTMLButtonElement>('[data-difficulty]');
    const markLevel = () => {
      levels.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.difficulty === this.difficulty)));
      $('#difficulty-note').textContent = DIFFICULTY[this.difficulty].note;
    };
    levels.forEach((b) =>
      b.addEventListener('click', () => {
        this.difficulty = b.dataset.difficulty as Difficulty;
        this.cb.onDifficulty(this.difficulty);
        markLevel();
      }),
    );
    markLevel();
    const heroBtns = this.modal.querySelectorAll<HTMLButtonElement>('[data-hero]');
    const lookBtns = this.modal.querySelectorAll<HTMLButtonElement>('[data-look]');
    let shown: HeroPick | null = null;
    const markHero = () => {
      heroBtns.forEach((b) => {
        b.setAttribute('aria-checked', String(b.dataset.hero === this.heroPick.id));
        b.querySelector('img')!.src = heroUrl({ id: b.dataset.hero as HeroPick['id'], look: this.heroPick.look });
      });
      lookBtns.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.look === this.heroPick.look)));
      const h = HERO_BY_ID[this.heroPick.id];
      const o = ORIGINS[this.heroPick.id];
      const sex = this.heroPick.look === 'm' ? 'Male' : 'Female';
      $('#hero-license').textContent = `Candidate ${h.letter}, ${h.title}, ${sex}. ${h.blurb} ${o.ability}: ${o.text}`;
      const board = $('#hero-board');
      board.setAttribute('aria-label', `${h.title}, ${sex.toLowerCase()} side. Turn the board over`);
      const pick = this.heroPick;
      const turn = shown !== null && shown.id === pick.id && shown.look !== pick.look;
      shown = pick;
      void wantArt([`hero:${heroKey(pick)}`]).then(async () => {
        const move = (frames: Keyframe[], easing: string) => (this.calm || !board.animate ? Promise.resolve() : board.animate(frames, { duration: 150, easing }).finished.then(() => undefined, () => undefined));
        if (turn) await move([{ transform: 'perspective(1200px) rotateY(0)' }, { transform: 'perspective(1200px) rotateY(90deg)' }], 'ease-in');
        if (shown !== pick) return; // picked another meanwhile
        board.replaceChildren(cardPicture(closeUp(() => heroBoard(pick, 'hero', 1))));
        void move(turn ? [{ transform: 'perspective(1200px) rotateY(-90deg)' }, { transform: 'perspective(1200px) rotateY(0)' }] : [{ transform: 'scale(0.94)' }, { transform: 'none' }], 'ease-out');
      });
    };
    heroBtns.forEach((b) => b.addEventListener('click', () => { this.heroPick = { ...this.heroPick, id: b.dataset.hero as HeroPick['id'] }; markHero(); }));
    lookBtns.forEach((b) => b.addEventListener('click', () => { this.heroPick = { ...this.heroPick, look: b.dataset.look as HeroLook }; markHero(); }));
    $('#hero-board').addEventListener('click', () => { this.heroPick = { ...this.heroPick, look: this.heroPick.look === 'm' ? 'f' : 'm' }; markHero(); });
    markHero();
    this.wirePrologue();
    $('#settings-btn').addEventListener('click', () => this.cb.onMenu());
    $('#tutorial-btn').addEventListener('click', () => this.cb.onTutorial(this.heroPick));
    $('#start-btn').addEventListener('click', () => this.cb.onStart(this.playerCount, this.heroPick));
  }

  /** The story crawls upward in a loop (styles in premium.css). Drag or scroll it; the button stops it. */
  private wirePrologue(): void {
    const view = this.modal.querySelector<HTMLElement>('.prologue-view')!;
    const text = view.querySelector<HTMLElement>('.prologue-text')!;
    const measure = () => {
      view.style.setProperty('--view', `${view.clientHeight}px`);
      text.style.animationDuration = `${(view.clientHeight + text.offsetHeight) / CRAWL}s`;
    };
    const watch = new ResizeObserver(() => (view.isConnected ? measure() : watch.disconnect()));
    watch.observe(view);
    watch.observe(text);
    measure();
    // begin with the first heading already in view
    text.style.animationDelay = `${(-0.6 * view.clientHeight) / CRAWL}s`;

    const move = (px: number) => {
      const a = text.getAnimations()[0];
      if (!a) return; // reduced motion: the box scrolls like a normal page
      const { duration, delay } = a.effect!.getComputedTiming();
      const loop = Number(duration);
      const at = Number(a.currentTime) - Number(delay) + (px / CRAWL) * 1000;
      a.currentTime = Number(delay) + (((at % loop) + loop) % loop);
    };
    view.addEventListener('wheel', (e) => {
      if (this.calm) return;
      e.preventDefault();
      move(e.deltaY * 0.5);
    }, { passive: false });
    view.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (!this.calm) e.preventDefault();
      move(e.key === 'ArrowDown' ? 40 : -40);
    });
    let y: number | null = null;
    view.addEventListener('pointerdown', (e) => {
      if (this.calm) return;
      y = e.clientY;
      view.setPointerCapture(e.pointerId);
      view.classList.add('held');
    });
    view.addEventListener('pointermove', (e) => {
      if (y === null) return;
      move(y - e.clientY);
      y = e.clientY;
    });
    const drop = () => {
      y = null;
      view.classList.remove('held');
    };
    view.addEventListener('pointerup', drop);
    view.addEventListener('pointercancel', drop);

    const btn = $('#prologue-pause');
    btn.addEventListener('click', () => {
      const off = view.classList.toggle('paused');
      btn.setAttribute('aria-pressed', String(off));
      btn.setAttribute('aria-label', off ? 'Play the story' : 'Pause the story');
    });
  }

  /** Final Showdown: Colonel Rift's mask cracks and his real name comes out. */
  private showRiftReveal(): void {
    let el = document.getElementById('rift-reveal');
    if (!el) {
      el = document.createElement('div');
      el.id = 'rift-reveal';
      el.setAttribute('role', 'status');
      $('#ui').append(el);
    }
    el.innerHTML = `
      <p class="kicker">Breaking: the mask cracks</p>
      <h2>COLONEL RIFT IS <span>${RIFT_TRUE_NAME.toUpperCase()}</span></h2>
      <p>The former head of Malice Corp. Ten years ago he watched Halcyon hold, whispered “My turn will come”, and planned Blackout Day.</p>`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    window.clearTimeout(this.revealTimer);
    this.revealTimer = window.setTimeout(() => el!.classList.remove('show'), 5300);
  }

  /** Training Day is over: what the two turns left out, and the way into a real match. */
  showTrained(): void {
    this.closeMenu();
    this.modal.hidden = false;
    this.modal.className = 'modal trained';
    this.modal.innerHTML = `
      <div class="modal-card">
        <p class="kicker">Training complete</p>
        <h2>You are ready for the field</h2>
        <ul>
          <li><b>Final Showdown:</b> reach Rank 10 by winning a fight, then beat Colonel Rift on your next turn.</li>
          <li><b>Hero ID:</b> each candidate on the title screen has one ability of their own.</li>
          <li><b>Allies and units:</b> one of each can stand with you. A Team-Up card makes room for a second, different unit.</li>
          <li><b>Sell gear:</b> 1000 gold of cards buys 1 Rank.</li>
          <li><b>Secret Identity:</b> rivals cannot trap you and you escape more easily, but you are weaker in a fight.</li>
          <li><b>Any card:</b> hold it to read it large.</li>
        </ul>
        <div class="row">
          <button type="button" class="primary big" id="trained-start" data-default>Start Match</button>
          <button type="button" id="trained-title">Back to title</button>
        </div>
      </div>`;
    $('#trained-start').addEventListener('click', () => this.cb.onStart(this.playerCount, this.heroPick));
    $('#trained-title').addEventListener('click', () => this.cb.onLeave());
  }

  hideModal(): void {
    this.modal.hidden = true;
    this.modal.className = 'modal';
    this.modal.innerHTML = '';
  }

  private showGameOver(s: GameState): void {
    if (this.shownOver === s && !this.modal.hidden && this.modal.classList.contains('over')) return; // do not replay it
    this.shownOver = s;
    const w = s.players[s.winner!];
    const youWon = s.winner === this.view.human;
    this.modal.hidden = false;
    this.modal.className = `modal over ${youWon ? 'win' : 'lose'}`;
    this.modal.style.setProperty('--finale', `${this.view.finaleMs ?? 0}ms`);
    // the leader comes first even when another finalist also stands at Rank 10
    const ranks = [...s.players].sort((a, b) => Number(b.id === s.winner) - Number(a.id === s.winner) || b.rank - a.rank);
    // last place counts first, the leader last, and then comes the crown
    const at = (i: number) => STANDINGS.from + (ranks.length - 1 - i) * STANDINGS.gap;
    this.modal.style.setProperty('--count', `${STANDINGS.count}s`);
    this.modal.style.setProperty('--crown', `${at(0) + STANDINGS.count + 0.2}s`);
    this.modal.innerHTML = `
      <div class="modal-card">
        <div class="result">
        <div class="leader"><i class="rays"></i><figure class="hero-splash"><img alt="" src="${heroUrl(this.view.heroes[w.id])}" /></figure><i class="ring"></i><strong class="crown" aria-hidden="true">Team Leader</strong></div>
        <div>
        <p class="kicker">${youWon ? 'The HOC has decided' : 'Breaking news'}</p>
        <h2>${youWon ? 'You are the new Team Leader!' : `${esc(w.name)} becomes Team Leader`}</h2>
        <ol class="standings">${ranks
          .map((p, i) => `<li class="${p.id === s.winner ? 'winner' : ''}" style="--at:${at(i).toFixed(2)}s;--rank:${p.rank}"><img alt="" src="${heroUrl(this.view.heroes[p.id])}" /><span>${esc(p.name)}</span><b><span class="real">Rank ${p.rank}</span><i class="count" aria-hidden="true"></i></b><i class="steps"></i></li>`)
          .join('')}</ol>
        <p class="hint">${s.turn} turns played. Difficulty: ${DIFFICULTY[this.difficulty].label}.</p>
        <button type="button" class="primary big" id="again-btn" data-default>Play again</button>
        </div>
        </div>
      </div>`;
    $('#again-btn').addEventListener('click', () => this.cb.onStart(s.players.length, this.heroPick));
  }

  /** Relay or Recon Unit (Scout Ahead): choose which of the top Alarm cards to answer. */
  private showPeek(s: GameState): void {
    const p = s.players[s.active];
    const ally = p.ally !== null && (def(s, p.ally).peekAlarm ?? 0) > 1 ? def(s, p.ally).name : null;
    const recon = unitCard(s, p, 'recon');
    const unit = recon !== undefined ? def(s, recon).name : null;
    const scouts = [ally, unit].filter(Boolean).join(' and ') || 'Your team';
    const others = s.peek!.length > 2 ? 'The others go' : 'The other goes';
    this.modal.hidden = false;
    this.modal.className = 'modal loot';
    this.modal.innerHTML = `
      <div class="modal-card">
        <p class="kicker">${esc(scouts)} ${ally && unit ? 'scout' : 'scouts'} ahead</p>
        <h2>Pick the emergency call</h2>
        <p class="lede">You answer one. ${others} to the bottom of the Alarm deck. Hold a card to see it large.</p>
        <div class="loot-pile">${s.peek!
          .map((uid) => {
            const d = def(s, uid);
            return `<button type="button" class="loot-card" data-uid="${uid}" title="${esc(`${d.name}: ${d.text}`)}"><img alt="${esc(d.name)}" src="${cardFaceUrl(d.id)}" draggable="false"></button>`;
          })
          .join('')}</div>
      </div>`;
    this.modal.querySelectorAll<HTMLButtonElement>('[data-uid]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = this.view.legal.find((x) => x.t === 'peekPick' && x.uid === Number(b.dataset.uid));
        if (a) this.cb.onAction(a);
      }),
    );
    (this.modal.querySelector('.loot-card') as HTMLButtonElement | null)?.setAttribute('data-default', '');
  }

  /** ECHO-9: a card only you get to see, shown for a few seconds. */
  showReveal(s: GameState, target: number, uid: number): void {
    let el = document.getElementById('reveal-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'reveal-toast';
      el.setAttribute('role', 'status');
      $('#ui').append(el);
    }
    const d = def(s, uid);
    el.innerHTML = `<small>Only you see this · ${esc(s.players[target].name)} holds</small><img alt="${esc(d.name)}" src="${cardFaceUrl(d.id)}"><b>${esc(d.name)}</b>`;
    el.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el!.classList.remove('show'), 4500);
  }

  private showLootPick(s: GameState): void {
    const l = s.loot!;
    const from = s.players[l.from];
    const order = l.queue.map((pid) => (pid === this.view.human ? 'You' : esc(s.players[pid].name))).join(' → ');
    this.modal.hidden = false;
    this.modal.className = 'modal loot';
    this.modal.innerHTML = `
      <div class="modal-card">
        <p class="kicker">KO · open pile</p>
        <h2>${esc(from.name)} is down. Take one card.</h2>
        <p class="lede">Pick order: ${order}. Cards nobody takes go to the discard. Hold a card to see it large.</p>
        <div class="loot-pile">${l.pile
          .map((uid) => {
            const d = def(s, uid);
            return `<button type="button" class="loot-card" data-uid="${uid}" title="${esc(`${d.name}: ${d.text}`)}"><img alt="${esc(d.name)}" src="${cardFaceUrl(d.id)}" draggable="false"></button>`;
          })
          .join('')}</div>
      </div>`;
    this.modal.querySelectorAll<HTMLButtonElement>('[data-uid]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = this.view.legal.find((x) => x.t === 'lootPick' && x.uid === Number(b.dataset.uid));
        if (a) this.cb.onAction(a);
      }),
    );
    (this.modal.querySelector('.loot-card') as HTMLButtonElement | null)?.setAttribute('data-default', '');
  }

  private showHelpRequest(s: GameState): void {
    const h = s.help!;
    const from = s.players[h.from];
    this.modal.hidden = false;
    this.modal.className = 'modal ask';
    this.modal.innerHTML = `
      <div class="modal-card">
        <p class="kicker">Request for help</p>
        <h2>${esc(from.name)} asks you to join the fight</h2>
        <p class="lede">Heroes ${heroTotal(s)} vs villains ${villainTotal(s)}. Reward if you win: <b>${h.share}</b> of ${combatTreasures(s)} loot cards${h.items.length ? ' and the gear below' : ''}. You do not gain a Rank.</p>
        ${h.items.length ? `<div class="deal-cards">${h.items.map((u) => this.openCardTile(s, u)).join('')}</div>` : ''}
        <div class="row">
          <button type="button" class="primary" data-help="1">Help</button>
          <button type="button" data-help="0" data-default>Refuse</button>
        </div>
      </div>`;
    this.modal.querySelectorAll<HTMLButtonElement>('[data-help]').forEach((b) =>
      b.addEventListener('click', () => {
        const a = this.view.legal.find((x) => x.t === 'answerHelp' && x.accept === (b.dataset.help === '1'));
        if (a) this.cb.onAction(a);
      }),
    );
  }

  /** A card to read (hold it to see it large), not to pick. */
  private openCardTile(s: GameState, uid: number): string {
    const d = def(s, uid);
    return `<div class="loot-card" data-uid="${uid}" title="${esc(`${d.name}: ${d.text}`)}"><img alt="${esc(d.name)}" src="${cardFaceUrl(d.id)}" draggable="false"></div>`;
  }

  private showTradeRequest(s: GameState): void {
    const t = s.trade!;
    const from = esc(s.players[t.from].name);
    const side = (title: string, uids: number[]) => `<h3>${title}</h3><div class="deal-cards">${uids.map((u) => this.openCardTile(s, u)).join('') || '<p class="hint">Nothing.</p>'}</div>`;
    this.modal.hidden = false;
    this.modal.className = 'modal deal';
    this.modal.innerHTML = `
      <div class="modal-card">
        <p class="kicker">Trade offer</p>
        <h2>${from} wants to swap items</h2>
        ${side('You get', t.give)}
        ${side(`${from} gets`, t.get)}
        <div class="row">
          <button type="button" class="primary" data-trade="1">Accept</button>
          <button type="button" data-trade="0" data-default>Refuse</button>
        </div>
      </div>`;
    this.modal.querySelectorAll<HTMLButtonElement>('[data-trade]').forEach((b) =>
      b.addEventListener('click', () => this.cb.onAction({ t: 'answerTrade', p: this.view.human, accept: b.dataset.trade === '1' })),
    );
  }

  /** A rival's answer to the player's offer, shown for a few seconds. */
  showAnswer(s: GameState, e: Extract<GameEvent, { type: 'answer' }>): void {
    const name = s.players[e.to].name;
    if (e.what === 'help' && !e.accept) this.deal.refused(e.to, e.want);
    let el = document.getElementById('notice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'notice';
      el.setAttribute('role', 'status');
      $('#ui').append(el);
    }
    const price = e.want ? ` They want a reward worth ${e.want} loot card${e.want === 1 ? '' : 's'}.` : '';
    el.textContent = e.what === 'trade' ? `${name} ${e.accept ? 'takes the deal.' : 'turns the trade down.'}` : `${name} ${e.accept ? 'joins your fight.' : `will not help.${price}`}`;
    el.className = `show ${e.accept ? 'yes' : 'no'}`;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => el!.classList.remove('show'), 3800);
  }

  // ------------------------------------------------------------ render

  render(view: HudView): void {
    this.view = view;
    const s = view.state;
    if (!s) return;
    // the unmasking banner must not cover the last blow of a quick showdown
    if (!s.combat) document.getElementById('rift-reveal')?.classList.remove('show');
    if (s.phase === 'gameOver') this.showGameOver(s);
    else if (s.phase === 'helpRequest' && s.help!.to === view.human) this.showHelpRequest(s);
    else if (s.phase === 'looting' && s.loot!.queue[0] === view.human) this.showLootPick(s);
    else if (s.phase === 'peek' && s.active === view.human) this.showPeek(s);
    else if (s.phase === 'tradeRequest' && s.trade!.to === view.human) this.showTradeRequest(s);
    else if (!this.modal.classList.contains('title')) {
      if (!this.deal.render(this.dealView(s))) this.hideModal();
    }
    this.renderPlayers(s);
    this.renderBanner(s);
    this.renderCombat(s);
    this.renderActions(s);
    this.renderHand(s);
    this.renderLog(s);
    if (this.openCard !== null) this.renderMenu(s);
  }

  private renderPlayers(s: GameState): void {
    const holder = spotlightHolder(s);
    this.players.innerHTML = s.players
      .map((p) => {
        const badges: string[] = [];
        if (p.id === s.active && s.phase !== 'gameOver') badges.push('<i class="b turn">Turn</i>');
        if (p.id === holder) badges.push('<i class="b spot">Spotlight</i>');
        if (p.finalist) badges.push('<i class="b fin">Finalist</i>');
        if (p.ko) badges.push('<i class="b ko">KO</i>');
        if (p.jinx.length) badges.push(`<i class="b jinx" title="${esc(p.jinx.map((u) => `${def(s, u).name}: ${def(s, u).text}`).join(' '))}">Trap</i>`);
        if (s.combat?.helper === p.id) badges.push('<i class="b help">Helping</i>');
        const hero = this.view.heroes[p.id];
        const meter = Array.from({ length: 10 }, (_, i) => `<span class="${i < p.rank ? 'on' : ''}"></span>`).join('');
        const ally = p.ally !== null ? def(s, p.ally).name : '—';
        const might = strengthParts(s, p.id);
        const unit = unitCards(p).map((u) => def(s, u).name).join(' + ') || '—';
        return `<div class="chip ${p.id === this.view.human ? 'me' : ''} ${p.id === s.active ? 'active' : ''} ${p.id === this.view.waitingOn ? 'thinking' : ''} ${p.id === this.openChip ? 'open' : ''}" data-player="${p.id}">
          ${hero ? `<img class="avatar ${p.side}" alt="" title="${esc(HERO_BY_ID[hero.id].title)}" src="${heroUrl(hero)}" />` : ''}
          <div class="chip-top"><b class="name">${esc(p.name)}</b><span class="rank">R<em>${p.rank}</em></span></div>
          <div class="meter" role="img" aria-label="Hero Rank ${p.rank} of 10">${meter}</div>
          <div class="chip-line">${hiddenFromTraps(s, p.id) ? '<span class="hid" role="img" aria-label="Secret Identity" title="Secret Identity: safe from rivals’ traps">?</span>' : ''}<span class="might" role="img" aria-label="Combat strength ${might.total}" title="Combat strength">${might.total}</span><span class="hand-count" title="Cards in hand">${p.hand.length}</span><div class="badges">${badges.join('')}</div></div>
          <div class="chip-more">
            <dl class="might-parts"><div class="sum"><dt>Strength</dt><dd>${might.total}</dd></div>${might.parts
              .map((x, i) => `<div><dt>${esc(x.label)}</dt><dd>${i && x.value > 0 ? '+' : ''}${x.value}</dd></div>`)
              .join('')}</dl>
            ${p.origin ? `<div class="chip-ability" title="${esc(ORIGINS[p.origin].text)}">★ ${esc(ORIGINS[p.origin].ability)}</div>` : ''}
            <div class="chip-meta"><span>Unit: ${esc(unit)}</span><span>Ally: ${esc(ally)}</span><span class="side ${p.side}">${p.side === 'hero' ? 'Hero Mode' : 'Secret Identity'}</span></div>
          </div>
        </div>`.replace('class="chip ', `class="chip ${hero ? 'has-hero ' : ''}`);
      })
      .join('');
  }

  private renderBanner(s: GameState): void {
    const me = this.view.human;
    const actor = this.view.waitingOn;
    let text = '';
    let tone = 'info';
    if (s.phase === 'gameOver') text = 'Match over';
    else if (actor === me) {
      tone = 'you';
      if (s.phase === 'main') text = s.players[me].finalist ? 'The Final Showdown awaits. Gear up, then face Colonel Rift.' : 'Your turn: gear up, then pick a district for the emergency call.';
      else if (s.phase === 'troubleOrLoot') text = 'No villain showed up. Fight one from your hand or search the area.';
      else if (s.phase === 'postTurn') text = 'Sort out your gear, then end your turn.';
      else if (s.phase === 'combat' && s.combat!.stage === 'flee') text = s.combat!.fleeQueue.filter((f) => f.player === me).length > 1 ? 'You lost the fight. Pick which villain to escape first.' : 'You lost the fight. Try to escape!';
      else if (s.phase === 'combat') text = s.active === me ? 'Combat! Play cards, ask for help, or continue.' : `Response window: hinder or help ${s.players[s.active].name}?`;
      else if (s.phase === 'helpRequest') text = 'Someone is asking for your help.';
      else if (s.phase === 'looting') text = `${s.players[s.loot!.from].name} is KO! Take one card from the pile.`;
      else if (s.phase === 'charity') {
        const n = s.players[me].hand.length - handLimitFor(s, s.players[me]);
        const to = s.charity!.recipients.map((r) => s.players[r].name);
        text = `Hand limit: pick ${n} card${n === 1 ? '' : 's'} to ${to.length ? `give to ${to.join(' & ')}` : 'discard'}.`;
      }
    } else if (actor !== null) {
      text =
        s.phase === 'looting'
          ? `${s.players[actor].name} is looting ${s.players[s.loot!.from].name}'s cards…`
          : `${s.players[actor].name} is ${s.phase === 'combat' ? 'responding' : s.phase === 'charity' ? 'sharing extra cards' : 'acting'}…`;
    }
    this.banner.textContent = text;
    this.banner.dataset.tone = tone;
  }

  private renderCombat(s: GameState): void {
    const c = s.combat;
    const opening = this.combat.hidden && !!c;
    this.combat.hidden = !c;
    if (!c) {
      this.totals = null;
      this.beats = {};
      return;
    }
    const h = heroTotal(s);
    const v = villainTotal(s);
    const names = c.villains
      .map((x) => (x.uid === s.bossUid ? `${esc(def(s, x.uid).name)} <em class="unmasked">${RIFT_TRUE_NAME}</em>` : esc(def(s, x.uid).name)))
      .join(' + ');
    if (c.isShowdown && this.revealedCombat !== s.turn) {
      this.revealedCombat = s.turn;
      this.showRiftReveal();
    }
    const district = s.district && !c.isShowdown ? DISTRICT_INFO[s.district].name : c.isShowdown ? 'Final Showdown' : '';
    const heroes = [s.players[s.active].name, ...(c.helper !== null ? [s.players[c.helper].name] : [])].map(esc).join(' + ');
    const surge = surgeReady(s) && h <= v && v - h <= s.config.surgeMargin;
    const winning = h > v || surge;
    const lab = [s.active, ...(c.helper !== null ? [c.helper] : [])].reduce((t, pid) => t + labHardened(s, pid), 0);
    const jinxed = [s.active, ...(c.helper !== null ? [c.helper] : [])].filter((pid) => s.players[pid].jinx.length);
    const jinx = jinxed.reduce((t, pid) => t + jinxMod(s, pid), 0);
    this.combat.className = `${c.isShowdown ? 'showdown' : ''} ${winning ? 'winning' : 'losing'}`;
    this.combat.innerHTML = `
      <div class="tug"><i style="width:${Math.round((100 * Math.max(0, h)) / Math.max(1, Math.max(0, h) + v))}%"></i></div>
      <div class="side hero"><small>${heroes}</small><div class="num"><img alt="" src="${heroUrl(this.view.heroes[s.active])}" /><strong data-testid="hero-total">${h}</strong></div></div>
      <div class="vs"><span>${winning ? 'AHEAD' : 'BEHIND'}</span><em>vs</em><small>${esc(district)}</small>${
        notorietyBonus(s) ? `<small class="notoriety" title="Villains hit harder as your Rank rises (max +${s.config.notorietyCap}).">Notoriety +${notorietyBonus(s)}</small>` : ''
      }${
        villainAbility(s) ? `<small class="notoriety ability" title="Added by what the villain card says.">Ability +${villainAbility(s)}</small>` : ''
      }${
        jinxed.length ? `<small class="notoriety" title="${esc(jinxed.flatMap((pid) => s.players[pid].jinx.map((u) => def(s, u).text)).join(' '))}">Trap −${-jinx}</small>` : ''
      }${
        surge ? `<small class="surge" title="${esc(ORIGINS.awakened.text)}">Unstable Surge wins it</small>` : ''
      }</div>
      <div class="side villain"><small>${names}</small><div class="num"><strong data-testid="villain-total">${v}</strong>${c.villains.length ? `<img alt="" src="${import.meta.env.BASE_URL}${c.villains[0].uid === s.bossUid ? 'portraits/rift' : `cards/${s.cards[c.villains[0].uid]}`}.webp" />` : ''}</div></div>
      <div class="combat-foot">${
        c.stage === 'flee'
          ? 'Escape: Action Die 5+ succeeds'
          : `${lab ? `<b class="lab" title="${esc(ORIGINS.kph.text)}">${esc(ORIGINS.kph.ability)} +${lab}</b> · ` : ''}Loot ${combatTreasures(s)} · tie = loss · waiting on ${c.priority === this.view.human ? 'you' : esc(s.players[c.priority].name)}`
      }</div>`;
    this.beatTotals(h, v, winning);
    if (opening && !this.calm) {
      this.combat.animate([{ scale: 0.5, opacity: 0 }, { scale: 1.07, opacity: 1, offset: 0.65 }, { scale: 1 }], { duration: 320, easing: 'ease-out' });
    }
  }

  /**
   * Totals jump and show the change (+5) when a card lands. The panel is rebuilt on every
   * engine step, so beats are kept by start time and picked up where they were.
   */
  private beatTotals(hero: number, villain: number, winning: boolean): void {
    const now = performance.now();
    const was = this.totals;
    this.totals = { hero, villain, winning };
    if (was && !this.calm) {
      if (hero !== was.hero) this.beats.hero = { delta: hero - was.hero, at: now, from: this.counted('hero', was.hero, now) };
      if (villain !== was.villain) this.beats.villain = { delta: villain - was.villain, at: now, from: this.counted('villain', was.villain, now) };
      if (winning !== was.winning) this.beats.lead = { delta: 0, at: now, from: 0 };
    }
    const play = (el: Element, at: number, frames: Keyframe[], duration: number) => {
      if (now - at < duration) el.animate(frames, { duration, easing: 'ease-out', fill: 'forwards' }).currentTime = now - at;
    };
    for (const side of ['hero', 'villain'] as const) {
      const beat = this.beats[side];
      if (!beat || now - beat.at >= BEAT_MS) continue;
      const box = this.combat.querySelector(`.side.${side}`)!;
      const total = box.querySelector('strong')!;
      let shown: Element = total;
      if (now - beat.at < COUNT_MS) {
        // the real total stays in the page for readers; a stand-in does the counting
        const roll = document.createElement('strong');
        roll.setAttribute('aria-hidden', 'true');
        total.after(roll);
        total.classList.add('counted');
        shown = roll;
        const end = side === 'hero' ? hero : villain;
        const tick = () => {
          const t = performance.now();
          if (!roll.isConnected) return;
          if (t - beat.at >= COUNT_MS) {
            roll.textContent = String(end);
            return;
          }
          roll.textContent = String(this.counted(side, end, t));
          requestAnimationFrame(tick);
        };
        tick();
      }
      play(shown, beat.at, [{ scale: 1 }, { scale: 1.55, offset: 0.2 }, { scale: 0.92, offset: 0.55 }, { scale: 1 }], 420);
      const chip = document.createElement('i');
      chip.className = 'beat';
      chip.setAttribute('aria-hidden', 'true'); // the total itself is announced
      chip.textContent = `${beat.delta > 0 ? '+' : '−'}${Math.abs(beat.delta)}`;
      box.append(chip);
      play(chip, beat.at, [{ scale: 0.3, opacity: 0 }, { scale: 1.25, opacity: 1, offset: 0.16 }, { scale: 1, opacity: 1, offset: 0.75 }, { scale: 1, opacity: 0 }], BEAT_MS);
    }
    const lead = this.beats.lead;
    if (lead) play(this.combat.querySelector('.vs span')!, lead.at, [{ scale: 2.2, rotate: '-12deg', opacity: 0 }, { scale: 0.9, opacity: 1, offset: 0.5 }, { scale: 1 }], 360);
  }

  /** The number on show for one side at this moment: `total` unless it is still counting. */
  private counted(side: 'hero' | 'villain', total: number, now: number): number {
    const b = this.beats[side];
    const k = b ? Math.min(1, (now - b.at) / COUNT_MS) : 1;
    return b && k < 1 ? Math.round(b.from + (total - b.from) * (1 - (1 - k) ** 2)) : total;
  }

  private button(a: Action, s: GameState, opts: { primary?: boolean; isDefault?: boolean; label?: string } = {}): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = opts.label ?? actionLabel(s, a);
    b.dataset.action = a.t;
    if (a.t === 'flipSide') b.title = s.players[a.p].side === 'hero' ? 'Switch sides: rivals cannot trap you and you escape more easily, but you are weaker in a fight' : 'Switch sides: stronger in a fight, but rivals can trap you again';
    if (opts.primary) b.classList.add('primary');
    if (opts.isDefault) b.dataset.default = '';
    if (a.t === 'kick' && a.district) {
      b.dataset.district = a.district;
      b.addEventListener('pointerenter', () => this.cb.onDistrictHover(a.district!));
      b.addEventListener('pointerleave', () => this.cb.onDistrictHover(null));
    }
    b.addEventListener('click', () => this.cb.onAction(a));
    return b;
  }

  private dealView(s: GameState) {
    return { state: s, human: this.view.human, legal: this.view.legal, guided: !!this.view.guided };
  }

  private dealButton(kind: DealKind, label: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.dataset.deal = kind;
    if (kind === 'help' && !this.deal.open) b.dataset.askHelp = '';
    b.addEventListener('click', () => this.deal.show(kind));
    return b;
  }

  private renderActions(s: GameState): void {
    this.actions.innerHTML = '';
    if (this.view.waitingOn !== this.view.human || s.phase === 'helpRequest') return;
    const legal = this.view.legal;
    const bar = legal.filter((a) => actionHandCard(s, a) === null || (a.t === 'flee' && a.method === 'bomb'));
    const groups: HTMLElement[] = [];
    const group = (title: string, cls = '') => {
      const g = document.createElement('div');
      g.className = `group ${cls}`;
      if (title) {
        const t = document.createElement('span');
        t.className = 'group-title';
        t.textContent = title;
        g.append(t);
      }
      groups.push(g);
      return g;
    };

    const kicks = bar.filter((a) => a.t === 'kick');
    if (kicks.length) {
      const g = group('', 'kicks');
      kicks.forEach((a, i) => g.append(this.button(a, s, { primary: true, isDefault: i === 0 })));
    }
    const flee = bar.filter((a) => a.t === 'flee');
    if (flee.length) {
      const g = group('Escape');
      flee.forEach((a) => g.append(this.button(a, s, { primary: a.method === 'roll', isDefault: a.method === 'roll' })));
    }
    const deals = dealKinds(this.dealView(s));
    const asks = deals.includes('help');
    const pass = bar.find((a) => a.t === 'pass');
    if (pass || asks) {
      const g = group('');
      const label = s.active === this.view.human ? 'Resolve combat' : 'Let it be (continue)';
      if (pass) g.append(this.button(pass, s, { primary: true, isDefault: true, label }));
      if (asks) g.append(this.dealButton('help', 'Ask for help…'));
    }
    const loot = bar.find((a) => a.t === 'loot');
    if (loot) {
      const g = group('');
      g.append(this.button(loot, s, { primary: true, isDefault: true }));
      if (legal.some((a) => a.t === 'fightFromHand')) {
        const hint = document.createElement('span');
        hint.className = 'hint';
        hint.textContent = 'or click a villain in your hand';
        g.append(hint);
      }
    }
    const misc = bar.filter((a) => ['flipSide', 'scan', 'passSpotlight'].includes(a.t));
    const unused = s.players[this.view.human].items.filter((i) => !i.equipped).length;
    const open = { gear: `Gear${unused ? ` (${unused} unused)` : ''}…`, trade: 'Trade…', sell: 'Sell…' } as const;
    if (misc.length || deals.some((k) => k !== 'help')) {
      const g = group('', 'misc');
      for (const k of ['gear', 'trade', 'sell'] as const) if (deals.includes(k)) g.append(this.dealButton(k, open[k]));
      misc.forEach((a) => g.append(this.button(a, s)));
    }
    const end = bar.find((a) => a.t === 'endTurn');
    if (end) {
      const g = group('');
      g.append(this.button(end, s, { primary: true, isDefault: true }));
    }
    this.actions.append(...groups);
  }

  private renderHand(s: GameState): void {
    const me = s.players[this.view.human];
    const playable = new Set(this.view.legal.map((a) => actionHandCard(s, a)).filter((x): x is number => x !== null));
    const key = (uid: number) => `${uid}:${s.cards[uid]}`;
    const wanted = new Set(me.hand.map(key));
    // cards that stay keep their element, so hover, focus and running flips survive a redraw
    const kept = new Map<string, { el: HTMLElement; x: number }>();
    for (const el of [...this.hand.children] as HTMLElement[]) {
      if (el.dataset.key && wanted.has(el.dataset.key)) kept.set(el.dataset.key, { el, x: el.offsetLeft });
      else el.remove();
    }
    if (me.hand.length === 0) {
      this.hand.innerHTML = `<p class="empty">${me.ko ? 'KO: you are back on your next turn.' : 'Your hand is empty.'}</p>`;
      return;
    }
    const n = me.hand.length;
    const half = Math.max(1, (n - 1) / 2);
    let dealt = 0;
    me.hand.forEach((uid, i) => {
      const el = kept.get(key(uid))?.el ?? this.handCard(s, uid, dealt++);
      const t = (i - (n - 1) / 2) / half; // -1 at the left edge of the fan, 1 at the right
      el.style.setProperty('--tilt', `${(t * Math.min(8, n * 1.1)).toFixed(2)}deg`);
      el.style.setProperty('--raise', `${((1 - t * t) * Math.min(12, n * 1.5)).toFixed(1)}px`);
      el.classList.toggle('playable', playable.has(uid));
      if (this.hand.children[i] !== el) this.hand.insertBefore(el, this.hand.children[i] ?? null);
    });
    if (this.calm) return;
    for (const { el, x } of kept.values()) {
      const dx = x - el.offsetLeft;
      if (dx) el.animate([{ translate: `${dx}px 0` }, { translate: '0 0' }], { duration: 220, easing: 'ease-out' });
    }
  }

  /** A card's picture arrived after the card was painted. */
  repaintCard(defId: string): void {
    const s = this.view.state;
    if (!s) return;
    for (const el of document.querySelectorAll<HTMLElement>('.hand-card, .loot-card')) {
      if (s.cards[Number(el.dataset.uid)] !== defId) continue;
      const img = el.querySelector('img');
      if (img) img.src = cardFaceUrl(defId);
      else el.querySelector('.flip canvas:not(.back)')?.replaceWith(cardPicture(cardFace(defId)));
    }
  }

  /** A hand card: fixed hit area outside, tilted and lifted card inside, flipped in from its back. */
  private handCard(s: GameState, uid: number, order: number): HTMLButtonElement {
    const d = def(s, uid);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hand-card';
    b.dataset.uid = String(uid);
    b.dataset.key = `${uid}:${s.cards[uid]}`;
    b.setAttribute('aria-label', `${d.name}, ${kindLabel(d)}. ${d.text}`);
    b.innerHTML = '<span class="lift"><span class="flip"></span></span>';
    const flip = b.querySelector<HTMLElement>('.flip')!;
    flip.append(cardPicture(cardFace(d.id)));
    if (!this.calm) {
      const back = cardPicture(cardBack(d.deck));
      back.className = 'back';
      flip.append(back);
      flip.classList.add('dealt');
      flip.style.animationDelay = `${order * 55}ms`;
    }
    flip.addEventListener('animationend', () => {
      flip.classList.remove('dealt');
      flip.querySelector('.back')?.remove();
    });
    b.addEventListener('click', (e) => {
      if (e.detail > 0) b.blur(); // a mouse or touch pick must not leave the card lifted by keyboard focus
      if (this.openCard === uid) this.closeMenu();
      else {
        this.openCard = uid;
        this.renderMenu(this.view.state!);
      }
    });
    return b;
  }

  private renderMenu(s: GameState): void {
    const uid = this.openCard!;
    const me = s.players[this.view.human];
    if (!me.hand.includes(uid)) return this.closeMenu();
    const d = def(s, uid);
    const acts = this.view.legal.filter((a) => actionHandCard(s, a) === uid);
    this.menu.hidden = false;
    this.menu.innerHTML = `<div class="menu-head"><b>${esc(d.name)}</b><small>${esc(kindLabel(d))}</small><p>${esc(d.text)}</p><p class="hold-hint">Hold any card to see it large.</p></div>`;
    const list = document.createElement('div');
    list.className = 'menu-actions';
    if (!acts.length) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = this.view.waitingOn === this.view.human ? 'Cannot be played right now.' : 'Wait for your turn or a response window.';
      list.append(p);
    }
    const hidden = d.kind === 'trap' && acts.length ? s.players.filter((o) => o.id !== me.id && !o.ko && hiddenFromTraps(s, o.id)).map((o) => o.name) : [];
    if (hidden.length) {
      const p = document.createElement('p');
      p.className = 'hint';
      p.textContent = `Out of reach in their Secret Identity: ${hidden.join(', ')}.`;
      list.append(p);
    }
    const picks = acts.filter((a) => a.t === 'levelUp' && a.fetch !== undefined);
    if (picks.length) {
      const p = document.createElement('p');
      p.className = 'fetch-hint';
      p.textContent = 'Raise your Rank and take one of these:';
      const row = document.createElement('div');
      row.className = 'fetch-pile';
      for (const a of picks) {
        const c = def(s, (a as Extract<Action, { t: 'levelUp' }>).fetch!);
        const b = this.button(a, s);
        b.className = 'loot-card';
        b.dataset.uid = String((a as Extract<Action, { t: 'levelUp' }>).fetch);
        b.title = `${c.name}: ${c.text}`;
        b.setAttribute('aria-label', b.textContent ?? '');
        b.innerHTML = `<img alt="" src="${cardFaceUrl(c.id)}" draggable="false">`;
        b.addEventListener('click', () => this.closeMenu());
        row.append(b);
      }
      list.append(p, row);
    }
    for (const a of acts) {
      if (picks.includes(a)) continue;
      const b = this.button(a, s);
      b.addEventListener('click', () => this.closeMenu());
      list.append(b);
    }
    this.menu.append(list);
    const el = this.hand.querySelector<HTMLElement>(`[data-uid="${uid}"]`);
    if (el) {
      const r = el.getBoundingClientRect();
      const mw = Math.min(300, window.innerWidth - 16);
      this.menu.style.width = `${mw}px`;
      this.menu.style.left = `${Math.max(8, Math.min(window.innerWidth - mw - 8, r.left + r.width / 2 - mw / 2))}px`;
      const short = document.body.dataset.layout === 'short';
      if (short) {
        // no height above the hand on a phone: the menu stands beside the card
        const half = (r.width / 2) * 1.6 + 8;
        const mid = r.left + r.width / 2;
        this.menu.style.left = `${mid + half + mw + 8 <= window.innerWidth ? mid + half : Math.max(8, mid - half - mw)}px`;
      }
      const bottom = short ? 8 : window.innerHeight - r.bottom + r.height * LIFT + 18;
      this.menu.style.bottom = `${bottom}px`;
      this.menu.style.maxHeight = `${window.innerHeight - bottom - 8}px`; // a long menu scrolls instead of leaving the screen
    }
    for (const c of this.hand.children) c.classList.toggle('selected', c === el);
  }

  private closeMenu(): void {
    this.openCard = null;
    this.menu.hidden = true;
    this.menu.innerHTML = '';
    this.hand.querySelector('.selected')?.classList.remove('selected');
  }

  private renderLog(s: GameState): void {
    const items = s.log.slice(-12);
    this.logList.innerHTML = items.map((t) => `<li class="${t.startsWith('—') ? 'turn' : ''}">${esc(secondPerson(t))}</li>`).join('');
    this.logList.scrollTop = this.logList.scrollHeight;
  }
}
