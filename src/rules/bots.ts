import {
  apply,
  cardValue,
  combatTreasures,
  def,
  districtChaos,
  fighterStrength,
  handCapacity,
  heroTotal,
  isLegal,
  legalActions,
  spotlightHolder,
  strongestRivalPower,
  villainTotal,
} from './engine';
import type { Action, DistrictId, GameState, PlayerState } from './types';

export type Bot = (s: GameState, pid: number) => Action;

function margin(s: GameState): number {
  return heroTotal(s) - villainTotal(s);
}

function after(s: GameState, a: Action): GameState {
  return apply(s, a).state;
}

/** Deterministic per-state coin used for "sometimes" choices without touching the game RNG. */
function coin(s: GameState, pid: number, salt: number): number {
  let h = (s.turn * 73856093) ^ (pid * 19349663) ^ (salt * 83492791) ^ s.rng;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function itemBonus(s: GameState, uid: number): number {
  return def(s, uid).bonus ?? 0;
}

/** What an ally adds to a typical fight for this player: the printed bonus plus the worth of its ability now. */
export function allyWorth(s: GameState, p: PlayerState, uid: number): number {
  const d = def(s, uid);
  const worn = p.items.filter((i) => i.equipped).map((i) => def(s, i.uid));
  let t = (d.bonus ?? 0) + (d.fleeBonus ?? 0) * 0.35 + (d.vsTagBonus?.bonus ?? 0) * 0.35 + (d.districtBonus?.bonus ?? 0) * 0.35;
  if (d.withTagBonus) t += d.withTagBonus.bonus * (worn.some((i) => i.tags?.includes(d.withTagBonus!.tag)) ? 1 : 0.1);
  if (d.perHandItemBonus) t += Math.min(d.perHandItemBonus.max, worn.filter((i) => i.slot === 'hand1' || i.slot === 'hand2').length * d.perHandItemBonus.each);
  const syn = d.powerSynergy;
  if (syn && p.powers.some((u) => syn.powers.includes(s.cards[u]))) t += (syn.bonus ?? 0) + (syn.fleeBonus ?? 0) * 0.35;
  t += (d.teamBonus ?? 0) * 0.4 + (d.extraLoot ?? 0) * 0.5;
  for (const key of ['immuneLoss', 'absorbPenalty', 'extraHandSlot', 'calmsChaos', 'peekAlarm', 'ignoreEnhancerUpTo'] as const) if (d[key]) t += 0.5;
  for (const key of ['cancelTrapOn', 'ignoreFleePenalty', 'passSpotlight', 'returnOnSacrificeOn', 'autoEscapeTag'] as const) if (d[key]) t += 0.25;
  return t;
}

/** The same for a power: the printed bonus plus the worth of its ability. */
export function powerWorth(s: GameState, p: PlayerState, uid: number): number {
  const d = def(s, uid);
  let t = (d.bonus ?? 0) + (d.fleeBonus ?? 0) * 0.35 + (d.vsTagBonus?.bonus ?? 0) * 0.35 + (d.vsLevelBonus?.bonus ?? 0) * 0.35 + (d.chaosBonus ?? 0) * 0.5;
  if (d.absorbPower) t += strongestRivalPower(s, p.id);
  if (d.healRank) t += 0.7;
  if (d.cancelTrapOn || d.ignoreFleePenalty) t += 0.25;
  return t;
}

/** How much a card from the discards is worth to this player. */
function fetchWorth(s: GameState, p: PlayerState, uid: number): number {
  const kind = def(s, uid).kind;
  return kind === 'ally' ? allyWorth(s, p, uid) : kind === 'power' ? powerWorth(s, p, uid) : 1;
}

// ---------------------------------------------------------------- bargaining

/** What a set of table items is worth to a player: the best gear they can wear, plus a little for resale. */
function gearWorth(s: GameState, p: PlayerState, uids: number[]): number {
  const value = (u: number) => {
    const d = def(s, u);
    return (d.bonus ?? 0) + (d.fleeBonus ?? 0) * 0.35 + (d.vsTagBonus?.bonus ?? 0) * 0.35;
  };
  const inSlot = (slot: string) => uids.filter((u) => (def(s, u).slot ?? 'none') === slot).map(value).sort((a, b) => b - a);
  let t = inSlot('none').reduce((x, y) => x + y, 0);
  for (const slot of ['head', 'body', 'feet', 'ride']) t += inSlot(slot)[0] ?? 0;
  const cap = handCapacity(s, p);
  const ones = inSlot('hand1');
  const sum = (n: number) => ones.slice(0, n).reduce((x, y) => x + y, 0);
  t += Math.max(sum(cap), (inSlot('hand2')[0] ?? 0) + sum(cap - 2));
  return t + uids.reduce((x, u) => x + (def(s, u).gold ?? 0), 0) * 0.0015;
}

function swapGain(s: GameState, pid: number, gives: number[], gets: number[]): number {
  const p = s.players[pid];
  const now = p.items.map((i) => i.uid);
  return gearWorth(s, p, [...now.filter((u) => !gives.includes(u)), ...gets]) - gearWorth(s, p, now);
}

/** Would `to` take this trade? A gift always; a swap that helps them, and does not feed a rival close to winning. */
function likesTrade(s: GameState, from: number, to: number, give: number[], get: number[]): boolean {
  if (get.length === 0) return give.length > 0;
  const mine = swapGain(s, to, get, give);
  const theirs = swapGain(s, from, give, get);
  const lead = s.players[from].rank - s.players[to].rank;
  const fear = s.players[from].rank >= s.config.maxRank - 2 ? 1.5 : lead > 1 ? 0.8 : 0.25;
  return mine >= 0.3 && mine >= theirs * fear;
}

/** A reward in loot cards: an item counts for what it adds to the helper's own gear. */
function rewardWorth(s: GameState, to: number, share: number, items: number[]): number {
  return share + (items.length ? Math.max(0.5, swapGain(s, to, [], items)) / 1.5 : 0);
}

/** Loot cards a helper asks for. A rival well ahead pays more: one card per Rank of lead beyond the first. */
function helpPrice(s: GameState, to: number): number {
  return 1 + Math.max(0, s.players[s.active].rank - s.players[to].rank - 1);
}

/** Winning this fight would bring the active player to the top: nobody sane helps. */
function helpIsMad(s: GameState): boolean {
  const c = s.combat!;
  const gain = c.villains.reduce((t, v) => t + (def(s, v.uid).ranksGranted ?? 1), 0);
  return c.isShowdown || s.players[s.active].rank + gain >= s.config.maxRank;
}

/** Ask the strongest rival who can turn this fight and whose price we can pay. */
function askForHelp(s: GameState, pid: number, haggle: boolean): Action | null {
  if (helpIsMad(s)) return null;
  const c = s.combat!;
  const gap = 1 - margin(s);
  const total = combatTreasures(s);
  // a Rank is worth a modest piece of gear, the least missed first
  const loss = (u: number) => -swapGain(s, pid, [u], []);
  const spare = s.players[pid].items.map((i) => i.uid).filter((u) => loss(u) <= 2.5).sort((a, b) => loss(a) - loss(b));
  const able = s.players
    .filter((o) => o.id !== pid && !o.ko && fighterStrength(s, o.id) >= gap - 3) // they may add a card of their own
    .sort((a, b) => fighterStrength(s, b.id) - fighterStrength(s, a.id));
  for (const o of able) {
    const before = c.asked.filter((id) => id === o.id).length;
    // a person may hold out for more once; a bot's price is known
    if (before >= (o.isBot ? 1 : 2)) continue;
    const price = helpPrice(s, o.id) + before;
    const share = before ? total : Math.min(total, haggle ? price : Math.max(price, Math.ceil(total / 2)));
    const items: number[] = [];
    for (const u of spare) {
      if (rewardWorth(s, o.id, share, items) >= price) break;
      items.push(u);
    }
    if (rewardWorth(s, o.id, share, items) < price) continue;
    const a: Action = { t: 'askHelp', p: pid, target: o.id, share, ...(items.length && { items }) };
    if (isLegal(s, a)) return a;
  }
  return null;
}

/** One swap a turn at most: something we do not wear for something we would. */
function offerTrade(s: GameState, pid: number): Action | null {
  if (s.tradesOffered > 0) return null;
  let best: { a: Action; gain: number } | null = null;
  for (const o of s.players) {
    if (o.id === pid || o.ko || (!o.isBot && coin(s, pid, 77) < 0.5)) continue; // do not pester the person
    for (const mine of s.players[pid].items) {
      for (const theirs of o.items) {
        const gain = swapGain(s, pid, [mine.uid], [theirs.uid]);
        if (gain < 1 || (best && gain <= best.gain) || !likesTrade(s, pid, o.id, [mine.uid], [theirs.uid])) continue;
        best = { a: { t: 'trade', p: pid, target: o.id, give: [mine.uid], get: [theirs.uid] }, gain };
      }
    }
  }
  return best && isLegal(s, best.a) ? best.a : null;
}

/** Powers to give up for a better one in hand that does not fit under our Rank. */
function makeRoom(s: GameState, p: PlayerState): number | null {
  const rank = (u: number) => def(s, u).rank ?? 0;
  const worth = (u: number) => powerWorth(s, p, u);
  const used = p.powers.reduce((t, u) => t + rank(u), 0);
  for (const uid of p.hand) {
    if (def(s, uid).kind !== 'power') continue;
    for (const old of p.powers) if (used - rank(old) + rank(uid) <= p.rank && used + rank(uid) > p.rank && worth(uid) > worth(old)) return old;
  }
  return null;
}

/**
 * Go undercover while alone in the lead: that is when rivals aim their traps. Hiding all the time
 * loses more fights than it saves cards (artifacts/cover-sim.ts), and the Final Showdown needs every point.
 */
function wantsCover(s: GameState, p: PlayerState): boolean {
  return s.config.hiddenFromTraps && !p.finalist && p.rank >= 5 && s.players.every((o) => o.id === p.id || o.rank < p.rank);
}

/** How a bot plays. Every bot follows the same rules and sees only its own hand. */
export interface Style {
  /** Share of its turns in which it leaves the cards in its hand unplayed. */
  idle: number;
  /** Share of the fights it could spoil in which it does so. */
  meddle: number;
  /** Offers the lowest price a helper would take, instead of half the loot. */
  haggle: boolean;
  /** Teams up with the other bots against the person: spoils their fights first, aims traps at them, helps them only while they are behind. */
  gang: boolean;
}

export type Difficulty = 'normal' | 'hard' | 'veryHard';

/** Tuned with artifacts/win-sim.ts: against three rivals an equal player wins about 38%, 24% and 12%. */
export const DIFFICULTY: Record<Difficulty, { label: string; note: string; style: Style }> = {
  normal: { label: 'Normal', note: 'Rivals miss chances and rarely spoil your fights.', style: { idle: 0.6, meddle: 0.2, haggle: false, gang: false } },
  hard: { label: 'Hard', note: 'Rivals use every card they can.', style: { idle: 0, meddle: 1, haggle: false, gang: false } },
  veryHard: { label: 'Very Hard', note: 'Rivals bargain hard and team up against you.', style: { idle: 0, meddle: 1, haggle: true, gang: true } },
};

/**
 * Heuristic bot v2: builds its hero, fights when it can win, bargains for help,
 * swaps spare gear, and sabotages players close to winning.
 */
export const makeBot = (style: Style): Bot => (s, pid) => {
  const acts = legalActions(s, pid);
  const p = s.players[pid];
  const find = (pred: (a: Action) => boolean) => acts.find(pred);

  // Relay's peek: a villain we beat comfortably > a card for the hand > a fight we lose > a trap.
  if (s.phase === 'peek') {
    const score = (a: Action): number => {
      const d = def(s, (a as { uid: number }).uid);
      if (d.kind === 'villain') {
        const m = margin(after(s, a));
        return m > 0 ? 20 + (d.level ?? 0) : -10 + m;
      }
      return d.kind === 'trap' ? -30 : 5 + cardValue(s, (a as { uid: number }).uid);
    };
    return [...acts].sort((x, y) => score(y) - score(x))[0];
  }

  // Looting: take the most valuable card. Charity: give away the least valuable.
  if (s.phase === 'looting' || s.phase === 'charity') {
    const ranked = [...acts].sort((x, y) => cardValue(s, (y as { uid: number }).uid) - cardValue(s, (x as { uid: number }).uid));
    return s.phase === 'looting' ? ranked[0] : ranked[ranked.length - 1];
  }

  if (s.phase === 'helpRequest') {
    const h = s.help!;
    if (helpIsMad(s) || (style.gang && !s.players[s.active].isBot && s.players[s.active].rank > p.rank)) return { t: 'answerHelp', p: pid, accept: false };
    const price = helpPrice(s, pid);
    if (rewardWorth(s, pid, h.share, h.items) >= price) return { t: 'answerHelp', p: pid, accept: true };
    return { t: 'answerHelp', p: pid, accept: false, want: price };
  }

  if (s.phase === 'tradeRequest') {
    const t = s.trade!;
    return { t: 'answerTrade', p: pid, accept: likesTrade(s, t.from, pid, t.give, t.get) };
  }

  if (s.phase === 'combat' && s.combat!.stage === 'flee') {
    const c = s.combat!;
    const bad = def(s, c.villains[c.fleeQueue[0].villainIdx].uid).badStuff!;
    const severe = bad.kind === 'ko' || (def(s, c.villains[c.fleeQueue[0].villainIdx].uid).fleeMod ?? 0) <= -2 && bad.kind === 'loseRank' || (bad.kind === 'loseRank' && bad.n >= 2) || (bad.kind === 'discardHand' && p.hand.length >= 3);
    if (severe) {
      const escape = find((a) => a.t === 'flee' && a.method === 'sacrifice') ?? find((a) => a.t === 'flee' && a.method === 'bomb');
      if (escape) return escape;
    }
    return find((a) => a.t === 'flee' && a.method === 'roll')!;
  }

  if (s.phase === 'combat') {
    const c = s.combat!;
    const pass = find((a) => a.t === 'pass')!;
    const onHeroSide = pid === s.active || pid === c.helper;
    const m = margin(s);
    if (onHeroSide) {
      if (m > 0) return pass;
      // Cheapest hero-side card that turns the fight.
      const boosts = acts
        .filter((a) => (a.t === 'oneshot' && a.side === 'heroes') || a.t === 'playAlly' || (a.t === 'enhance' && (def(s, a.uid).enhance ?? 0) < 0))
        .map((a) => ({ a, m: margin(after(s, a)), cost: cardValue(s, (a as { uid: number }).uid) }))
        .filter((x) => x.m > 0)
        .sort((x, y) => x.cost - y.cost);
      if (boosts.length) return boosts[0].a;
      if (pid === s.active && c.helper === null) return askForHelp(s, pid, style.haggle) ?? pass;
      return pass;
    }
    // Opponent: sabotage when the hero is winning and is a threat.
    if (m <= 0) return pass;
    const active = s.players[s.active];
    const gain = c.villains.reduce((t, v) => t + (def(s, v.uid).ranksGranted ?? 1), 0);
    const threat =
      c.isShowdown ||
      active.rank + gain >= s.config.maxRank - 1 ||
      spotlightHolder(s) === s.active ||
      active.rank > p.rank + 1 ||
      (style.gang ? !active.isBot : coin(s, pid, c.oneshots.length + c.villains.length) < 0.25);
    if (!threat || (style.meddle < 1 && coin({ ...s, rng: 0 }, pid, 31) >= style.meddle)) return pass;
    const sabotage = acts
      .filter((a) => a.t === 'enhance' || a.t === 'wandering' || (a.t === 'oneshot' && a.side === 'villains') || (a.t === 'trap' && a.target === s.active))
      .filter((a) => !(a.t === 'enhance' && (def(s, a.uid).enhance ?? 0) < 0))
      .map((a) => ({ a, m: margin(after(s, a)), cost: cardValue(s, (a as { uid: number }).uid) }))
      .sort((x, y) => (x.m <= 0 ? 0 : 1) - (y.m <= 0 ? 0 : 1) || x.cost - y.cost);
    if (sabotage.length && sabotage[0].m <= 0) return sabotage[0].a;
    // no single card is enough: start with the heaviest if our cards together turn it
    const heaviest = new Map<number, { a: Action; hit: number }>();
    for (const x of sabotage) {
      const uid = (x.a as { uid: number }).uid;
      if (m - x.m > (heaviest.get(uid)?.hit ?? 0)) heaviest.set(uid, { a: x.a, hit: m - x.m });
    }
    const hits = [...heaviest.values()].sort((x, y) => y.hit - x.hit);
    if (hits.reduce((t, x) => t + x.hit, 0) >= m && (c.isShowdown || active.rank >= s.config.maxRank - 3)) return hits[0].a;
    return pass;
  }

  // an idle turn: straight to the emergency call, with the hand unplayed
  if (style.idle > 0 && s.phase !== 'postTurn' && coin({ ...s, rng: 0 }, pid, 57) < style.idle) {
    const call = s.phase === 'main' ? acts.filter((a) => a.t === 'kick') : acts.filter((a) => a.t === 'loot');
    if (call.length) return call[Math.floor(coin({ ...s, rng: 0 }, pid, 58) * call.length)];
  }

  // between fights: build the hero first, whatever the phase.
  // Vox: hand the Media Spotlight to the strongest rival in reach.
  const pass = acts
    .filter((a) => a.t === 'passSpotlight')
    .sort((x, y) => s.players[(y as { target: number }).target].rank - s.players[(x as { target: number }).target].rank)[0];
  if (pass) return pass;
  const unit = find((a) => a.t === 'playUnit' && (p.unit === null || (p.teamUp !== null && p.unit2 === null)));
  if (unit) return unit;
  const teamUp = find((a) => a.t === 'playTeamUp');
  if (teamUp) return teamUp;
  const power = acts
    .filter((a) => a.t === 'playPower')
    .sort((x, y) => powerWorth(s, p, (y as { uid: number }).uid) - powerWorth(s, p, (x as { uid: number }).uid))[0];
  if (power) return power;
  const old = makeRoom(s, p);
  if (old !== null) return { t: 'drop', p: pid, uid: old };
  const ally = acts
    .filter((a): a is Extract<Action, { t: 'playAlly' }> => a.t === 'playAlly')
    .sort((x, y) => allyWorth(s, p, y.uid) - allyWorth(s, p, x.uid))
    .find((a) => p.ally === null || allyWorth(s, p, a.uid) > allyWorth(s, p, p.ally) + 0.25);
  if (ally) return ally;
  const item = find((a) => a.t === 'playItem');
  if (item) return item;
  for (const a of acts) {
    if (a.t !== 'equip') continue;
    const slot = def(s, a.uid).slot;
    const blocking = p.items.filter((i) => {
      if (!i.equipped) return false;
      const os = def(s, i.uid).slot;
      const hand = (x?: string) => x === 'hand1' || x === 'hand2';
      return os === slot || (hand(os) && hand(slot));
    });
    const lose = blocking.reduce((t, i) => t + itemBonus(s, i.uid), 0);
    if (blocking.length === 0 || itemBonus(s, a.uid) > lose) return a;
  }
  const sell = find((a) => a.t === 'sell');
  if (sell && p.rank <= 8) return sell;
  // steal from whoever is ahead; with a pick from the discards, take the best card
  const lvl = acts
    .filter((a): a is Extract<Action, { t: 'levelUp' }> => a.t === 'levelUp' && (a.target === pid || !!def(s, a.uid).stealRank))
    .sort((x, y) => s.players[y.target].rank - s.players[x.target].rank || (y.fetch === undefined ? 0 : fetchWorth(s, p, y.fetch)) - (x.fetch === undefined ? 0 : fetchWorth(s, p, x.fetch)))[0];
  if (lvl) return lvl;
  const leader = s.players
    .filter((o) => o.id !== pid && !o.ko)
    .sort((a, b) => b.rank - a.rank)[0];
  if (leader && leader.rank >= 6 && leader.rank >= p.rank) {
    const trap = find((a) => a.t === 'trap' && a.target === leader.id);
    if (trap) return trap;
  }
  if (style.gang) {
    const trap = acts
      .filter((a): a is Extract<Action, { t: 'trap' }> => a.t === 'trap' && !s.players[a.target].isBot && s.players[a.target].rank >= p.rank - 1)
      .sort((x, y) => s.players[y.target].rank - s.players[x.target].rank)[0];
    if (trap) return trap;
  }
  const trade = offerTrade(s, pid);
  if (trade) return trade;

  if (s.phase === 'troubleOrLoot') {
    const fights = acts
      .filter((a) => a.t === 'fightFromHand')
      .map((a) => ({ a, m: margin(after(s, a)) }))
      .filter((x) => x.m >= 3)
      .sort((x, y) => y.m - x.m);
    if (fights.length) return fights[0].a;
    return find((a) => a.t === 'loot')!;
  }

  const flip = find((a) => a.t === 'flipSide');
  if (flip && (p.side === 'civilian') !== wantsCover(s, p)) return flip;

  const kicks = acts.filter((a): a is Extract<Action, { t: 'kick' }> => a.t === 'kick');
  if (kicks.length > 1) {
    let base = p.rank + (p.side === 'hero' ? 1 : -1);
    for (const it of p.items) if (it.equipped) base += itemBonus(s, it.uid);
    for (const uid of p.powers) base += itemBonus(s, uid);
    if (p.ally !== null) base += itemBonus(s, p.ally);
    const score = (d: DistrictId) =>
      -districtChaos(s, d) * 1.5 + (d === 'downtown' ? 1 : 0) + (d === 'harbor' ? 0.5 : 0) + (d === 'ruins' ? (base >= 12 ? 2 : -3) : 0);
    return [...kicks].sort((x, y) => score(y.district!) - score(x.district!))[0];
  }
  return find((a) => a.t === 'kick' || a.t === 'endTurn')!;
};

/** The reference bot of every simulation. */
export const heuristicBot: Bot = makeBot(DIFFICULTY.hard.style);

export const RIVAL_BOT: Record<Difficulty, Bot> = {
  normal: makeBot(DIFFICULTY.normal.style),
  hard: heuristicBot,
  veryHard: makeBot(DIFFICULTY.veryHard.style),
};

/** Fuzzing bot: uniformly random legal actions, biased toward ending phases. */
export function makeRandomBot(seed: number): Bot {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (s, pid) => {
    const acts = legalActions(s, pid);
    // free combinations are not listed: try a random trade or an item on top of the reward now and then
    if (next() < 0.25) {
      const pick = (uids: number[]) => uids.filter(() => next() < 0.4);
      const items = (id: number) => s.players[id].items.map((i) => i.uid);
      const target = Math.floor(next() * s.players.length);
      const ask = acts.find((a) => a.t === 'askHelp');
      const odd: Action = ask ? { ...ask, items: pick(items(pid)) } as Action : { t: 'trade', p: pid, target, give: pick(items(pid)), get: pick(items(target)) };
      if (isLegal(s, odd)) return odd;
    }
    const weights = acts.map((a) => (['pass', 'kick', 'endTurn', 'loot', 'answerHelp', 'flee'].includes(a.t) ? 4 : 1));
    let r = next() * weights.reduce((t, w) => t + w, 0);
    for (let i = 0; i < acts.length; i++) {
      r -= weights[i];
      if (r <= 0) return acts[i];
    }
    return acts[acts.length - 1];
  };
}
