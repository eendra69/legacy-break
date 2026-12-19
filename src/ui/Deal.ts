import { MAX_TRADES, combatTreasures, def, heroTotal, saleRanks, sellable, unitCards, villainTotal } from '../rules/engine';
import type { Action, GameState } from '../rules/types';
import { cardFaceUrl } from '../view/cardArt';

export type DealKind = 'help' | 'gear' | 'trade' | 'sell';

export interface DealView {
  state: GameState;
  human: number;
  legal: Action[];
  /** Training Day: only what the lesson allows. */
  guided: boolean;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const SLOT: Record<string, string> = { head: 'head', body: 'body', feet: 'feet', hand1: '1 hand', hand2: '2 hands', ride: 'vehicle' };
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What an item does, in a few words, for the line under its picture. */
function itemLine(s: GameState, uid: number): string {
  const d = def(s, uid);
  const parts = [d.bonus ? `+${d.bonus}` : '', d.fleeBonus ? `${d.fleeBonus > 0 ? '+' : ''}${d.fleeBonus} escape` : '', d.slot ? (SLOT[d.slot] ?? '') : ''];
  return parts.filter(Boolean).join(' · ') || 'item';
}

/** Which of the windows have something to offer right now. */
export function dealKinds({ state: s, human, legal, guided }: DealView): DealKind[] {
  const out: DealKind[] = [];
  if (legal.some((a) => a.t === 'askHelp')) out.push('help');
  if (guided) return out;
  if (legal.some((a) => a.t === 'equip' || a.t === 'unequip' || a.t === 'drop')) out.push('gear');
  if (s.active !== human || !['main', 'troubleOrLoot', 'postTurn'].includes(s.phase)) return out;
  const standing = s.players.filter((p) => !p.ko);
  if (s.tradesOffered < MAX_TRADES && standing.length > 1 && standing.some((p) => p.items.length)) out.push('trade');
  if (saleRanks(s, s.players[human], sellable(s, s.players[human])) > 0) out.push('sell');
  return out;
}

/** The windows where the player puts a deal together: ask for help, swap items, sell, sort gear. */
export class Deal {
  private kind: DealKind | null = null;
  private view: DealView | null = null;
  private target = -1;
  private share = 0;
  private readonly mine = new Set<number>();
  private readonly theirs = new Set<number>();
  /** A power or unit waits for a second press before it is gone. */
  private armed = -1;
  /** Loot cards each rival asked for when they refused, in this fight. */
  private readonly wants = new Map<number, number>();

  constructor(
    private readonly box: HTMLElement,
    private readonly onAction: (a: Action) => void,
    private readonly onChange: () => void,
  ) {
    box.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-k]');
      if (b && this.kind && this.view) this.press(b.dataset.k!, Number(b.dataset.n));
    });
  }

  get open(): boolean {
    return this.kind !== null;
  }

  show(kind: DealKind): void {
    this.kind = kind;
    this.target = -1;
    this.share = -1;
    this.armed = -1;
    this.mine.clear();
    this.theirs.clear();
    const v = this.view;
    if (v && kind === 'sell') for (const a of v.legal) if (a.t === 'sell') a.uids.forEach((u) => this.mine.add(u));
    this.onChange();
    this.box.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  close(): void {
    const kind = this.kind;
    this.reset();
    this.onChange();
    document.querySelector<HTMLElement>(`#actions [data-deal="${kind}"]`)?.focus({ preventScroll: true });
  }

  reset(): void {
    this.kind = null;
  }

  /** Remember a price, so the next offer starts from it. */
  refused(by: number, want: number | undefined): void {
    if (want !== undefined) this.wants.set(by, want);
  }

  /** Draw the open window. False when there is none, or nothing is left to do in it. */
  render(view: DealView): boolean {
    this.view = view;
    if (!view.state.combat) this.wants.clear();
    if (this.kind && !dealKinds(view).includes(this.kind)) this.kind = null;
    if (!this.kind) return false;
    const focus = this.box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
    const scroll = [...this.box.querySelectorAll('.modal-card, .deal-cards')].map((el) => [el.scrollLeft, el.scrollTop]);
    this.box.hidden = false;
    this.box.className = 'modal deal';
    this.box.innerHTML = `<div class="modal-card" role="dialog" aria-labelledby="deal-title">${this[this.kind](view.state, view.human)}</div>`;
    this.box.querySelectorAll('.modal-card, .deal-cards').forEach((el, i) => {
      if (scroll[i]) [el.scrollLeft, el.scrollTop] = scroll[i];
    });
    if (focus?.k) this.box.querySelector<HTMLElement>(`[data-k="${focus.k}"]${focus.n ? `[data-n="${focus.n}"]` : ''}`)?.focus({ preventScroll: true });
    return true;
  }

  // ------------------------------------------------------------ pieces

  private card(s: GameState, uid: number, k: string, line: string, on?: boolean): string {
    const d = def(s, uid);
    return `<button type="button" class="loot-card pick" data-k="${k}" data-n="${uid}" data-uid="${uid}" title="${esc(d.text)}"${
      on === undefined ? '' : ` aria-pressed="${on}"`
    }><img alt="${esc(d.name)}" src="${cardFaceUrl(d.id)}" draggable="false"><span>${esc(line)}</span></button>`;
  }

  private cards(title: string, list: string[], empty: string): string {
    return `<section><h3>${title}</h3><div class="deal-cards">${list.join('') || `<p class="hint">${empty}</p>`}</div></section>`;
  }

  private rivals(s: GameState, ids: number[], note: (id: number) => string): string {
    return `<div class="deal-rivals" role="group" aria-label="Rival">${ids
      .map((id) => `<button type="button" data-k="rival" data-n="${id}" aria-pressed="${id === this.target}"><b>${esc(s.players[id].name)}</b><small>${note(id)}</small></button>`)
      .join('')}</div>`;
  }

  private foot(label: string, ready: boolean, extra = ''): string {
    return `<div class="row"><button type="button" class="primary" data-k="go" ${extra} ${ready ? 'data-default' : 'disabled'}>${label}</button><button type="button" data-k="close">Close</button></div>`;
  }

  // ------------------------------------------------------------ windows

  private asks(): Extract<Action, { t: 'askHelp' }>[] {
    return this.view!.legal.filter((a): a is Extract<Action, { t: 'askHelp' }> => a.t === 'askHelp');
  }

  private help(s: GameState, me: number): string {
    const ids = [...new Set(this.asks().map((a) => a.target))];
    const with_ = (id: number) => heroTotal({ ...s, combat: { ...s.combat!, helper: id } });
    if (!ids.includes(this.target)) {
      this.target = [...ids].sort((a, b) => with_(b) - with_(a))[0];
      this.share = -1;
    }
    const shares = this.asks().filter((a) => a.target === this.target).map((a) => a.share);
    const want = this.wants.get(this.target);
    const total = combatTreasures(s);
    if (!shares.includes(this.share)) this.share = shares.reduce((x, y) => (Math.abs(y - (want ?? total / 2)) <= Math.abs(x - (want ?? total / 2)) ? y : x));
    const items = s.players[me].items.map((i) => i.uid);
    for (const u of [...this.mine]) if (!items.includes(u)) this.mine.delete(u);
    const v = villainTotal(s);
    const name = esc(s.players[this.target].name);
    return `
      <p class="kicker">Ask for help</p>
      <h2 id="deal-title">Who joins your fight?</h2>
      ${this.rivals(s, ids, (id) => `${with_(id)} vs ${v}`)}
      <p class="lede">${want === undefined ? 'A rival far behind you asks for more. The reward is paid only if you win.' : `${name} refused, and wants a reward worth <b>${many(want, 'loot card')}</b>.`}</p>
      <div class="deal-step" role="group" aria-label="Loot cards for ${name}">
        <button type="button" data-k="less" aria-label="One loot card less" ${shares.includes(this.share - 1) ? '' : 'disabled'}>−</button>
        <output aria-live="polite"><b>${this.share}</b> of ${many(total, 'loot card')}</output>
        <button type="button" data-k="more" aria-label="One loot card more" ${shares.includes(this.share + 1) ? '' : 'disabled'}>+</button>
      </div>
      ${this.view!.guided || !items.length ? '' : this.cards('Add an item from your table', items.map((u) => this.card(s, u, 'mine', itemLine(s, u), this.mine.has(u))), '')}
      ${this.foot(`Ask ${name}`, true, 'data-ask')}`;
  }

  private gear(s: GameState, me: number): string {
    const p = s.players[me];
    const can = (t: Action['t'], uid: number) => this.view!.legal.some((a) => a.t === t && 'uid' in a && a.uid === uid);
    const items = p.items.filter((i) => can(i.equipped ? 'unequip' : 'equip', i.uid));
    const team = [...p.powers, ...unitCards(p)].filter((u) => can('drop', u));
    return `
      <p class="kicker">Your table</p>
      <h2 id="deal-title">Sort your gear</h2>
      <div class="deal-cols">${this.cards('Items', items.map((i) => this.card(s, i.uid, 'wear', i.equipped ? 'In use: put away' : 'Not in use: equip', i.equipped)), 'No items on your table.')}
      ${team.length ? this.cards('Powers and units', team.map((u) => this.card(s, u, 'drop', this.armed === u ? 'Sure? Press again' : 'Give up')), '') : ''}</div>
      <div class="row"><button type="button" class="primary" data-k="close" data-default>Done</button></div>`;
  }

  private trade(s: GameState, me: number): string {
    const ids = s.players.filter((p) => p.id !== me && !p.ko).map((p) => p.id);
    if (!ids.includes(this.target)) this.target = [...ids].sort((a, b) => s.players[b].items.length - s.players[a].items.length)[0];
    const name = esc(s.players[this.target].name);
    const row = (id: number, k: 'mine' | 'theirs') => s.players[id].items.map((i) => this.card(s, i.uid, k, itemLine(s, i.uid), this[k].has(i.uid)));
    const gift = this.mine.size > 0 && this.theirs.size === 0;
    return `
      <p class="kicker">Trade · ${many(MAX_TRADES - s.tradesOffered, 'offer')} left this turn</p>
      <h2 id="deal-title">Swap items on the table</h2>
      ${this.rivals(s, ids, (id) => many(s.players[id].items.length, 'item'))}
      <div class="deal-cols">${this.cards('You give', row(me, 'mine'), 'You have no items on the table.')}
      ${this.cards(`You get from ${name}`, row(this.target, 'theirs'), `${name} has no items on the table.`)}</div>
      ${this.foot(gift ? `Give to ${name}` : `Offer to ${name}`, this.mine.size + this.theirs.size > 0)}`;
  }

  private sell(s: GameState, me: number): string {
    const p = s.players[me];
    const pool = sellable(s, p);
    for (const u of [...this.mine]) if (!pool.includes(u)) this.mine.delete(u);
    const gold = [...this.mine].reduce((t, u) => t + (def(s, u).gold ?? 0), 0);
    const ranks = saleRanks(s, p, [...this.mine]);
    const left = gold - ranks * 1000;
    const note = ranks ? (left ? `${left} gold is lost.` : 'Nothing is lost.') : `${1000 - gold} gold more for a Rank.`;
    const where = (u: number) => (p.hand.includes(u) ? 'hand' : p.items.find((i) => i.uid === u)!.equipped ? 'in use' : 'table');
    return `
      <p class="kicker">Sell · 1000 gold buys 1 Rank</p>
      <h2 id="deal-title">Pick what to sell</h2>
      <p class="lede" aria-live="polite"><b>${gold} gold.</b> ${note}</p>
      <div class="deal-cards">${pool.map((u) => this.card(s, u, 'mine', `${def(s, u).gold} · ${where(u)}`, this.mine.has(u))).join('')}</div>
      ${this.foot(ranks ? `Sell for ${many(ranks, 'Rank')}` : 'Sell', ranks > 0)}`;
  }

  // ------------------------------------------------------------ input

  private press(k: string, n: number): void {
    const { state: s, human } = this.view!;
    const toggle = (set: Set<number>) => (set.has(n) ? set.delete(n) : set.add(n));
    switch (k) {
      case 'close':
        return this.close();
      case 'rival':
        this.target = n;
        this.theirs.clear();
        break;
      case 'less':
        this.share--;
        break;
      case 'more':
        this.share++;
        break;
      case 'mine':
        toggle(this.mine);
        break;
      case 'theirs':
        toggle(this.theirs);
        break;
      case 'wear':
        return this.onAction({ t: s.players[human].items.find((i) => i.uid === n)!.equipped ? 'unequip' : 'equip', p: human, uid: n });
      case 'drop':
        if (this.armed !== n) {
          this.armed = n;
          break;
        }
        this.armed = -1;
        return this.onAction({ t: 'drop', p: human, uid: n });
      case 'go': {
        const kind = this.kind;
        const mine = [...this.mine];
        this.reset();
        if (kind === 'sell') this.onAction({ t: 'sell', p: human, uids: mine });
        else if (kind === 'trade') this.onAction({ t: 'trade', p: human, target: this.target, give: mine, get: [...this.theirs] });
        else this.onAction({ t: 'askHelp', p: human, target: this.target, share: this.share, ...(mine.length && { items: mine }) });
        return;
      }
    }
    this.onChange();
  }
}
