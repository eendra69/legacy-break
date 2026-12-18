import { CARD_BY_ID } from '../cards';
import { apply, createGame } from '../engine';
import type { Action, GameEvent, GameState } from '../types';

/**
 * A 4-player game with every hand emptied, player 0 active in the main phase.
 * Notoriety is off unless asked for, so card tests can set any Rank without it.
 */
export function cleanGame(seed = 1, config: Partial<GameState['config']> = {}): GameState {
  const s = createGame({
    seed,
    players: ['Ana', 'Budi', 'Citra', 'Dewa'].map((name) => ({ name, isBot: true })),
    config: { notoriety: 0, ...config },
  });
  for (const p of s.players) {
    for (const uid of p.hand) s.discards[CARD_BY_ID[s.cards[uid]].deck].push(uid);
    p.hand = [];
  }
  s.active = 0;
  s.phase = 'main';
  s.flippedThisTurn = false;
  return s;
}

/** Pull one copy of a card out of the decks/discards. */
export function take(s: GameState, defId: string): number {
  for (const pile of [s.decks.alarm, s.decks.arsenal, s.discards.alarm, s.discards.arsenal]) {
    const i = pile.findIndex((u) => s.cards[u] === defId);
    if (i >= 0) return pile.splice(i, 1)[0];
  }
  throw new Error(`Tidak ada salinan ${defId} tersisa.`);
}

export function give(s: GameState, pid: number, defId: string): number {
  const uid = take(s, defId);
  s.players[pid].hand.push(uid);
  return uid;
}

/** Put a card on top of the alarm deck so the next kick reveals it. */
export function stackAlarm(s: GameState, defId: string): number {
  const uid = take(s, defId);
  s.decks.alarm.push(uid);
  return uid;
}

export function run(s: GameState, ...actions: Action[]): { state: GameState; events: GameEvent[] } {
  let state = s;
  const events: GameEvent[] = [];
  for (const a of actions) {
    const r = apply(state, a);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events };
}

/** Everyone passes until the response window closes. */
export function passAll(s: GameState): { state: GameState; events: GameEvent[] } {
  let state = s;
  const events: GameEvent[] = [];
  while (state.phase === 'combat' && state.combat!.stage === 'fight') {
    const r = apply(state, { t: 'pass', p: state.combat!.priority });
    state = r.state;
    events.push(...r.events);
  }
  return { state, events };
}

/** Find a rng value whose next die roll equals `face`. */
export function rngForDie(face: number): number {
  for (let seed = 0; seed < 100000; seed++) {
    let t = (seed + 0x6d2b79f5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    if (Math.floor(r * 6) + 1 === face) return seed;
  }
  throw new Error('no seed');
}
