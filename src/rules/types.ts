// Pure data types for the Legacy Break rules engine. No Three.js imports here:
// the engine must run headless (tests, bot simulation, future server).

export type Deck = 'alarm' | 'arsenal';

export type CardKind =
  | 'villain'
  | 'enhancer'
  | 'trap'
  | 'wandering'
  | 'unit'
  | 'teamup'
  | 'power'
  | 'ally'
  | 'item'
  | 'oneshot'
  | 'levelup';

export type Slot = 'head' | 'body' | 'feet' | 'hand1' | 'hand2' | 'ride' | 'none';
export type UnitId = 'strike' | 'support' | 'recon' | 'rescue';
export type DistrictId = 'harbor' | 'downtown' | 'ruins';

export interface DistrictState {
  id: DistrictId;
  chaos: number;
}

/** Penalties used by villain "bad stuff" and by traps. */
export type Penalty =
  | { kind: 'loseRank'; n: number }
  | { kind: 'loseSlot'; slot: 'head' | 'body' | 'feet' | 'hands' }
  | { kind: 'loseItems'; n: number }
  | { kind: 'discardHand' }
  | { kind: 'loseUnit' }
  | { kind: 'collapse' } // unit, ally, 1 item and 1 power
  | { kind: 'loseAlly' }
  | { kind: 'forceCivilian' }
  | { kind: 'ko' };

/** When a villain hits harder. "You" is always the player whose turn it is, not the helper. */
export type VillainEdge = { mod: number } & (
  | { when: 'wandered' } // joined through a Wandering card
  | { when: 'alone' } // you fight without help
  | { when: 'spotlight' } // you hold the Media Spotlight
  | { when: 'bare'; slot: 'head' | 'feet' } // nothing equipped there
  | { when: 'perPower' }
  | { when: 'perHandGadget' }
  | { when: 'perChaos' } // in this district
  | { when: 'perGangMate'; tag: string } // each other villain in the fight with this tag
);

export interface CardDef {
  id: string;
  deck: Deck;
  kind: CardKind;
  name: string;
  text: string;
  /** Flavour line printed on ally, equipment and level-up cards. */
  quote?: string;
  /** Copies shuffled into the deck. 0 = kept out of the decks (boss). */
  copies: number;
  // villain
  level?: number;
  treasures?: number;
  ranksGranted?: number;
  tags?: string[];
  vsUnit?: { unit: UnitId; mod: number };
  /** Added to every escape roll against this villain (negative = harder to escape). */
  fleeMod?: number;
  /** Extra villain strength when the combat happens in this district. */
  districtMod?: { district: DistrictId; mod: number };
  edge?: VillainEdge;
  /** Extra loot for beating this villain in one district. */
  districtLoot?: { district: DistrictId; n: number };
  badStuff?: Penalty;
  // enhancer
  enhance?: number;
  treasureMod?: number;
  // trap
  trap?: Penalty;
  /** Trap that stays in front of its victim and weighs on their next combat, then is discarded. */
  linger?: { mod?: number; chaosMod?: number; noRank?: boolean };
  // unit
  unit?: UnitId;
  // power
  rank?: number;
  /** Extra strength while a villain in the fight has at least this Level (Optic Blast). */
  vsLevelBonus?: { level: number; bonus: number };
  /** Extra strength for combats in a district with Chaos (Elemental Control). */
  chaosBonus?: number;
  /** Adds the bonus of the strongest power a rival has (Power Absorption). */
  absorbPower?: boolean;
  /** Once per turn: lose 1 Rank fewer to bad stuff or a trap (Healing Factor). */
  healRank?: boolean;
  // shared bonuses (power, item, ally, oneshot)
  bonus?: number;
  fleeBonus?: number;
  // item
  slot?: Slot;
  gold?: number;
  // ally
  vsTagBonus?: { tag: string; bonus: number };
  /** Cannot be lost to traps, bad stuff or KO. */
  immuneLoss?: boolean;
  /** Cannot be sacrificed to escape. */
  noSacrifice?: boolean;
  /** Auto-escape (without sacrifice) from villains with this tag. */
  autoEscapeTag?: string;
  /** Extra strength while you have an equipped item carrying this tag (Relay + drones). */
  withTagBonus?: { tag: string; bonus: number };
  /** Extra strength for combats in one district (Undertow and the Jet Ski at the harbor). */
  districtBonus?: { district: DistrictId; bonus: number };
  /** Extra strength per equipped hand gadget, capped (Rivet tunes your gear). */
  perHandItemBonus?: { each: number; max: number };
  /** Ignore the strongest villain enhancer up to this value in your combat (Keystone). */
  ignoreEnhancerUpTo?: number;
  /** Extra Arsenal cards when you win a combat (ECHO-9). */
  extraLoot?: number;
  /** On a failed escape, absorb one equipment loss or a 1-Rank loss, then discard this ally (Patch). */
  absorbPenalty?: boolean;
  /** A trap another player plays on you is cancelled on this die roll or higher (Det. Hale). */
  cancelTrapOn?: number;
  /** Villains get no Media Spotlight enhancer bonus against you (Vox). */
  spotlightShield?: boolean;
  /** When sacrificed to escape, returns to your hand on this die roll or higher (Rook). */
  returnOnSacrificeOn?: number;
  /** At combat start, while you hold the Media Spotlight, leaves on this die roll or lower (Kade). */
  defectUnderSpotlightOn?: number;
  /** When answering an emergency call, look at this many top Alarm cards and take one (Relay). */
  peekAlarm?: number;
  /** Once per turn: see one random card in another player's hand (ECHO-9). */
  scanHand?: boolean;
  /** Once per turn: pass the Media Spotlight to a player within 1 Rank (Vox). */
  passSpotlight?: boolean;
  /** Another player's Vox cannot pass you the Media Spotlight (Det. Hale). */
  blockSpotlightPass?: boolean;
  /** One extra hand gadget may be equipped (Rivet). */
  extraHandSlot?: boolean;
  /** Extra strength while helping or being helped (Callout). */
  teamBonus?: number;
  /** Chaos adds nothing to villains in a fight you are in (Permafrost). */
  calmsChaos?: boolean;
  /** Villains' escape penalties do not touch you (Permafrost). */
  ignoreFleePenalty?: boolean;
  /** Extra effect while you have one of these powers. */
  powerSynergy?: { powers: string[]; bonus?: number; fleeBonus?: number; ignoreEnhancerUpTo?: number };
  /** Extra strength while fighting alongside (helping or helped by) the owner of this ally. */
  bond?: { ally: string; bonus: number };
  // level-up
  /** Raising your own Rank while you have one of these units also takes a card of this kind from the discards. */
  fetchWith?: { units: UnitId[]; kind: 'ally' | 'power' | 'trap' };
  /** The Rank comes from a rival instead of from nowhere. */
  stealRank?: boolean;
  // oneshot
  autoEscape?: boolean;
  heroesOnly?: boolean;
}

export interface TableItem {
  uid: number;
  equipped: boolean;
}

/** Hero ID candidate. Each has one small passive ability (see ORIGINS in engine.ts). */
export type Origin = 'legacy' | 'sidekick' | 'awakened' | 'kph';

export interface PlayerState {
  id: number;
  name: string;
  isBot: boolean;
  rank: number;
  hand: number[];
  items: TableItem[];
  unit: number | null;
  /** Second unit, only while a Team-Up card is in play. */
  unit2: number | null;
  teamUp: number | null;
  /** Lingering traps in front of this player, until their next combat ends. */
  jinx: number[];
  powers: number[];
  ally: number | null;
  side: 'hero' | 'civilian';
  /** KO'd during someone's turn; returns when the next turn begins. */
  ko: boolean;
  /** Draw a fresh 4+4 at the start of the next own turn (after KO). */
  needsRedeal: boolean;
  /** Reached Rank 10 by a kill; must win the Final Showdown. */
  finalist: boolean;
  /** Hero ID candidate, or null for none (tests). */
  origin: Origin | null;
}

export interface CombatVillain {
  uid: number;
  enhancers: number[];
  /** Joined the fight through a Wandering card. */
  wandered?: boolean;
}

export interface FleeStep {
  player: number;
  villainIdx: number;
}

export interface CombatState {
  villains: CombatVillain[];
  helper: number | null;
  /** Treasures promised to the helper (helper picks first). */
  helperShare: number;
  /** Table items promised to the helper, handed over on a win. */
  helperItems: number[];
  /** Players who already used Unstable Surge in this combat. */
  surged: number[];
  /** One entry per request made; a player may be asked again with another offer. */
  asked: number[];
  oneshots: { uid: number; side: 'heroes' | 'villains' }[];
  priority: number;
  passes: number;
  isShowdown: boolean;
  stage: 'fight' | 'flee';
  fleeQueue: FleeStep[];
  /** Players who escaped every villain (ally sacrifice / smoke bomb). */
  escaped: number[];
}

export type Phase =
  | 'main' // before kicking: arrange, sell, play cards, then kick
  | 'troubleOrLoot'
  | 'combat'
  | 'helpRequest'
  | 'tradeRequest'
  | 'postTurn' // after combat or loot: arrange, then end turn
  | 'peek' // Relay: choose one of the top Alarm cards
  | 'looting' // a KO'd player's cards: each looter picks one, highest Rank first
  | 'charity' // over the hand limit at end of turn: pick cards to give away
  | 'gameOver';

/** A swap on the table: `to` decides, then the turn goes on in `resume`. */
export interface TradeOffer {
  from: number;
  to: number;
  give: number[];
  get: number[];
  resume: Phase;
}

/** Open KO pile: looters take turns picking one card each. */
export interface LootState {
  from: number;
  pile: number[];
  /** Looters still to pick, in order. */
  queue: number[];
  /** Phase to return to once looting is done. */
  resume: Phase;
}

/** End-of-turn charity: the active player picks cards until at the hand limit. */
export interface CharityState {
  /** Lowest-Rank players who receive the cards in turn; empty = the cards are discarded. */
  recipients: number[];
  given: number;
}

export interface RulesConfig {
  finalShowdown: boolean;
  districts: boolean;
  maxChaos: number;
  bossLevel: number;
  spotlightMinRank: number;
  spotlightEnhancerBonus: number;
  handLimit: number;
  fleeTarget: number;
  maxRank: number;
  /** Villains get floor(notoriety × (fighter's Rank − 1)) in regular combats. */
  notoriety: number;
  /** Highest Notoriety bonus. */
  notorietyCap: number;
  /** Unstable Surge: a lost fight within this margin (tie = 0) is won instead, once per combat. */
  surgeMargin: number;
  /** Lab-Hardened: combat bonus against Tech villains, as fighter or helper. */
  labHardenedBonus: number;
  /** Rivals cannot play traps on a player in their Secret Identity. */
  hiddenFromTraps: boolean;
}

export interface GameState {
  config: RulesConfig;
  rng: number;
  nextUid: number;
  /** uid -> card def id */
  cards: Record<number, string>;
  decks: Record<Deck, number[]>;
  discards: Record<Deck, number[]>;
  bossUid: number;
  players: PlayerState[];
  active: number;
  turn: number;
  phase: Phase;
  flippedThisTurn: boolean;
  districts: DistrictState[];
  /** District chosen for this turn's emergency call. */
  district: DistrictId | null;
  combat: CombatState | null;
  help: { from: number; to: number; share: number; items: number[] } | null;
  trade: TradeOffer | null;
  /** Trades the active player has offered this turn. */
  tradesOffered: number;
  loot: LootState | null;
  charity: CharityState | null;
  /** Relay's peek: Alarm cards drawn face-down, waiting for a choice. */
  peek: number[] | null;
  /** Vox passed the Media Spotlight; holds while `from` would otherwise hold it. */
  spotlightPass: { from: number; to: number } | null;
  /** Once-per-turn effects already used this turn (ally card ids). */
  usedThisTurn: string[];
  winner: number | null;
  log: string[];
}

export type Action =
  | { t: 'playItem'; p: number; uid: number }
  | { t: 'equip'; p: number; uid: number }
  | { t: 'playUnit'; p: number; uid: number; replace?: number }
  | { t: 'playTeamUp'; p: number; uid: number }
  | { t: 'playPower'; p: number; uid: number }
  | { t: 'playAlly'; p: number; uid: number }
  | { t: 'flipSide'; p: number }
  /** Put an equipped item away (it stays on the table). */
  | { t: 'unequip'; p: number; uid: number }
  /** Give up a power or the unit, for instance to make room for a better one. */
  | { t: 'drop'; p: number; uid: number }
  | { t: 'sell'; p: number; uids: number[] }
  /** Offer table items for table items; an empty `get` is a gift. */
  | { t: 'trade'; p: number; target: number; give: number[]; get: number[] }
  | { t: 'answerTrade'; p: number; accept: boolean }
  | { t: 'levelUp'; p: number; uid: number; target: number; fetch?: number }
  | { t: 'trap'; p: number; uid: number; target: number }
  | { t: 'kick'; p: number; district?: DistrictId }
  | { t: 'fightFromHand'; p: number; uid: number }
  | { t: 'loot'; p: number }
  | { t: 'oneshot'; p: number; uid: number; side: 'heroes' | 'villains' }
  | { t: 'enhance'; p: number; uid: number; villainIdx: number }
  | { t: 'wandering'; p: number; uid: number; villainUid: number }
  /** Reward: loot cards plus items from the asker's table, both handed over on a win. */
  | { t: 'askHelp'; p: number; target: number; share: number; items?: number[] }
  /** `want`: what a refusal would have taken, in loot cards. */
  | { t: 'answerHelp'; p: number; accept: boolean; want?: number }
  | { t: 'pass'; p: number }
  | { t: 'flee'; p: number; method: 'roll' | 'sacrifice' | 'bomb'; uid?: number; saveHelper?: boolean; villain?: number }
  | { t: 'lootPick'; p: number; uid: number }
  | { t: 'peekPick'; p: number; uid: number }
  | { t: 'scan'; p: number; uid: number; target: number }
  | { t: 'passSpotlight'; p: number; target: number }
  | { t: 'giveAway'; p: number; uid: number }
  | { t: 'endTurn'; p: number };

export type GameEvent =
  | { type: 'log'; text: string }
  | { type: 'combatStart'; villains: number[] }
  | { type: 'combatResult'; won: boolean; heroes: number; villains: number }
  | { type: 'rankChange'; player: number; from: number; to: number }
  | { type: 'dice'; player: number; value: number; success: boolean }
  | { type: 'ko'; player: number }
  | { type: 'chaos'; district: DistrictId; from: number; to: number }
  | { type: 'win'; player: number }
  /** A rival's reply to a request for help or a trade. */
  | { type: 'answer'; what: 'help' | 'trade'; from: number; to: number; accept: boolean; want?: number }
  /** Private information for `player`: a card seen in `target`'s hand. */
  | { type: 'reveal'; player: number; target: number; uid: number };
