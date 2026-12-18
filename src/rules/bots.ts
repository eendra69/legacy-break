import {
  apply,
  cardValue,
  combatTreasures,
  def,
  districtChaos,
  fighterStrength,
  heroTotal,
  legalActions,
  spotlightHolder,
  villainTotal,
} from './engine';
import type { Action, DistrictId, GameState } from './types';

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

/**
 * Heuristic bot v1: builds its hero, fights when it can win, asks for help,
 * and sabotages players close to winning.
 */
export const heuristicBot: Bot = (s, pid) => {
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
    const c = s.combat!;
    const share = s.help!.share;
    const gain = c.villains.reduce((t, v) => t + (def(s, v.uid).ranksGranted ?? 1), 0);
    const active = s.players[s.active];
    const safe = !c.isShowdown && active.rank + gain < s.config.maxRank;
    // A rival well ahead must pay more: one loot card more per Rank of lead beyond the first.
    const lead = active.rank - p.rank;
    const price = 1 + Math.max(0, lead - 1);
    return find((a) => a.t === 'answerHelp' && a.accept === (safe && share >= price))!;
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
        .filter((a) => (a.t === 'oneshot' && a.side === 'heroes') || a.t === 'playAlly')
        .map((a) => ({ a, m: margin(after(s, a)), cost: cardValue(s, (a as { uid: number }).uid) }))
        .filter((x) => x.m > 0)
        .sort((x, y) => x.cost - y.cost);
      if (boosts.length) return boosts[0].a;
      if (pid === s.active) {
        const asks = acts.filter((a): a is Extract<Action, { t: 'askHelp' }> => a.t === 'askHelp');
        if (asks.length) {
          const half = Math.ceil(combatTreasures(s) / 2);
          const best = [...new Set(asks.map((a) => a.target))].sort(
            (x, y) => fighterStrength(s, y) - fighterStrength(s, x),
          )[0];
          const offer = asks.find((a) => a.target === best && a.share === Math.max(1, half)) ?? asks.find((a) => a.target === best)!;
          return offer;
        }
      }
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
      coin(s, pid, c.oneshots.length + c.villains.length) < 0.25;
    if (!threat) return pass;
    const sabotage = acts
      .filter((a) => a.t === 'enhance' || a.t === 'wandering' || (a.t === 'oneshot' && a.side === 'villains'))
      .filter((a) => !(a.t === 'enhance' && (def(s, a.uid).enhance ?? 0) < 0))
      .map((a) => ({ a, m: margin(after(s, a)), cost: cardValue(s, (a as { uid: number }).uid) }))
      .sort((x, y) => (x.m <= 0 ? 0 : 1) - (y.m <= 0 ? 0 : 1) || x.cost - y.cost);
    if (sabotage.length && sabotage[0].m <= 0) return sabotage[0].a;
    return pass;
  }

  if (s.phase === 'troubleOrLoot') {
    const fights = acts
      .filter((a) => a.t === 'fightFromHand')
      .map((a) => ({ a, m: margin(after(s, a)) }))
      .filter((x) => x.m >= 3)
      .sort((x, y) => y.m - x.m);
    if (fights.length) return fights[0].a;
    return find((a) => a.t === 'loot')!;
  }

  // main / postTurn: build the hero, then kick or end the turn.
  // Vox: hand the Media Spotlight to the strongest rival in reach.
  const pass = acts
    .filter((a) => a.t === 'passSpotlight')
    .sort((x, y) => s.players[(y as { target: number }).target].rank - s.players[(x as { target: number }).target].rank)[0];
  if (pass) return pass;
  const unit = find((a) => a.t === 'playUnit' && p.unit === null);
  if (unit) return unit;
  const power = acts
    .filter((a) => a.t === 'playPower')
    .sort((x, y) => itemBonus(s, (y as { uid: number }).uid) - itemBonus(s, (x as { uid: number }).uid))[0];
  if (power) return power;
  const ally = acts.find(
    (a) => a.t === 'playAlly' && (p.ally === null || itemBonus(s, a.uid) > itemBonus(s, p.ally) + 0),
  );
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
  if (p.side === 'civilian') {
    const flip = find((a) => a.t === 'flipSide');
    if (flip) return flip;
  }
  const sell = find((a) => a.t === 'sell');
  if (sell && p.rank <= 8) return sell;
  const lvl = find((a) => a.t === 'levelUp' && a.target === pid);
  if (lvl) return lvl;
  const leader = s.players
    .filter((o) => o.id !== pid && !o.ko)
    .sort((a, b) => b.rank - a.rank)[0];
  if (leader && leader.rank >= 6 && leader.rank >= p.rank) {
    const trap = find((a) => a.t === 'trap' && a.target === leader.id);
    if (trap) return trap;
  }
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
    const weights = acts.map((a) => (['pass', 'kick', 'endTurn', 'loot', 'answerHelp', 'flee'].includes(a.t) ? 4 : 1));
    let r = next() * weights.reduce((t, w) => t + w, 0);
    for (let i = 0; i < acts.length; i++) {
      r -= weights[i];
      if (r <= 0) return acts[i];
    }
    return acts[acts.length - 1];
  };
}
