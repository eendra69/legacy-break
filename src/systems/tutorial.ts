import { CARD_BY_ID } from '../rules/cards';
import { createGame, heroTotal, legalActions, villainTotal, whoActs } from '../rules/engine';
import type { Action, GameState } from '../rules/types';

// Training Day: two guided turns on the real table with the real rules. Only the cards, the rivals'
// choices and the one die roll are arranged. No DOM here, so the whole script runs in the rules tests.

const YOU = 0;
const KAITO = 1;
const MIRA = 2;

/** Kaito's escape roll comes up 2: caught. */
const RNG = 0;

/** What a step points at: a hand card (and its menu once open), or a part of the page. */
export type Target = { card: string } | { sel: string };

export interface Step {
  id: string;
  title: string;
  text: string | ((s: GameState) => string);
  target?: Target;
  /** The moves open to the player. A step with none is read first; with `done`, the rivals then act. */
  allow?: (s: GameState, a: Action) => boolean;
  /** Finished once the table looks like this. Without it, the button alone moves on. */
  done?: (s: GameState) => boolean;
}

const plays = (t: Action['t'], id: string) => (s: GameState, a: Action) => a.t === t && 'uid' in a && a.uid !== undefined && s.cards[a.uid] === id;
const onTable = (s: GameState, id: string) => s.players[YOU].items.some((i) => s.cards[i.uid] === id);

export const STEPS: Step[] = [
  {
    id: 'goal',
    title: 'Training Day',
    text: 'Win fights to climb from Hero Rank 1 to Rank 10. Beat Colonel Rift there before your rivals do, and you lead the team.',
    target: { sel: '.chip.me' },
  },
  {
    id: 'gear',
    title: 'Gear up',
    text: 'Gear adds to your strength in every fight. Pick the Plasma Gauntlet (+2), then put it on the table.',
    target: { card: 'i_gauntlet' },
    allow: plays('playItem', 'i_gauntlet'),
    done: (s) => onTable(s, 'i_gauntlet'),
  },
  {
    id: 'power',
    title: 'Use a power',
    text: 'Powers last too, but their Ranks together may not pass your own. Activate Lightning Speed (Rank 1, +1).',
    target: { card: 'p_kilat' },
    allow: plays('playPower', 'p_kilat'),
    done: (s) => s.players[YOU].powers.length > 0,
  },
  {
    id: 'call',
    title: 'Answer a call',
    text: 'Each turn you answer one emergency call, and you never know who is waiting. Go Downtown: a win there pays 1 extra loot card.',
    target: { sel: '#actions [data-district="downtown"]' },
    allow: (_, a) => a.t === 'kick' && a.district === 'downtown',
    done: (s) => s.combat !== null,
  },
  {
    id: 'totals',
    title: 'Compare strength',
    text: (s) => `You: Rank 1, +1 in costume, +2 gauntlet, +1 power. That makes ${heroTotal(s)} against ${villainTotal(s)}. The higher total wins, and a tie is a loss.`,
    target: { sel: '#combat' },
  },
  {
    id: 'stim',
    title: 'Turn the fight',
    text: 'One-shot cards work once. Use the Combat Stim for +2 and take the lead.',
    target: { card: 'o_stim' },
    allow: plays('oneshot', 'o_stim'),
    done: (s) => s.combat!.oneshots.length > 0,
  },
  {
    id: 'response',
    title: 'Rivals respond',
    text: 'After every card, everyone at the table may answer. Rivals rarely let you win for free…',
    done: (s) => s.combat!.oneshots.length > 1 && whoActs(s) === YOU,
  },
  {
    id: 'help',
    title: 'Ask for help',
    text: (s) => `Mira threw a Flash Grenade for the villain: ${heroTotal(s)} against ${villainTotal(s)}. Ask Kaito to join, and offer 2 of the 3 loot cards.`,
    target: { sel: '#actions .help button, #actions [data-ask-help]' },
    allow: (_, a) => a.t === 'askHelp' && a.target === KAITO && a.share === 2,
    done: (s) => s.combat!.helper === KAITO,
  },
  {
    id: 'win',
    title: 'Finish it',
    text: (s) => `Kaito adds his strength: ${heroTotal(s)} against ${villainTotal(s)}. Resolve the combat.`,
    target: { sel: '#actions [data-action="pass"]' },
    allow: (_, a) => a.t === 'pass',
    done: (s) => s.combat === null,
  },
  {
    id: 'rank',
    title: 'Rank up',
    text: 'The win gave you 1 Rank, and Kaito took his share of the loot. Your card is a Heroic Headline: raise your Rank once more.',
    target: { card: 'l_liputan' },
    allow: (s, a) => a.t === 'levelUp' && a.target === YOU && s.cards[a.uid] === 'l_liputan',
    done: (s) => s.players[YOU].rank === 3,
  },
  {
    id: 'end',
    title: 'End your turn',
    text: 'You may keep 5 cards. Extra ones go to the rival with the lowest Rank. You hold fewer, so just end the turn.',
    target: { sel: '#actions [data-action="endTurn"]' },
    allow: (_, a) => a.t === 'endTurn',
    done: (s) => s.active !== YOU,
  },
  {
    id: 'watch',
    title: 'Kaito’s turn',
    text: 'Now Kaito answers a call. You can step in when others fight, too.',
    done: (s) => s.active === KAITO && s.combat !== null && whoActs(s) === YOU,
  },
  {
    id: 'sabotage',
    title: 'Spoil a win',
    text: (s) => `Kaito is ahead, ${heroTotal(s)} against ${villainTotal(s)}. Play Heavily Armed on the villain: +5 for the other side.`,
    target: { card: 'e_bersenjata' },
    allow: plays('enhance', 'e_bersenjata'),
    done: (s) => s.combat!.villains[0].enhancers.length > 0,
  },
  {
    id: 'caught',
    title: 'Losing a fight',
    text: 'The loser rolls the Action Die and needs 5 or more to escape. If caught, the villain’s “bad stuff” happens. A lost fight also adds Chaos, which makes that district’s villains stronger.',
    done: (s) => s.active === YOU,
  },
  {
    id: 'again',
    title: 'Your turn again',
    text: 'Answer another call. Pick any district.',
    target: { sel: '#actions .kicks' },
    allow: (_, a) => a.t === 'kick',
    done: (s) => s.combat !== null,
  },
  {
    id: 'kaiju',
    title: 'Too strong',
    text: (s) => `The Bay Kaiju! Notoriety adds even more: the higher your Rank, the harder villains hit. ${heroTotal(s)} against ${villainTotal(s)} cannot be won.`,
    target: { sel: '#combat' },
  },
  {
    id: 'lose',
    title: 'Take the loss',
    text: 'Nothing in your hand closes that gap. Resolve the combat, then get away.',
    target: { sel: '#actions [data-action="pass"]' },
    allow: (_, a) => a.t === 'pass',
    done: (s) => s.combat?.stage === 'flee',
  },
  {
    id: 'escape',
    title: 'Escape!',
    text: 'If the Kaiju catches you, you are KO and rivals take your cards. Do not trust the die: use the Smoke Bomb.',
    target: { card: 'o_asap' },
    allow: (_, a) => a.t === 'flee' && a.method === 'bomb',
    done: (s) => s.combat === null,
  },
];

/** The arranged match: short hands, stacked decks, no Hero ID abilities. */
export function tutorialGame(): GameState {
  const s = createGame({
    seed: 1,
    players: [
      { name: 'You', isBot: false },
      { name: 'Kaito', isBot: true },
      { name: 'Mira', isBot: true },
    ],
  });
  for (const p of s.players) {
    for (const uid of p.hand) s.decks[CARD_BY_ID[s.cards[uid]].deck].push(uid);
    p.hand = [];
  }
  const take = (id: string): number => {
    const deck = s.decks[CARD_BY_ID[id].deck];
    return deck.splice(deck.findIndex((u) => s.cards[u] === id), 1)[0];
  };
  const hands = [
    ['i_gauntlet', 'p_kilat', 'o_stim', 'e_bersenjata', 'o_asap'],
    ['t_bocor', 'v_fixer', 'i_topeng'],
    ['o_flash', 'v_penembak', 'i_boots'],
  ];
  hands.forEach((ids, i) => (s.players[i].hand = ids.map(take)));
  s.players[KAITO].items = [{ uid: take('i_gauntlet'), equipped: true }];
  // drawn from the end: your call, Kaito's, Mira's call and search, then the Kaiju
  const calls = ['v_static', 'v_vandal', 'p_phase', 'p_field', 'v_kaiju'].map(take);
  s.decks.alarm.push(...calls.reverse());
  // the helper's share is dealt first
  s.decks.arsenal.push(...['i_goggles', 'o_medkit', 'l_liputan'].map(take).reverse());
  s.rng = RNG;
  s.active = YOU;
  s.turn = 1;
  s.phase = 'main';
  s.log = ['— Turn 1: You —'];
  return s;
}

/** Rivals follow the lesson instead of playing to win. */
export function tutorialBot(s: GameState, pid: number): Action {
  const acts = legalActions(s, pid);
  const flash = s.active === YOU && pid === MIRA && acts.find((a) => plays('oneshot', 'o_flash')(s, a) && 'side' in a && a.side === 'villains');
  if (flash) return flash;
  const plan = (a: Action) =>
    (a.t === 'answerHelp' && a.accept) ||
    a.t === 'pass' ||
    (a.t === 'flee' && a.method === 'roll') ||
    (a.t === 'kick' && a.district === 'harbor') ||
    a.t === 'loot' ||
    a.t === 'endTurn' ||
    a.t === 'giveAway';
  return acts.find(plan)!;
}

/** Where the player is in the lesson. */
export class Tutorial {
  private at = 0;
  /** The player has read the note of a step they only watch. */
  private watching = false;

  get step(): Step | null {
    return STEPS[this.at] ?? null;
  }

  get index(): number {
    return this.at;
  }

  /** The table waits while the player reads. */
  get reading(): boolean {
    return !!this.step && !this.step.allow && !this.watching;
  }

  /** The button on a step that is only read. */
  next(): void {
    if (!this.reading) return;
    if (this.step!.done) this.watching = true;
    else this.at++;
  }

  /** Move on when the table shows what the step asked for. */
  follow(s: GameState): void {
    if (!this.step?.done?.(s)) return;
    this.at++;
    this.watching = false;
  }

  open(s: GameState, acts: Action[]): Action[] {
    return acts.filter((a) => this.step?.allow?.(s, a));
  }
}
