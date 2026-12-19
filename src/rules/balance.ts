// Per-card balance telemetry for bot-vs-bot matches (M3 "no dominant card" proof).
//
// Two views per card:
// - "dealt": the card was in a player's opening hand, and no other player was dealt
//   a copy. Opening hands are random, so the win-rate lift here is a fair estimate
//   of how much the card helps. (Counting shared copies would understate cards with
//   several copies: two rivals holding the same card cancel each other out.)
// - "played": the player put the card to use during the match. This is
//   confounded (leaders get to play more cards) and is shown only for context.
// Villains also get a fight record: how often heroes beat them and escape them.

import type { Bot } from './bots';
import { CARD_DEFS } from './cards';
import { apply, createGame, whoActs } from './engine';
import { ORIGIN_IDS, shuffledOrigins } from './origins';
import type { Action, GameState } from './types';

export interface CardLine {
  id: string;
  name: string;
  kind: string;
  copies: number;
  dealt: number;
  dealtWins: number;
  /** Win rate a player of that table size would get by chance, summed over samples. */
  dealtExpected: number;
  played: number;
  playedWins: number;
  playedExpected: number;
  // villains
  fights: number;
  heroWins: number;
}

export interface BalanceReport {
  matches: number;
  timedOut: number;
  cards: CardLine[];
  /** Win record per Hero ID (each match deals a random, distinct one to every seat). */
  origins: { id: string; seats: number; wins: number; expected: number }[];
}

/** Card a player put to use with this action, if any (by uid). */
function usedCard(a: Action): number | null {
  switch (a.t) {
    case 'playItem':
    case 'playUnit':
    case 'playTeamUp':
    case 'playPower':
    case 'playAlly':
    case 'oneshot':
    case 'levelUp':
    case 'trap':
    case 'enhance':
    case 'fightFromHand':
      return a.uid;
    case 'wandering':
      return a.uid;
    case 'flee':
      return a.method === 'bomb' ? a.uid! : null;
    default:
      return null;
  }
}

export function collectBalance(opts: { matches: number; seed: number; bots: (pid: number) => Bot; players: (i: number) => number; config?: Partial<GameState['config']> }): BalanceReport {
  const lines = new Map<string, CardLine>();
  for (const d of CARD_DEFS) {
    if (d.copies === 0) continue;
    lines.set(d.id, {
      id: d.id,
      name: d.name,
      kind: d.kind,
      copies: d.copies,
      dealt: 0,
      dealtWins: 0,
      dealtExpected: 0,
      played: 0,
      playedWins: 0,
      playedExpected: 0,
      fights: 0,
      heroWins: 0,
    });
  }
  let timedOut = 0;
  const origins = new Map(ORIGIN_IDS.map((id) => [id, { id, seats: 0, wins: 0, expected: 0 }]));
  for (let m = 0; m < opts.matches; m++) {
    const n = opts.players(m);
    const picks = shuffledOrigins(opts.seed + m, n);
    let s: GameState = createGame({
      seed: opts.seed + m,
      players: Array.from({ length: n }, (_, i) => ({ name: `Bot ${i + 1}`, isBot: true, origin: picks[i] })),
      config: opts.config,
    });
    const bots = Array.from({ length: n }, (_, i) => opts.bots(i));
    const dealt = s.players.map((p) => new Set(p.hand.map((u) => s.cards[u])));
    const played = s.players.map(() => new Set<string>());
    for (let step = 0; step < 20000; step++) {
      const pid = whoActs(s);
      if (pid === null) break;
      const a = bots[pid](s, pid);
      const used = usedCard(a);
      if (used !== null) played[pid].add(s.cards[used]);
      const r = apply(s, a);
      for (const e of r.events) {
        if (e.type === 'combatResult' && s.combat && !s.combat.isShowdown) {
          // villains present when the fight resolved (read from the state before this action)
          for (const v of s.combat.villains) {
            const line = lines.get(s.cards[v.uid]);
            if (!line) continue;
            line.fights++;
            if (e.won) line.heroWins++;
          }
        }
      }
      s = r.state;
    }
    if (s.winner === null) {
      timedOut++;
      continue;
    }
    for (let pid = 0; pid < n; pid++) {
      const win = s.winner === pid ? 1 : 0;
      const o = origins.get(picks[pid])!;
      o.seats++;
      o.wins += win;
      o.expected += 1 / n;
      for (const id of dealt[pid]) {
        const l = lines.get(id);
        if (!l) continue;
        if (dealt.some((other, o) => o !== pid && other.has(id))) continue; // shared: not a fair sample
        l.dealt++;
        l.dealtWins += win;
        l.dealtExpected += 1 / n;
      }
      for (const id of played[pid]) {
        const l = lines.get(id);
        if (!l) continue;
        l.played++;
        l.playedWins += win;
        l.playedExpected += 1 / n;
      }
    }
  }
  return { matches: opts.matches, timedOut, cards: [...lines.values()], origins: [...origins.values()] };
}

/** Win-rate lift over chance, in percentage points, with a 95% margin. */
export function lift(wins: number, expected: number, n: number): { lift: number; margin: number } {
  if (n === 0) return { lift: 0, margin: 0 };
  const p = expected / n;
  return { lift: ((wins - expected) / n) * 100, margin: 1.96 * Math.sqrt((p * (1 - p)) / n) * 100 };
}
