import { CARD_BY_ID, CARD_DEFS } from './cards';
import type {
  Action,
  CardDef,
  CombatState,
  CombatVillain,
  Deck,
  DistrictId,
  GameEvent,
  GameState,
  Origin,
  Penalty,
  PlayerState,
  RulesConfig,
  VillainEdge,
  UnitId,
} from './types';

export const DEFAULT_CONFIG: RulesConfig = {
  finalShowdown: true,
  districts: true,
  maxChaos: 3,
  bossLevel: 18,
  spotlightMinRank: 6,
  spotlightEnhancerBonus: 2,
  handLimit: 5,
  fleeTarget: 5,
  maxRank: 10,
  notoriety: 1,
  notorietyCap: 5,
  surgeMargin: 1,
  labHardenedBonus: 1,
  hiddenFromTraps: true,
};

const LOG_CAP = 60;

export const DISTRICT_INFO: Record<DistrictId, { name: string; text: string }> = {
  harbor: { name: 'Harbor District', text: '+1 to escape.' },
  downtown: { name: 'Downtown', text: '+1 loot when you win.' },
  ruins: { name: 'League HQ Ruins', text: 'Villains +2, but +2 loot when you win.' },
};
export const DISTRICT_IDS: DistrictId[] = ['harbor', 'downtown', 'ruins'];

/** District modifiers apply to normal fights only, never to the Final Showdown. */
function activeDistrict(s: GameState): DistrictId | null {
  if (!s.config.districts || !s.combat || s.combat.isShowdown) return null;
  return s.district;
}

export function districtChaos(s: GameState, id: DistrictId): number {
  return s.districts.find((d) => d.id === id)?.chaos ?? 0;
}

// ---------------------------------------------------------------- utilities

export function def(s: GameState, uid: number): CardDef {
  return CARD_BY_ID[s.cards[uid]];
}

function rand(s: GameState): number {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function randInt(s: GameState, n: number): number {
  return Math.floor(rand(s) * n);
}

function shuffle(s: GameState, arr: number[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(s, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
}

function log(s: GameState, ev: GameEvent[], text: string): void {
  s.log.push(text);
  if (s.log.length > LOG_CAP) s.log.splice(0, s.log.length - LOG_CAP);
  ev.push({ type: 'log', text });
}

function draw(s: GameState, deck: Deck): number | null {
  if (s.decks[deck].length === 0) {
    s.decks[deck] = s.discards[deck];
    s.discards[deck] = [];
    shuffle(s, s.decks[deck]);
  }
  return s.decks[deck].pop() ?? null;
}

function discard(s: GameState, uid: number): void {
  if (uid === s.bossUid) return; // boss is set aside, never discarded
  s.discards[def(s, uid).deck].push(uid);
}

function removeFrom(arr: number[], uid: number): boolean {
  const i = arr.indexOf(uid);
  if (i < 0) return false;
  arr.splice(i, 1);
  return true;
}

function nm(s: GameState, uid: number): string {
  return def(s, uid).name;
}

/** Rough worth of a card, used for auto-choices (charity, looting, losses) and bots. */
export function cardValue(s: GameState, uid: number): number {
  const d = def(s, uid);
  switch (d.kind) {
    case 'item':
      return (d.bonus ?? 0) * 2 + (d.gold ?? 0) / 200;
    case 'oneshot':
      return d.autoEscape ? 4 : (d.bonus ?? 0) * 1.5;
    case 'ally':
      return (d.bonus ?? 0) * 2 + 2;
    case 'levelup':
      return 6;
    case 'power':
      return (d.bonus ?? 0) * 2;
    case 'unit':
      return 2;
    case 'teamup':
      return 3;
    case 'enhancer':
    case 'wandering':
    case 'trap':
      return 2.5;
    case 'villain':
      return 1;
  }
}

// ---------------------------------------------------------------- setup

export interface NewGameOptions {
  seed: number;
  players: { name: string; isBot: boolean; origin?: Origin | null }[];
  config?: Partial<RulesConfig>;
}

export function createGame(opts: NewGameOptions): GameState {
  if (opts.players.length < 3 || opts.players.length > 4) {
    throw new Error('Legacy Break is played by 3-4 players.');
  }
  const s: GameState = {
    config: { ...DEFAULT_CONFIG, ...opts.config },
    rng: opts.seed >>> 0,
    nextUid: 1,
    cards: {},
    decks: { alarm: [], arsenal: [] },
    discards: { alarm: [], arsenal: [] },
    bossUid: 0,
    players: [],
    active: 0,
    turn: 0,
    phase: 'main',
    flippedThisTurn: false,
    districts: DISTRICT_IDS.map((id) => ({ id, chaos: 0 })),
    district: null,
    combat: null,
    help: null,
    trade: null,
    tradesOffered: 0,
    loot: null,
    charity: null,
    peek: null,
    spotlightPass: null,
    usedThisTurn: [],
    winner: null,
    log: [],
  };
  for (const d of CARD_DEFS) {
    for (let i = 0; i < d.copies; i++) {
      const uid = s.nextUid++;
      s.cards[uid] = d.id;
      s.decks[d.deck].push(uid);
    }
  }
  s.bossUid = s.nextUid++;
  s.cards[s.bossUid] = 'b_rift';
  shuffle(s, s.decks.alarm);
  shuffle(s, s.decks.arsenal);

  s.players = opts.players.map((p, id) => ({
    id,
    name: p.name,
    isBot: p.isBot,
    rank: 1,
    hand: [],
    items: [],
    unit: null,
    unit2: null,
    teamUp: null,
    jinx: [],
    powers: [],
    ally: null,
    side: 'hero',
    ko: false,
    needsRedeal: false,
    finalist: false,
    origin: p.origin ?? null,
  }));
  for (const p of s.players) dealStart(s, p);
  const first = randInt(s, s.players.length);
  startTurn(s, first, []);
  return s;
}

function dealStart(s: GameState, p: PlayerState): void {
  for (let i = 0; i < 4; i++) {
    const a = draw(s, 'alarm');
    if (a !== null) p.hand.push(a);
    const b = draw(s, 'arsenal');
    if (b !== null) p.hand.push(b);
  }
  if (p.origin === 'legacy' && s.turn === 0) {
    const b = draw(s, 'arsenal'); // Inherited Arsenal (match start only)
    if (b !== null) p.hand.push(b);
  }
}

// ---------------------------------------------------------------- derived values

export function slotUsage(s: GameState, p: PlayerState): Record<'head' | 'body' | 'feet' | 'hands' | 'ride', number> {
  const u = { head: 0, body: 0, feet: 0, hands: 0, ride: 0 };
  for (const it of p.items) {
    if (!it.equipped) continue;
    const slot = def(s, it.uid).slot;
    if (slot === 'head' || slot === 'body' || slot === 'feet' || slot === 'ride') u[slot]++;
    else if (slot === 'hand1') u.hands += 1;
    else if (slot === 'hand2') u.hands += 2;
  }
  return u;
}

/** Hand gadget capacity: 2, or 3 with Rivet. */
/** Cards a player may keep at the end of the turn (Supply Line raises it). */
export function handLimitFor(s: GameState, p: PlayerState): number {
  return s.config.handLimit + (hasUnit(s, p, 'support') ? 2 : 0);
}

/** The player's unit cards: one, or two with a Team-Up. */
export function unitCards(p: PlayerState): number[] {
  return [p.unit, p.unit2].filter((u): u is number => u !== null);
}

/** The card of this unit type on the player's table, if any. */
export function unitCard(s: GameState, p: PlayerState, unit: UnitId): number | undefined {
  return unitCards(p).find((u) => def(s, u).unit === unit);
}

function hasUnit(s: GameState, p: PlayerState, unit: UnitId): boolean {
  return unitCard(s, p, unit) !== undefined;
}

/** A Team-Up with a single unit cancels that unit's drawbacks. */
function noDrawbacks(p: PlayerState): boolean {
  return p.teamUp !== null && p.unit2 === null;
}

/** A unit leaves the table; the other one moves up, and a Team-Up with no unit left is discarded. */
function leaveUnit(s: GameState, ev: GameEvent[], p: PlayerState, uid: number): void {
  if (p.unit === uid) p.unit = p.unit2;
  p.unit2 = null;
  discard(s, uid);
  if (p.unit === null && p.teamUp !== null) {
    log(s, ev, `${p.name} has no unit left for the ${nm(s, p.teamUp)}.`);
    discard(s, p.teamUp);
    p.teamUp = null;
  }
}

/** Bonus of the strongest power on a rival's table. */
export function strongestRivalPower(s: GameState, pid: number): number {
  return Math.max(0, ...s.players.filter((o) => o.id !== pid).flatMap((o) => o.powers.map((u) => def(s, u).bonus ?? 0)));
}

export function handCapacity(s: GameState, p: PlayerState): number {
  return p.ally !== null && def(s, p.ally).extraHandSlot ? 3 : 2;
}

function itemFits(s: GameState, p: PlayerState, uid: number): boolean {
  const slot = def(s, uid).slot ?? 'none';
  const u = slotUsage(s, p);
  if (slot === 'none') return true;
  if (slot === 'hand1') return u.hands + 1 <= handCapacity(s, p);
  if (slot === 'hand2') return u.hands + 2 <= handCapacity(s, p);
  return u[slot] === 0;
}

/** After losing Rivet, extra hand gadgets go back to being carried (weakest first). */
function enforceSlots(s: GameState, ev: GameEvent[]): void {
  for (const p of s.players) {
    while (slotUsage(s, p).hands > handCapacity(s, p)) {
      const hands = p.items
        .filter((i) => i.equipped && ['hand1', 'hand2'].includes(def(s, i.uid).slot ?? 'none'))
        .sort((a, b) => (def(s, a.uid).bonus ?? 0) - (def(s, b.uid).bonus ?? 0));
      hands[0].equipped = false;
      log(s, ev, `${p.name} can only carry ${nm(s, hands[0].uid)} now.`);
    }
  }
}

export function powerRankTotal(s: GameState, p: PlayerState): number {
  return p.powers.reduce((t, uid) => t + (def(s, uid).rank ?? 0), 0);
}

/** Unique highest-rank player at or above spotlightMinRank, else null. */
/** Secret Identity: nobody knows whom to set the trap for. Traps drawn from the Alarm deck still hit. */
export function hiddenFromTraps(s: GameState, pid: number): boolean {
  return s.config.hiddenFromTraps && s.players[pid].side === 'civilian';
}

export function spotlightHolder(s: GameState): number | null {
  const max = Math.max(...s.players.map((p) => p.rank));
  if (max < s.config.spotlightMinRank) return null;
  const top = s.players.filter((p) => p.rank === max);
  const natural = top.length === 1 ? top[0].id : null;
  if (natural !== null && s.spotlightPass?.from === natural) return s.spotlightPass.to;
  return natural;
}

function allyDef(s: GameState, pid: number): CardDef | null {
  const a = s.players[pid].ally;
  return a === null ? null : def(s, a);
}

/** The ally or first power with this ability, if any. */
function teamWith(s: GameState, pid: number, key: keyof CardDef): number | undefined {
  const p = s.players[pid];
  return [...(p.ally !== null ? [p.ally] : []), ...p.powers].find((u) => def(s, u)[key]);
}
function allyHas(s: GameState, pid: number, key: keyof CardDef): boolean {
  return !!allyDef(s, pid)?.[key];
}

/** The ally's power synergy, if its owner has one of the listed powers. */
function synergy(s: GameState, pid: number): NonNullable<CardDef['powerSynergy']> | null {
  const syn = allyDef(s, pid)?.powerSynergy;
  if (!syn) return null;
  return s.players[pid].powers.some((u) => syn.powers.includes(s.cards[u])) ? syn : null;
}

function ignoreEnhancerUpTo(s: GameState, pid: number): number {
  return synergy(s, pid)?.ignoreEnhancerUpTo ?? allyDef(s, pid)?.ignoreEnhancerUpTo ?? 0;
}

/** Action Die roll recorded as a dice event so the table animates it. */
function rollDie(s: GameState, ev: GameEvent[], pid: number, success: (v: number) => boolean): boolean {
  const value = randInt(s, 6) + 1;
  const ok = success(value);
  ev.push({ type: 'dice', player: pid, value, success: ok });
  return ok;
}

function combatHasTag(s: GameState, c: CombatState, tag: string): boolean {
  return c.villains.some((v) => def(s, v.uid).tags?.includes(tag));
}

/** Lab-Hardened: what this player's Hero ID adds to the current fight (0 when it does not apply). */
export function labHardened(s: GameState, pid: number): number {
  const c = s.combat;
  return c && s.players[pid].origin === 'kph' && combatHasTag(s, c, 'tech') ? s.config.labHardenedBonus : 0;
}

/** Strength of one hero fighter in the current combat (excludes one-shots). */
/** What the lingering traps in front of this player do to them in the current combat. */
export function jinxMod(s: GameState, pid: number): number {
  const c = s.combat;
  const p = s.players[pid];
  if (!c || (pid !== s.active && pid !== c.helper)) return 0;
  const at = activeDistrict(s);
  const l = p.jinx.map((u) => def(s, u).linger!);
  const mods = l.reduce((t, x) => t + (x.mod ?? 0) + (at && districtChaos(s, at) >= 1 ? x.chaosMod ?? 0 : 0), 0);
  return mods - (l.some((x) => x.noRank) ? p.rank : 0);
}

export function fighterStrength(s: GameState, pid: number): number {
  const p = s.players[pid];
  const c = s.combat;
  let t = p.rank;
  for (const it of p.items) {
    if (!it.equipped) continue;
    const d = def(s, it.uid);
    t += d.bonus ?? 0;
    if (c && d.vsTagBonus && combatHasTag(s, c, d.vsTagBonus.tag)) t += d.vsTagBonus.bonus;
    if (c && d.districtBonus && activeDistrict(s) === d.districtBonus.district) t += d.districtBonus.bonus;
  }
  for (const uid of p.powers) {
    const d = def(s, uid);
    t += d.bonus ?? 0;
    if (c && d.vsTagBonus && combatHasTag(s, c, d.vsTagBonus.tag)) t += d.vsTagBonus.bonus;
    if (c && d.vsLevelBonus && c.villains.some((v) => (def(s, v.uid).level ?? 0) >= d.vsLevelBonus!.level)) t += d.vsLevelBonus.bonus;
    const at = activeDistrict(s);
    if (c && at && d.chaosBonus && districtChaos(s, at) >= 1) t += d.chaosBonus;
    if (d.absorbPower) t += strongestRivalPower(s, pid);
  }
  if (p.ally !== null) {
    const a = def(s, p.ally);
    t += a.bonus ?? 0;
    if (c && a.vsTagBonus && combatHasTag(s, c, a.vsTagBonus.tag)) t += a.vsTagBonus.bonus;
    if (a.withTagBonus && p.items.some((i) => i.equipped && def(s, i.uid).tags?.includes(a.withTagBonus!.tag))) t += a.withTagBonus.bonus;
    if (c && a.districtBonus && activeDistrict(s) === a.districtBonus.district) t += a.districtBonus.bonus;
    t += synergy(s, pid)?.bonus ?? 0;
    if (c && c.helper !== null && (pid === s.active || pid === c.helper)) t += a.teamBonus ?? 0;
    if (c && a.bond && c.helper !== null) {
      const partner = pid === s.active ? c.helper : pid === c.helper ? s.active : null;
      const pAlly = partner !== null ? s.players[partner].ally : null;
      if (pAlly !== null && s.cards[pAlly] === a.bond.ally) t += a.bond.bonus;
    }
    if (a.perHandItemBonus) {
      const hands = p.items.filter((i) => i.equipped && ['hand1', 'hand2'].includes(def(s, i.uid).slot ?? 'none')).length;
      t += Math.min(a.perHandItemBonus.max, hands * a.perHandItemBonus.each);
    }
  }
  for (const uid of c ? unitCards(p) : []) {
    const unit = def(s, uid).unit;
    if (unit === 'strike' && c!.helper === null && pid === s.active) t += 1;
    if (unit === 'support' && c!.helper !== null) t += 2;
    const ad = activeDistrict(s);
    if (unit === 'rescue') t += ad && districtChaos(s, ad) >= 1 ? 3 : 1;
    if (unit === 'recon' && !noDrawbacks(p)) t -= 1; // light gear
  }
  t += labHardened(s, pid) + jinxMod(s, pid);
  t += p.side === 'hero' ? 1 : -1;
  return t;
}

export function heroTotal(s: GameState): number {
  const c = s.combat;
  if (!c) return 0;
  let t = fighterStrength(s, s.active);
  if (c.helper !== null) t += fighterStrength(s, c.helper);
  for (const o of c.oneshots) if (o.side === 'heroes') t += def(s, o.uid).bonus ?? 0;
  return t;
}

/** Chaos that strengthens the villains in this fight: none while Permafrost is in it. */
function combatChaos(s: GameState): number {
  const d = activeDistrict(s);
  const helper = s.combat?.helper ?? null;
  const calm = allyHas(s, s.active, 'calmsChaos') || (helper !== null && allyHas(s, helper, 'calmsChaos'));
  return d && !calm ? districtChaos(s, d) : 0;
}

/** How many times a villain's conditional bonus applies right now. */
function edgeCount(s: GameState, v: CombatVillain, edge: VillainEdge): number {
  const c = s.combat!;
  const p = s.players[s.active];
  switch (edge.when) {
    case 'wandered':
      return v.wandered ? 1 : 0;
    case 'alone':
      return c.helper === null ? 1 : 0;
    case 'spotlight':
      return spotlightHolder(s) === p.id ? 1 : 0;
    case 'bare':
      return slotUsage(s, p)[edge.slot] === 0 ? 1 : 0;
    case 'perPower':
      return p.powers.length;
    case 'perHandGadget':
      return p.items.filter((i) => i.equipped && ['hand1', 'hand2'].includes(def(s, i.uid).slot ?? 'none')).length;
    case 'perChaos':
      return combatChaos(s);
    case 'perGangMate':
      return c.villains.filter((o) => o !== v && def(s, o.uid).tags?.includes(edge.tag)).length;
  }
}

/** Strength the villains in this fight gain from their own abilities. */
export function villainAbility(s: GameState): number {
  const c = s.combat;
  if (!c) return 0;
  const fighters = [s.active, ...(c.helper !== null ? [c.helper] : [])];
  let t = 0;
  for (const v of c.villains) {
    const d = def(s, v.uid);
    if (d.districtMod && activeDistrict(s) === d.districtMod.district) t += d.districtMod.mod;
    if (d.vsUnit && fighters.some((f) => hasUnit(s, s.players[f], d.vsUnit!.unit) && !noDrawbacks(s.players[f]))) t += d.vsUnit.mod;
    if (d.edge) t += d.edge.mod * edgeCount(s, v, d.edge);
  }
  return t;
}

export function villainTotal(s: GameState): number {
  const c = s.combat;
  if (!c) return 0;
  const fighters = [s.active, ...(c.helper !== null ? [c.helper] : [])];
  const spotlight = spotlightHolder(s) === s.active && !allyHas(s, s.active, 'spotlightShield');
  const ignoreUpTo = Math.max(0, ...fighters.map((f) => ignoreEnhancerUpTo(s, f)));
  let t = 0;
  for (const v of c.villains) {
    const d = def(s, v.uid);
    t += v.uid === s.bossUid ? s.config.bossLevel : d.level ?? 0;
    for (const e of v.enhancers) {
      t += def(s, e).enhance ?? 0;
      if (spotlight) t += s.config.spotlightEnhancerBonus;
    }
  }
  t += villainAbility(s);
  if (ignoreUpTo > 0) {
    const ignorable = c.villains.flatMap((v) => v.enhancers.map((e) => def(s, e).enhance ?? 0)).filter((e) => e > 0 && e <= ignoreUpTo);
    if (ignorable.length) t -= Math.max(...ignorable) + (spotlight ? s.config.spotlightEnhancerBonus : 0);
  }
  for (const o of c.oneshots) if (o.side === 'villains') t += def(s, o.uid).bonus ?? 0;
  const d = activeDistrict(s);
  if (d) t += combatChaos(s) + (d === 'ruins' ? 2 : 0);
  return t + notorietyBonus(s);
}

/** Notoriety: the bigger the hero's name, the harder the villains hit back. Not in the Final Showdown. */
/** Unstable Surge can still save the active fighter in this combat. */
export function surgeReady(s: GameState): boolean {
  const c = s.combat;
  return !!c && !c.isShowdown && s.players[s.active].origin === 'awakened' && !c.surged.includes(s.active);
}

export function notorietyBonus(s: GameState): number {
  const c = s.combat;
  if (!c || c.isShowdown) return 0;
  return Math.min(s.config.notorietyCap, Math.floor(s.config.notoriety * (s.players[s.active].rank - 1)));
}

export function combatTreasures(s: GameState): number {
  const c = s.combat;
  if (!c) return 0;
  let t = 0;
  for (const v of c.villains) {
    const vd = def(s, v.uid);
    let n = vd.treasures ?? 0;
    if (vd.districtLoot && activeDistrict(s) === vd.districtLoot.district) n += vd.districtLoot.n;
    for (const e of v.enhancers) n += def(s, e).treasureMod ?? 0;
    t += Math.max(0, n);
  }
  const d = activeDistrict(s);
  if (d === 'downtown') t += 1;
  if (d === 'ruins') t += 2;
  t += allyDef(s, s.active)?.extraLoot ?? 0;
  if (c.helper === null && hasUnit(s, s.players[s.active], 'strike')) t += 1; // Clean Sweep
  return t;
}

function combatRanks(s: GameState): number {
  const c = s.combat;
  if (!c) return 0;
  return c.villains.reduce((t, v) => t + (def(s, v.uid).ranksGranted ?? 1), 0);
}

function fleeBonus(s: GameState, p: PlayerState): number {
  let b = 0;
  for (const it of p.items) if (it.equipped) b += def(s, it.uid).fleeBonus ?? 0;
  for (const uid of p.powers) b += def(s, uid).fleeBonus ?? 0;
  if (p.ally !== null) b += (def(s, p.ally).fleeBonus ?? 0) + (synergy(s, p.id)?.fleeBonus ?? 0);
  for (const uid of unitCards(p)) b += def(s, uid).fleeBonus ?? 0;
  if (p.side === 'civilian') b += 1;
  if (activeDistrict(s) === 'harbor') b += 1;
  return b;
}

/** Which player must act next, or null when the game is over. */
export function whoActs(s: GameState): number | null {
  switch (s.phase) {
    case 'main':
    case 'troubleOrLoot':
    case 'postTurn':
      return s.active;
    case 'helpRequest':
      return s.help!.to;
    case 'tradeRequest':
      return s.trade!.to;
    case 'looting':
      return s.loot!.queue[0];
    case 'peek':
      return s.active;
    case 'charity':
      return s.active;
    case 'combat':
      return s.combat!.stage === 'flee' ? s.combat!.fleeQueue[0].player : s.combat!.priority;
    case 'gameOver':
      return null;
  }
}

// ---------------------------------------------------------------- state changes

function changeRank(s: GameState, ev: GameEvent[], pid: number, delta: number, fromKill: boolean): void {
  const p = s.players[pid];
  const max = s.config.maxRank;
  let to = Math.max(1, p.rank + delta);
  // Only a kill may take a player to the top rank.
  if (!fromKill && to >= max) to = Math.max(p.rank, max - 1);
  to = Math.min(to, max);
  if (to === p.rank) return;
  const from = p.rank;
  p.rank = to;
  ev.push({ type: 'rankChange', player: pid, from, to });
  log(s, ev, `${p.name}: Rank ${from} → ${to}.`);
  if (to < max) p.finalist = false;
  // Powers may not exceed Rank: drop highest-rank powers first.
  while (powerRankTotal(s, p) > p.rank) {
    const sorted = [...p.powers].sort((a, b) => (def(s, b).rank ?? 0) - (def(s, a).rank ?? 0));
    removeFrom(p.powers, sorted[0]);
    discard(s, sorted[0]);
    log(s, ev, `${p.name} loses the power ${nm(s, sorted[0])} (above their Rank).`);
  }
  if (fromKill && to === max) {
    if (s.config.finalShowdown) {
      p.finalist = true;
      log(s, ev, `${p.name} reaches Hero Rank ${max}! Next turn: the Final Showdown against Colonel Rift.`);
    } else {
      declareWinner(s, ev, pid);
    }
  }
}

function declareWinner(s: GameState, ev: GameEvent[], pid: number): void {
  s.winner = pid;
  s.phase = 'gameOver';
  ev.push({ type: 'win', player: pid });
  log(s, ev, `${s.players[pid].name} becomes Team Leader! The game is over.`);
}

function removeItem(s: GameState, p: PlayerState, uid: number): void {
  p.items = p.items.filter((i) => i.uid !== uid);
  discard(s, uid);
}

/** A trap takes hold: at once, or by staying in front of its victim. */
function springTrap(s: GameState, ev: GameEvent[], pid: number, uid: number): void {
  const d = def(s, uid);
  if (d.linger) {
    s.players[pid].jinx.push(uid);
    log(s, ev, `${d.name} hangs over ${s.players[pid].name} until their next combat is over.`);
  } else {
    discard(s, uid);
    applyPenalty(s, ev, pid, d.trap!);
  }
}

function applyPenalty(s: GameState, ev: GameEvent[], pid: number, pen: Penalty): void {
  const p = s.players[pid];
  switch (pen.kind) {
    case 'loseRank': {
      const heal = p.rank > 1 ? p.powers.find((u) => def(s, u).healRank && !s.usedThisTurn.includes(s.cards[u])) : undefined;
      if (heal !== undefined) {
        s.usedThisTurn.push(s.cards[heal]);
        log(s, ev, `${nm(s, heal)}: ${p.name} loses 1 Rank fewer.`);
      }
      changeRank(s, ev, pid, -(pen.n - (heal !== undefined ? 1 : 0)), false);
      break;
    }
    case 'loseSlot': {
      const lost = p.items.filter((it) => {
        if (!it.equipped) return false;
        const slot = def(s, it.uid).slot;
        return pen.slot === 'hands' ? slot === 'hand1' || slot === 'hand2' : slot === pen.slot;
      });
      for (const it of lost) {
        removeItem(s, p, it.uid);
        log(s, ev, `${p.name} loses ${nm(s, it.uid)}.`);
      }
      if (lost.length === 0) log(s, ev, `${p.name} has nothing in that slot.`);
      break;
    }
    case 'loseItems': {
      const sorted = [...p.items].sort((a, b) => cardValue(s, a.uid) - cardValue(s, b.uid));
      for (const it of sorted.slice(0, pen.n)) {
        removeItem(s, p, it.uid);
        log(s, ev, `${p.name} loses ${nm(s, it.uid)}.`);
      }
      break;
    }
    case 'discardHand':
      for (const uid of p.hand) discard(s, uid);
      p.hand = [];
      log(s, ev, `${p.name} discards their whole hand.`);
      break;
    case 'loseUnit':
      if (p.unit === null) log(s, ev, `${p.name} has no unit to lose.`);
      else {
        const lost = p.unit2 ?? p.unit; // with two, the latest to join
        log(s, ev, `${p.name} loses the unit ${nm(s, lost)}.`);
        leaveUnit(s, ev, p, lost);
      }
      break;
    case 'collapse': {
      applyPenalty(s, ev, pid, { kind: 'loseUnit' });
      applyPenalty(s, ev, pid, { kind: 'loseAlly' });
      applyPenalty(s, ev, pid, { kind: 'loseItems', n: 1 });
      const weakest = [...p.powers].sort((a, b) => (def(s, a).rank ?? 0) - (def(s, b).rank ?? 0))[0];
      if (weakest !== undefined) {
        removeFrom(p.powers, weakest);
        discard(s, weakest);
        log(s, ev, `${p.name} loses the power ${nm(s, weakest)}.`);
      }
      break;
    }
    case 'loseAlly':
      if (p.ally === null) log(s, ev, `${p.name} has no ally to lose.`);
      else if (def(s, p.ally).immuneLoss) log(s, ev, `${nm(s, p.ally)} stands firm.`);
      else {
        log(s, ev, `${p.name} loses the ally ${nm(s, p.ally)}.`);
        discard(s, p.ally);
        p.ally = null;
      }
      break;
    case 'forceCivilian':
      if (p.side === 'civilian') log(s, ev, `${p.name} is already out of costume.`);
      else {
        p.side = 'civilian';
        log(s, ev, `${p.name} is forced into their Secret Identity.`);
      }
      break;
    case 'ko':
      knockOut(s, ev, pid);
      break;
  }
}

function knockOut(s: GameState, ev: GameEvent[], pid: number): void {
  const p = s.players[pid];
  p.ko = true;
  p.needsRedeal = true;
  const pile = [...p.hand, ...p.items.map((i) => i.uid)];
  p.hand = [];
  p.items = [];
  if (p.ally !== null && !def(s, p.ally).immuneLoss) {
    pile.push(p.ally);
    p.ally = null;
  }
  ev.push({ type: 'ko', player: pid });
  log(s, ev, `${p.name} is KO! Rank, unit and powers stay; the rest is looted.`);
  const looters = s.players
    .filter((o) => o.id !== pid && !o.ko)
    .sort((a, b) => b.rank - a.rank || a.id - b.id)
    .map((o) => o.id);
  if (pile.length === 0 || looters.length === 0) {
    for (const uid of pile) discard(s, uid);
    return;
  }
  s.loot = { from: pid, pile, queue: looters.slice(0, pile.length), resume: s.phase };
  s.phase = 'looting';
}

/** After a pick: next looter, or close the pile and go back to where the KO happened. */
function advanceLoot(s: GameState, ev: GameEvent[]): void {
  const l = s.loot!;
  if (l.queue.length > 0 && l.pile.length > 0) return;
  for (const uid of l.pile) discard(s, uid);
  if (l.pile.length) log(s, ev, `${l.pile.length} card${l.pile.length === 1 ? '' : 's'} left in the pile go to the discard.`);
  s.loot = null;
  s.phase = l.resume;
  if (s.phase === 'combat' && s.combat?.stage === 'flee') advanceFlee(s, ev);
  else if (s.phase === 'postTurn' && s.players[s.active].ko) endTurn(s, ev);
}

function startTurn(s: GameState, pid: number, ev: GameEvent[]): void {
  s.active = pid;
  s.turn++;
  for (const p of s.players) p.ko = false;
  s.flippedThisTurn = false;
  s.usedThisTurn = [];
  s.district = null;
  s.combat = null;
  s.help = null;
  s.trade = null;
  s.tradesOffered = 0;
  const p = s.players[pid];
  if (p.needsRedeal) {
    p.needsRedeal = false;
    dealStart(s, p);
    log(s, ev, `${p.name} is back in action with fresh cards.`);
  }
  s.phase = 'main';
  log(s, ev, `— Turn ${s.turn}: ${p.name} —`);
}

/** Resolve the Alarm card drawn for an emergency call. */
function answerCall(s: GameState, ev: GameEvent[], pid: number, uid: number): void {
  const p = s.players[pid];
  const d = def(s, uid);
  log(s, ev, `${p.name} answers an emergency call${s.district ? ` in ${DISTRICT_INFO[s.district].name}` : ''}: ${d.name}.`);
  if (d.kind === 'villain') {
    startCombat(s, ev, [uid], false);
  } else if (d.kind === 'trap') {
    springTrap(s, ev, pid, uid);
    s.phase = 'troubleOrLoot';
  } else {
    p.hand.push(uid);
    s.phase = 'troubleOrLoot';
  }
}

function startCombat(s: GameState, ev: GameEvent[], uids: number[], showdown: boolean): void {
  s.combat = {
    villains: uids.map((uid) => ({ uid, enhancers: [] })),
    helper: null,
    helperShare: 0,
    helperItems: [],
    surged: [],
    asked: [],
    oneshots: [],
    priority: s.active,
    passes: 0,
    isShowdown: showdown,
    stage: 'fight',
    fleeQueue: [],
    escaped: [],
  };
  s.phase = 'combat';
  ev.push({ type: 'combatStart', villains: uids });
  log(s, ev, `${s.players[s.active].name} fights ${uids.map((u) => nm(s, u)).join(' + ')}.`);
  const p = s.players[s.active];
  const kade = allyDef(s, s.active)?.defectUnderSpotlightOn;
  if (kade && spotlightHolder(s) === s.active) {
    const stays = rollDie(s, ev, s.active, (v) => v > kade);
    if (!stays) {
      log(s, ev, `${nm(s, p.ally!)} can't take the media spotlight and walks out.`);
      discard(s, p.ally!);
      p.ally = null;
    } else {
      log(s, ev, `${nm(s, p.ally!)} stays, even under the spotlight.`);
    }
  }
}

/** Move a table item to another player's table. It is equipped there if a slot is free. */
function handOver(s: GameState, ev: GameEvent[], uid: number, from: number, to: number): void {
  const a = s.players[from];
  const b = s.players[to];
  if (!a.items.some((i) => i.uid === uid)) return; // lost since it was promised
  a.items = a.items.filter((i) => i.uid !== uid);
  b.items.push({ uid, equipped: itemFits(s, b, uid) });
  log(s, ev, `${a.name} gives ${nm(s, uid)} to ${b.name}.`);
}

function nextLiving(s: GameState, from: number): number {
  const n = s.players.length;
  for (let k = 1; k <= n; k++) {
    const id = (from + k) % n;
    if (!s.players[id].ko) return id;
  }
  return from;
}

function livingCount(s: GameState): number {
  return s.players.filter((p) => !p.ko).length;
}

/** A card was played in the response window: everyone gets another chance. */
function reopenWindow(s: GameState, actor: number): void {
  const c = s.combat!;
  c.passes = 0;
  c.priority = nextLiving(s, actor);
}

function resolveCombat(s: GameState, ev: GameEvent[]): void {
  const c = s.combat!;
  const h = heroTotal(s);
  const v = villainTotal(s);
  const surge = h <= v && surgeReady(s) && v - h <= s.config.surgeMargin;
  const won = h > v || surge;
  ev.push({ type: 'combatResult', won, heroes: h, villains: v });
  log(s, ev, `Combat result: heroes ${h} vs villains ${v} — ${won ? 'WIN' : 'LOSS'}.`);
  if (surge) {
    c.surged.push(s.active);
    log(s, ev, `${s.players[s.active].name}'s powers flare out of control: Unstable Surge turns it into a WIN!`);
  }
  const d = activeDistrict(s);
  if (d) {
    const ds = s.districts.find((x) => x.id === d)!;
    const from = ds.chaos;
    const calm = won && [s.active, c.helper].some((f) => f !== null && hasUnit(s, s.players[f], 'rescue')); // Calm the Streets
    ds.chaos = Math.max(0, Math.min(s.config.maxChaos, ds.chaos + (won ? (calm ? -2 : -1) : 1)));
    if (ds.chaos !== from) {
      ev.push({ type: 'chaos', district: d, from, to: ds.chaos });
      log(s, ev, `${DISTRICT_INFO[d].name} chaos: ${from} → ${ds.chaos}.`);
    }
  }
  if (won) {
    if (c.isShowdown) {
      endCombat(s, ev);
      declareWinner(s, ev, s.active);
      return;
    }
    const treasures = combatTreasures(s);
    const ranks = combatRanks(s);
    const helper = c.helper;
    const share = helper !== null ? Math.min(c.helperShare, treasures) : 0;
    for (let i = 0; i < treasures; i++) {
      const uid = draw(s, 'arsenal');
      if (uid === null) break;
      const to = helper !== null && i < share ? helper : s.active;
      s.players[to].hand.push(uid);
    }
    log(s, ev, `Loot: ${treasures} Arsenal card${treasures === 1 ? '' : 's'}${share ? ` (${share} for the helper)` : ''}.`);
    if (helper !== null) for (const uid of c.helperItems) handOver(s, ev, uid, s.active, helper);
    if (helper !== null && s.players[helper].origin === 'sidekick') {
      const uid = draw(s, 'arsenal');
      if (uid !== null) {
        s.players[helper].hand.push(uid);
        log(s, ev, `${s.players[helper].name} is a born Team Player: 1 extra Arsenal card.`);
      }
    }
    endCombat(s, ev);
    changeRank(s, ev, s.active, ranks, true);
    return;
  }
  c.stage = 'flee';
  const fighters = [s.active, ...(c.helper !== null ? [c.helper] : [])];
  for (const f of fighters) for (let i = 0; i < c.villains.length; i++) c.fleeQueue.push({ player: f, villainIdx: i });
  advanceFlee(s, ev);
}

/** Drop flee steps that resolve automatically; end combat when none remain. */
function advanceFlee(s: GameState, ev: GameEvent[]): void {
  const c = s.combat!;
  while (c.fleeQueue.length > 0) {
    const step = c.fleeQueue[0];
    const p = s.players[step.player];
    if (p.ko || c.escaped.includes(step.player)) {
      c.fleeQueue.shift();
      continue;
    }
    const ally = p.ally !== null ? def(s, p.ally) : null;
    c.fleeQueue = c.fleeQueue.filter((f) => {
      const vdef = def(s, c.villains[f.villainIdx].uid);
      const auto = f.player === step.player && !!ally?.autoEscapeTag && !!vdef.tags?.includes(ally.autoEscapeTag);
      if (auto) log(s, ev, `${p.name} escapes ${vdef.name} automatically thanks to ${ally!.name}.`);
      return !auto;
    });
    if (c.fleeQueue[0]?.player === step.player) return; // needs a decision
  }
  endCombat(s, ev);
}

function endCombat(s: GameState, ev: GameEvent[]): void {
  const c = s.combat!;
  for (const v of c.villains) {
    discard(s, v.uid);
    for (const e of v.enhancers) discard(s, e);
  }
  for (const o of c.oneshots) discard(s, o.uid);
  for (const f of [s.active, c.helper]) {
    if (f === null) continue;
    for (const uid of s.players[f].jinx) {
      discard(s, uid);
      log(s, ev, `${nm(s, uid)} no longer hangs over ${s.players[f].name}.`);
    }
    s.players[f].jinx = [];
  }
  s.combat = null;
  s.phase = 'postTurn';
  if (s.players[s.active].ko) endTurn(s, ev);
}

function endTurn(s: GameState, ev: GameEvent[]): void {
  const p = s.players[s.active];
  const limit = handLimitFor(s, p);
  if (!p.ko && p.hand.length > limit) {
    const living = s.players.filter((o) => !o.ko);
    const minRank = Math.min(...living.map((o) => o.rank));
    const recipients = p.rank === minRank ? [] : living.filter((o) => o.rank === minRank && o.id !== p.id).map((o) => o.id);
    s.charity = { recipients, given: 0 };
    s.phase = 'charity';
    return;
  }
  startTurn(s, (s.active + 1) % s.players.length, ev);
}

// ---------------------------------------------------------------- legal actions

/** Phases of a turn in which nobody is fighting or deciding: cards may be arranged and played. */
function betweenFights(s: GameState): boolean {
  return s.phase === 'main' || s.phase === 'troubleOrLoot' || s.phase === 'postTurn';
}

/** Times one player may be asked for help in a fight, and trades one player may offer in a turn. */
export const MAX_ASKS = 3;
export const MAX_TRADES = 3;

/** Cards a player may sell: anything with a price, in hand or on the table. */
export function sellable(s: GameState, p: PlayerState): number[] {
  if (p.rank + 1 >= s.config.maxRank) return [];
  return [...p.items.map((i) => i.uid), ...p.hand].filter((u) => (def(s, u).gold ?? 0) > 0);
}

/** Ranks a sale would buy (0 = not enough gold). Never the top Rank. */
export function saleRanks(s: GameState, p: PlayerState, uids: number[]): number {
  const gold = uids.reduce((t, u) => t + (def(s, u).gold ?? 0), 0);
  return Math.max(0, Math.min(Math.floor(gold / 1000), s.config.maxRank - 1 - p.rank));
}

/** Every uid once, and all of them in the pool. */
function picksFrom(uids: number[], pool: number[]): boolean {
  return new Set(uids).size === uids.length && uids.every((u) => pool.includes(u));
}

/** Cards this level-up may take from the discards: one of each, and only with the right unit. */
export function fetchable(s: GameState, pid: number, uid: number): number[] {
  const f = def(s, uid).fetchWith;
  if (!f || !f.units.some((u) => hasUnit(s, s.players[pid], u))) return [];
  const seen = new Set<string>();
  return [...s.discards.alarm, ...s.discards.arsenal].filter((u) => def(s, u).kind === f.kind && !seen.has(s.cards[u]) && !!seen.add(s.cards[u]));
}

/** Cards that may be played at any moment, also in a rival's turn outside a fight. */
function anytimePlays(s: GameState, pid: number, ally: boolean): Action[] {
  const out: Action[] = [];
  for (const uid of s.players[pid].hand) {
    const d = def(s, uid);
    if (d.kind === 'levelup') {
      const full = (p: PlayerState) => p.rank + 1 >= s.config.maxRank;
      if (d.stealRank) {
        if (!full(s.players[pid])) for (const tgt of s.players) if (tgt.id !== pid && !tgt.ko && tgt.rank > 1) out.push({ t: 'levelUp', p: pid, uid, target: tgt.id });
        continue;
      }
      const picks = fetchable(s, pid, uid);
      for (const tgt of s.players) {
        if (tgt.ko || full(tgt)) continue;
        if (tgt.id === pid && picks.length) for (const fetch of picks) out.push({ t: 'levelUp', p: pid, uid, target: pid, fetch });
        else out.push({ t: 'levelUp', p: pid, uid, target: tgt.id });
      }
    } else if (d.kind === 'trap') {
      for (const tgt of s.players) if (!tgt.ko && (tgt.id === pid || !hiddenFromTraps(s, tgt.id))) out.push({ t: 'trap', p: pid, uid, target: tgt.id });
    } else if (d.kind === 'ally' && ally) out.push({ t: 'playAlly', p: pid, uid });
  }
  return out;
}

function inWindow(s: GameState, pid: number): boolean {
  return s.phase === 'combat' && s.combat!.stage === 'fight' && s.combat!.priority === pid;
}

function ownTurnFree(s: GameState, pid: number): boolean {
  return s.active === pid && betweenFights(s);
}

function sellCandidate(s: GameState, p: PlayerState): number[] | null {
  if (p.rank + 1 >= s.config.maxRank) return null;
  const pool = [
    ...p.hand.filter((u) => (def(s, u).gold ?? 0) > 0),
    ...p.items.filter((i) => !i.equipped).map((i) => i.uid),
  ].sort((a, b) => (def(s, a).gold ?? 0) - (def(s, b).gold ?? 0));
  const picked: number[] = [];
  let gold = 0;
  for (const uid of pool) {
    picked.push(uid);
    gold += def(s, uid).gold ?? 0;
    if (gold >= 1000) return picked;
  }
  return null;
}

export function legalActions(s: GameState, pid: number): Action[] {
  const out: Action[] = [];
  if (s.phase === 'gameOver') return out;
  const p = s.players[pid];
  if (whoActs(s) !== pid) return betweenFights(s) && !p.ko ? anytimePlays(s, pid, true) : out;
  const others = s.players.filter((o) => o.id !== pid && !o.ko);

  if (s.phase === 'helpRequest') {
    out.push({ t: 'answerHelp', p: pid, accept: true }, { t: 'answerHelp', p: pid, accept: false });
    return out;
  }
  if (s.phase === 'tradeRequest') {
    out.push({ t: 'answerTrade', p: pid, accept: true }, { t: 'answerTrade', p: pid, accept: false });
    return out;
  }
  if (s.phase === 'looting') {
    for (const uid of s.loot!.pile) out.push({ t: 'lootPick', p: pid, uid });
    return out;
  }
  if (s.phase === 'peek') {
    for (const uid of s.peek!) out.push({ t: 'peekPick', p: pid, uid });
    return out;
  }
  if (s.phase === 'charity') {
    for (const uid of p.hand) out.push({ t: 'giveAway', p: pid, uid });
    return out;
  }

  if (s.phase === 'combat' && s.combat!.stage === 'flee') {
    // against several villains, the victim picks the order
    const steps = s.combat!.fleeQueue.filter((f) => f.player === pid);
    if (steps.length > 1) for (const f of steps) out.push({ t: 'flee', p: pid, method: 'roll', villain: f.villainIdx });
    else out.push({ t: 'flee', p: pid, method: 'roll' });
    if (p.ally !== null && !def(s, p.ally).noSacrifice) {
      const c = s.combat!;
      // the fighter may take the helper along
      if (pid === s.active && c.fleeQueue.some((f) => f.player === c.helper)) out.push({ t: 'flee', p: pid, method: 'sacrifice', saveHelper: true });
      out.push({ t: 'flee', p: pid, method: 'sacrifice' });
    }
    for (const uid of p.hand) if (def(s, uid).autoEscape) out.push({ t: 'flee', p: pid, method: 'bomb', uid });
    return out;
  }

  const free = ownTurnFree(s, pid);
  const window = inWindow(s, pid);

  // Cards playable "any time": level-ups, traps, allies.
  if (free || window) {
    const fighting = !!s.combat && (pid === s.active || pid === s.combat.helper);
    out.push(...anytimePlays(s, pid, free || fighting));
  }

  if (free) {
    for (const uid of p.hand) {
      const d = def(s, uid);
      if (d.kind === 'item') out.push({ t: 'playItem', p: pid, uid });
      if (d.kind === 'unit' && !hasUnit(s, p, d.unit!)) {
        if (p.unit2 === null) out.push({ t: 'playUnit', p: pid, uid });
        else for (const replace of unitCards(p)) out.push({ t: 'playUnit', p: pid, uid, replace });
      }
      if (d.kind === 'teamup' && p.unit !== null && p.teamUp === null) out.push({ t: 'playTeamUp', p: pid, uid });
      if (d.kind === 'power' && powerRankTotal(s, p) + (d.rank ?? 0) <= p.rank) out.push({ t: 'playPower', p: pid, uid });
    }
    for (const uid of p.powers) out.push({ t: 'drop', p: pid, uid });
    for (const uid of unitCards(p)) out.push({ t: 'drop', p: pid, uid });
    for (const it of p.items) out.push({ t: it.equipped ? 'unequip' : 'equip', p: pid, uid: it.uid });
    for (const uid of [...(p.ally !== null ? [p.ally] : []), ...p.powers]) {
      if (!def(s, uid).scanHand || s.usedThisTurn.includes(s.cards[uid])) continue;
      for (const o of s.players) if (o.id !== pid && !o.ko && o.hand.length) out.push({ t: 'scan', p: pid, uid, target: o.id });
    }
    const ally = p.ally !== null ? def(s, p.ally) : null;
    if (ally && !s.usedThisTurn.includes(ally.id)) {
      if (ally.passSpotlight && spotlightHolder(s) === pid) {
        for (const o of others) {
          const blocked = o.ally !== null && def(s, o.ally).blockSpotlightPass;
          if (!blocked && Math.abs(o.rank - p.rank) <= 1) out.push({ t: 'passSpotlight', p: pid, target: o.id });
        }
      }
    }
    const sell = sellCandidate(s, p);
    if (sell) out.push({ t: 'sell', p: pid, uids: sell });
    if (s.phase === 'main') {
      if (!s.flippedThisTurn) out.push({ t: 'flipSide', p: pid });
      if (s.config.districts && !(p.finalist && s.config.finalShowdown)) {
        for (const district of DISTRICT_IDS) out.push({ t: 'kick', p: pid, district });
      } else {
        out.push({ t: 'kick', p: pid });
      }
    } else if (s.phase === 'postTurn') {
      out.push({ t: 'endTurn', p: pid });
    }
  }

  if (s.phase === 'troubleOrLoot' && s.active === pid) {
    for (const uid of p.hand) if (def(s, uid).kind === 'villain') out.push({ t: 'fightFromHand', p: pid, uid });
    out.push({ t: 'loot', p: pid });
  }

  if (window) {
    const c = s.combat!;
    for (const uid of p.hand) {
      const d = def(s, uid);
      if (d.kind === 'oneshot' && !d.autoEscape) {
        out.push({ t: 'oneshot', p: pid, uid, side: 'heroes' });
        if (!d.heroesOnly) out.push({ t: 'oneshot', p: pid, uid, side: 'villains' });
      }
      if (d.kind === 'enhancer') {
        c.villains.forEach((_, i) => out.push({ t: 'enhance', p: pid, uid, villainIdx: i }));
      }
      if (d.kind === 'wandering') {
        for (const vu of p.hand) if (def(s, vu).kind === 'villain') out.push({ t: 'wandering', p: pid, uid, villainUid: vu });
      }
    }
    if (pid === s.active && c.helper === null) {
      const total = combatTreasures(s);
      for (const o of others) {
        if (c.asked.filter((id) => id === o.id).length >= MAX_ASKS) continue;
        for (let share = 0; share <= total; share++) out.push({ t: 'askHelp', p: pid, target: o.id, share });
      }
    }
    out.push({ t: 'pass', p: pid });
  }
  return out;
}

/**
 * Sales, trades and rewards are free combinations, so they are checked here instead of listed:
 * `legalActions` names one sale, every loot share without items, and no trades.
 */
export function isLegal(s: GameState, a: Action): boolean {
  const p = s.players[a.p];
  if (a.t === 'sell') return ownTurnFree(s, a.p) && picksFrom(a.uids, sellable(s, p)) && saleRanks(s, p, a.uids) > 0;
  if (a.t === 'trade') {
    const o = s.players[a.target];
    return (
      ownTurnFree(s, a.p) && s.tradesOffered < MAX_TRADES && !!o && o.id !== a.p && !o.ko && a.give.length + a.get.length > 0 &&
      picksFrom(a.give, p.items.map((i) => i.uid)) && picksFrom(a.get, o.items.map((i) => i.uid))
    );
  }
  if (a.t === 'askHelp' && a.items) {
    const { items, ...plain } = a;
    return picksFrom(items, p.items.map((i) => i.uid)) && isLegal(s, plain);
  }
  if (a.t === 'answerHelp' && a.want !== undefined) return !a.accept && isLegal(s, { t: 'answerHelp', p: a.p, accept: false });
  const key = JSON.stringify(a);
  return legalActions(s, a.p).some((x) => JSON.stringify(x) === key);
}

// ---------------------------------------------------------------- reducer

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
}

export function apply(state: GameState, a: Action): ApplyResult {
  if (!isLegal(state, a)) throw new Error(`Illegal action: ${JSON.stringify(a)} (phase ${state.phase})`);
  const s = structuredClone(state);
  const ev: GameEvent[] = [];
  const p = s.players[a.p];

  switch (a.t) {
    case 'playItem': {
      removeFrom(p.hand, a.uid);
      const equipped = itemFits(s, p, a.uid);
      p.items.push({ uid: a.uid, equipped });
      log(s, ev, `${p.name} puts ${nm(s, a.uid)} on the table${equipped ? '' : ' (carried, not equipped)'}.`);
      break;
    }
    case 'equip': {
      const slot = def(s, a.uid).slot ?? 'none';
      // Unequip whatever blocks the slot, then equip.
      for (const it of p.items) {
        if (!it.equipped || it.uid === a.uid) continue;
        const os = def(s, it.uid).slot ?? 'none';
        const isHand = (x: string) => x === 'hand1' || x === 'hand2';
        if (os === slot && !isHand(slot)) it.equipped = false;
        if (isHand(slot) && isHand(os) && !itemFits(s, p, a.uid)) it.equipped = false;
      }
      p.items.find((i) => i.uid === a.uid)!.equipped = true;
      log(s, ev, `${p.name} equips ${nm(s, a.uid)}.`);
      break;
    }
    case 'unequip':
      p.items.find((i) => i.uid === a.uid)!.equipped = false;
      log(s, ev, `${p.name} puts away ${nm(s, a.uid)}.`);
      break;
    case 'drop':
      log(s, ev, `${p.name} gives up ${nm(s, a.uid)}.`);
      if (unitCards(p).includes(a.uid)) leaveUnit(s, ev, p, a.uid);
      else {
        removeFrom(p.powers, a.uid);
        discard(s, a.uid);
      }
      break;
    case 'playUnit':
      removeFrom(p.hand, a.uid);
      if (p.unit !== null && p.teamUp !== null && a.replace === undefined) p.unit2 = a.uid;
      else {
        const old = a.replace ?? p.unit;
        if (old !== null) discard(s, old);
        if (old !== null && old === p.unit2) p.unit2 = a.uid;
        else p.unit = a.uid;
      }
      log(s, ev, `${p.name} joins ${nm(s, a.uid)}.`);
      break;
    case 'playTeamUp':
      removeFrom(p.hand, a.uid);
      p.teamUp = a.uid;
      log(s, ev, `${p.name} plays ${nm(s, a.uid)}: room for a second unit.`);
      break;
    case 'playPower':
      removeFrom(p.hand, a.uid);
      p.powers.push(a.uid);
      log(s, ev, `${p.name} activates the power ${nm(s, a.uid)}.`);
      break;
    case 'playAlly':
      removeFrom(p.hand, a.uid);
      if (p.ally !== null) discard(s, p.ally);
      p.ally = a.uid;
      log(s, ev, `${nm(s, a.uid)} joins ${p.name}.`);
      if (s.combat) reopenWindow(s, a.p);
      break;
    case 'flipSide':
      p.side = p.side === 'hero' ? 'civilian' : 'hero';
      s.flippedThisTurn = true;
      log(s, ev, `${p.name} switches to ${p.side === 'hero' ? 'Hero Mode' : 'Secret Identity'}.`);
      break;
    case 'sell': {
      let gold = 0;
      for (const uid of a.uids) {
        gold += def(s, uid).gold ?? 0;
        if (!removeFrom(p.hand, uid)) p.items = p.items.filter((i) => i.uid !== uid);
        discard(s, uid);
      }
      const levels = Math.min(Math.floor(gold / 1000), s.config.maxRank - 1 - p.rank);
      log(s, ev, `${p.name} sells gear worth ${gold} gold.`);
      changeRank(s, ev, a.p, levels, false);
      break;
    }
    case 'levelUp':
      removeFrom(p.hand, a.uid);
      discard(s, a.uid);
      if (def(s, a.uid).stealRank) {
        log(s, ev, `${p.name} plays ${nm(s, a.uid)} on ${s.players[a.target].name}.`);
        changeRank(s, ev, a.target, -1, false);
        changeRank(s, ev, a.p, 1, false);
      } else {
        log(s, ev, `${p.name} plays ${nm(s, a.uid)} for ${s.players[a.target].name}.`);
        changeRank(s, ev, a.target, 1, false);
      }
      if (a.fetch !== undefined) {
        removeFrom(s.discards[def(s, a.fetch).deck], a.fetch);
        p.hand.push(a.fetch);
        log(s, ev, `${p.name} takes ${nm(s, a.fetch)} from the discards.`);
      }
      if (s.combat) reopenWindow(s, a.p);
      break;
    case 'trap':
      removeFrom(p.hand, a.uid);
      log(s, ev, `${p.name} springs the trap ${nm(s, a.uid)} on ${s.players[a.target].name}.`);
      {
        const guard = a.target !== a.p ? teamWith(s, a.target, 'cancelTrapOn') : undefined;
        if (guard !== undefined && rollDie(s, ev, a.target, (v) => v >= def(s, guard).cancelTrapOn!)) {
          log(s, ev, `${nm(s, guard)} sees through the trap. Cancelled.`);
          discard(s, a.uid);
        } else {
          springTrap(s, ev, a.target, a.uid);
        }
      }
      if (s.combat) reopenWindow(s, a.p);
      break;
    case 'kick': {
      s.district = a.district ?? null;
      if (p.finalist && s.config.finalShowdown) {
        log(s, ev, `FINAL SHOWDOWN! ${p.name} challenges Colonel Rift.`);
        log(s, ev, 'Colonel Rift’s mask cracks: he is Augustus Kane, the man behind Malice Corp and Blackout Day.');
        startCombat(s, ev, [s.bossUid], true);
        break;
      }
      const allyPeek = allyDef(s, a.p)?.peekAlarm ?? 0;
      const recon = unitCard(s, p, 'recon'); // Scout Ahead: 1 more card
      const peekN = recon !== undefined ? Math.max(1, allyPeek) + 1 : allyPeek;
      if (peekN > 1) {
        const cards: number[] = [];
        for (let i = 0; i < peekN; i++) {
          const u = draw(s, 'alarm');
          if (u !== null) cards.push(u);
        }
        if (cards.length > 1) {
          s.peek = cards;
          s.phase = 'peek';
          const who = allyPeek > 1 && p.ally !== null ? nm(s, p.ally) : nm(s, recon!);
          log(s, ev, `${who} scouts ahead: ${p.name} looks at the top ${cards.length} Alarm cards.`);
          break;
        }
        if (cards.length === 1) {
          answerCall(s, ev, a.p, cards[0]);
          break;
        }
        s.phase = 'troubleOrLoot';
        break;
      }
      const uid = draw(s, 'alarm');
      if (uid === null) {
        s.phase = 'troubleOrLoot';
        break;
      }
      answerCall(s, ev, a.p, uid);
      break;
    }
    case 'peekPick': {
      const rest = s.peek!.filter((u) => u !== a.uid);
      s.peek = null;
      s.decks.alarm.unshift(...rest); // to the bottom
      log(s, ev, `${p.name} takes one call and sends ${rest.length === 1 ? 'the other' : 'the rest'} to the bottom of the Alarm deck.`);
      answerCall(s, ev, a.p, a.uid);
      break;
    }
    case 'scan': {
      const t = s.players[a.target];
      const seen = t.hand[randInt(s, t.hand.length)];
      s.usedThisTurn.push(s.cards[a.uid]);
      ev.push({ type: 'reveal', player: a.p, target: a.target, uid: seen });
      log(s, ev, `${p.name} reads a card in ${t.name}'s hand with ${nm(s, a.uid)}.`);
      break;
    }
    case 'passSpotlight': {
      s.spotlightPass = { from: a.p, to: a.target };
      s.usedThisTurn.push(s.cards[p.ally!]);
      log(s, ev, `${nm(s, p.ally!)} spins the story: the Media Spotlight moves to ${s.players[a.target].name}.`);
      break;
    }
    case 'fightFromHand':
      removeFrom(p.hand, a.uid);
      startCombat(s, ev, [a.uid], false);
      break;
    case 'loot': {
      const uid = draw(s, 'alarm');
      if (uid !== null) p.hand.push(uid);
      log(s, ev, `${p.name} searches the area and takes 1 Alarm card.`);
      s.phase = 'postTurn';
      break;
    }
    case 'oneshot':
      removeFrom(p.hand, a.uid);
      s.combat!.oneshots.push({ uid: a.uid, side: a.side });
      log(s, ev, `${p.name} uses ${nm(s, a.uid)} for the ${a.side === 'heroes' ? 'heroes' : 'villains'}.`);
      reopenWindow(s, a.p);
      break;
    case 'enhance': {
      removeFrom(p.hand, a.uid);
      const v = s.combat!.villains[a.villainIdx];
      v.enhancers.push(a.uid);
      log(s, ev, `${p.name} plays ${nm(s, a.uid)} on ${nm(s, v.uid)}.`);
      reopenWindow(s, a.p);
      break;
    }
    case 'wandering':
      removeFrom(p.hand, a.uid);
      removeFrom(p.hand, a.villainUid);
      discard(s, a.uid);
      s.combat!.villains.push({ uid: a.villainUid, enhancers: [], wandered: true });
      log(s, ev, `${p.name} calls ${nm(s, a.villainUid)} into the combat!`);
      reopenWindow(s, a.p);
      break;
    case 'askHelp':
      s.combat!.asked.push(a.target);
      s.help = { from: a.p, to: a.target, share: a.share, items: a.items ?? [] };
      s.phase = 'helpRequest';
      log(s, ev, `${p.name} asks ${s.players[a.target].name} for help (reward: ${[`${a.share} loot`, ...s.help.items.map((u) => nm(s, u))].join(' + ')}).`);
      break;
    case 'trade':
      s.tradesOffered++;
      s.trade = { from: a.p, to: a.target, give: a.give, get: a.get, resume: s.phase };
      s.phase = 'tradeRequest';
      log(s, ev, `${p.name} offers ${s.players[a.target].name} ${a.give.map((u) => nm(s, u)).join(' + ') || 'nothing'} for ${a.get.map((u) => nm(s, u)).join(' + ') || 'nothing'}.`);
      break;
    case 'answerTrade': {
      const t = s.trade!;
      s.trade = null;
      s.phase = t.resume;
      ev.push({ type: 'answer', what: 'trade', from: t.from, to: t.to, accept: a.accept });
      log(s, ev, `${p.name} ${a.accept ? 'accepts' : 'refuses'} the trade.`);
      if (a.accept) {
        // take both sides off the table first, so each item finds the slot the other one left
        const gone = [...t.give, ...t.get];
        for (const o of [s.players[t.from], s.players[t.to]]) for (const i of o.items) if (gone.includes(i.uid)) i.equipped = false;
        for (const u of t.give) handOver(s, ev, u, t.from, t.to);
        for (const u of t.get) handOver(s, ev, u, t.to, t.from);
      }
      break;
    }
    case 'answerHelp': {
      const h = s.help!;
      const c = s.combat!;
      if (a.accept) {
        c.helper = h.to;
        c.helperShare = h.share;
        c.helperItems = h.items;
      }
      ev.push({ type: 'answer', what: 'help', from: h.from, to: h.to, accept: a.accept, ...(a.want !== undefined && { want: a.want }) });
      log(s, ev, `${p.name} ${a.accept ? 'agrees to help' : `refuses to help${a.want ? ` for less than ${a.want} loot` : ''}`}.`);
      s.help = null;
      s.phase = 'combat';
      c.passes = 0;
      c.priority = s.active;
      break;
    }
    case 'pass': {
      const c = s.combat!;
      c.passes++;
      if (c.passes >= livingCount(s)) resolveCombat(s, ev);
      else c.priority = nextLiving(s, a.p);
      break;
    }
    case 'flee': {
      const c = s.combat!;
      if (a.villain !== undefined) {
        const i = c.fleeQueue.findIndex((f) => f.player === a.p && f.villainIdx === a.villain);
        c.fleeQueue.unshift(...c.fleeQueue.splice(i, 1));
      }
      const step = c.fleeQueue[0];
      if (a.method === 'sacrifice') {
        log(s, ev, `${p.name} sacrifices ${nm(s, p.ally!)} to escape.`);
        const back = def(s, p.ally!).returnOnSacrificeOn;
        if (back && rollDie(s, ev, a.p, (v) => v >= back)) {
          log(s, ev, `${nm(s, p.ally!)} slips away and returns to ${p.name}'s hand.`);
          p.hand.push(p.ally!);
        } else {
          discard(s, p.ally!);
        }
        p.ally = null;
        c.escaped.push(a.p);
        if (a.saveHelper && c.helper !== null) {
          c.escaped.push(c.helper);
          log(s, ev, `${s.players[c.helper].name} gets away too.`);
        }
      } else if (a.method === 'bomb') {
        removeFrom(p.hand, a.uid!);
        discard(s, a.uid!);
        log(s, ev, `${p.name} escapes with ${nm(s, a.uid!)}.`);
        c.escaped.push(a.p);
      } else {
        const vdef = def(s, c.villains[step.villainIdx].uid);
        const die = randInt(s, 6) + 1;
        const penalty = vdef.fleeMod ?? 0;
        const mod = fleeBonus(s, p) + (penalty < 0 && teamWith(s, a.p, 'ignoreFleePenalty') !== undefined ? 0 : penalty);
        const ok = die + mod >= s.config.fleeTarget;
        ev.push({ type: 'dice', player: a.p, value: die, success: ok });
        log(s, ev, `${p.name} tries to escape ${vdef.name}: rolled ${die} (${mod >= 0 ? '+' : ''}${mod}) — ${ok ? 'escaped' : 'caught'}.`);
        if (!ok) {
          const pen = vdef.badStuff!;
          const soft = pen.kind === 'loseSlot' || pen.kind === 'loseItems' || pen.kind === 'loseUnit' || (pen.kind === 'loseRank' && pen.n === 1);
          if (soft && allyHas(s, a.p, 'absorbPenalty')) {
            log(s, ev, `${nm(s, p.ally!)} takes the bad stuff from ${vdef.name}, then collapses.`);
            discard(s, p.ally!);
            p.ally = null;
          } else {
            applyPenalty(s, ev, a.p, pen);
          }
        }
        c.fleeQueue.shift();
      }
      if (s.phase !== 'looting') advanceFlee(s, ev);
      break;
    }
    case 'lootPick': {
      const l = s.loot!;
      removeFrom(l.pile, a.uid);
      p.hand.push(a.uid);
      l.queue.shift();
      log(s, ev, `${p.name} loots ${nm(s, a.uid)}.`);
      advanceLoot(s, ev);
      break;
    }
    case 'giveAway': {
      const ch = s.charity!;
      removeFrom(p.hand, a.uid);
      if (ch.recipients.length === 0) {
        discard(s, a.uid);
        log(s, ev, `${p.name} discards ${nm(s, a.uid)} (hand limit).`);
      } else {
        const to = s.players[ch.recipients[ch.given % ch.recipients.length]];
        to.hand.push(a.uid);
        log(s, ev, `${p.name} gives ${nm(s, a.uid)} to ${to.name} (hand limit).`);
      }
      ch.given++;
      if (p.hand.length <= handLimitFor(s, p)) {
        s.charity = null;
        startTurn(s, (s.active + 1) % s.players.length, ev);
      }
      break;
    }
    case 'endTurn':
      endTurn(s, ev);
      break;
  }
  enforceSlots(s, ev);
  return { state: s, events: ev };
}

// ---------------------------------------------------------------- invariants

/** Throws if the state breaks a core rule. Used by tests and the soak sim. */
export function checkInvariants(s: GameState): void {
  const seen = new Set<number>();
  const add = (uid: number, where: string) => {
    if (seen.has(uid)) throw new Error(`Card ${uid} appears twice (${where}).`);
    seen.add(uid);
  };
  for (const d of ['alarm', 'arsenal'] as Deck[]) {
    s.decks[d].forEach((u) => add(u, `deck ${d}`));
    s.discards[d].forEach((u) => add(u, `discard ${d}`));
  }
  for (const p of s.players) {
    p.hand.forEach((u) => add(u, `hand ${p.id}`));
    p.items.forEach((i) => add(i.uid, `items ${p.id}`));
    p.powers.forEach((u) => add(u, `powers ${p.id}`));
    unitCards(p).forEach((u) => add(u, `unit ${p.id}`));
    p.jinx.forEach((u) => add(u, `lingering trap ${p.id}`));
    if (p.teamUp !== null) add(p.teamUp, `team-up ${p.id}`);
    if (p.unit === null && (p.unit2 !== null || p.teamUp !== null)) throw new Error(`${p.name} has a Team-Up without a unit.`);
    if (p.unit2 !== null && (p.teamUp === null || def(s, p.unit!).unit === def(s, p.unit2).unit)) throw new Error(`${p.name} may not have these two units.`);
    if (p.ally !== null) add(p.ally, `ally ${p.id}`);
    if (p.rank < 1 || p.rank > s.config.maxRank) throw new Error(`Invalid Rank: ${p.rank}`);
    if (powerRankTotal(s, p) > p.rank) throw new Error(`${p.name}'s powers exceed their Rank.`);
    const u = slotUsage(s, p);
    if (u.head > 1 || u.body > 1 || u.feet > 1 || u.ride > 1 || u.hands > handCapacity(s, p)) throw new Error(`${p.name}'s slots are over the limit.`);
  }
  if (s.combat) {
    for (const v of s.combat.villains) {
      if (v.uid !== s.bossUid) add(v.uid, 'combat villain');
      v.enhancers.forEach((u) => add(u, 'combat enhancer'));
    }
    s.combat.oneshots.forEach((o) => add(o.uid, 'combat oneshot'));
  }
  if (s.loot) s.loot.pile.forEach((u) => add(u, 'loot pile'));
  if (s.peek) s.peek.forEach((u) => add(u, 'peek'));
  if ((s.phase === 'peek') !== (s.peek !== null)) throw new Error('Peek cards and phase disagree.');
  if ((s.phase === 'tradeRequest') !== (s.trade !== null)) throw new Error('Trade offer and phase disagree.');
  if ((s.phase === 'looting') !== (s.loot !== null)) throw new Error('Loot pile and phase disagree.');
  const expected = s.nextUid - 2; // all uids except the boss
  if (seen.size !== expected) throw new Error(`Card count ${seen.size}, expected ${expected}.`);
}
