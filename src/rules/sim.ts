import { apply, checkInvariants, createGame, whoActs } from './engine';
import type { Bot } from './bots';
import { shuffledOrigins } from './origins';
import type { GameState, RulesConfig } from './types';

export interface MatchResult {
  seed: number;
  winner: number | null;
  turns: number;
  steps: number;
  timedOut: boolean;
  finalRanks: number[];
  showdowns: number;
}

export interface MatchOptions {
  seed: number;
  players?: number;
  maxSteps?: number;
  checkEveryStep?: boolean;
  config?: Partial<RulesConfig>;
  bots: (pid: number) => Bot;
}

export function runMatch(o: MatchOptions): MatchResult {
  const n = o.players ?? 4;
  const origins = shuffledOrigins(o.seed, n); // every bot table plays with random, distinct Hero IDs
  let s: GameState = createGame({
    seed: o.seed,
    players: Array.from({ length: n }, (_, i) => ({ name: `Bot ${i + 1}`, isBot: true, origin: origins[i] })),
    config: o.config,
  });
  const bots = Array.from({ length: n }, (_, i) => o.bots(i));
  const max = o.maxSteps ?? 20000;
  let steps = 0;
  let showdowns = 0;
  for (; steps < max; steps++) {
    const pid = whoActs(s);
    if (pid === null) break;
    const action = bots[pid](s, pid);
    const r = apply(s, action);
    s = r.state;
    if (r.events.some((e) => e.type === 'combatStart') && s.combat?.isShowdown) showdowns++;
    if (o.checkEveryStep) checkInvariants(s);
  }
  checkInvariants(s);
  return {
    seed: o.seed,
    winner: s.winner,
    turns: s.turn,
    steps,
    timedOut: s.winner === null,
    finalRanks: s.players.map((p) => p.rank),
    showdowns,
  };
}

export interface SimSummary {
  matches: number;
  finished: number;
  timedOut: number;
  avgTurns: number;
  medianTurns: number;
  maxTurns: number;
  winsBySeat: number[];
  avgShowdowns: number;
}

export function summarize(results: MatchResult[], seats: number): SimSummary {
  const done = results.filter((r) => !r.timedOut);
  const turns = done.map((r) => r.turns).sort((a, b) => a - b);
  const wins = Array.from({ length: seats }, () => 0);
  for (const r of done) wins[r.winner!]++;
  return {
    matches: results.length,
    finished: done.length,
    timedOut: results.length - done.length,
    avgTurns: turns.reduce((t, x) => t + x, 0) / Math.max(1, turns.length),
    medianTurns: turns[Math.floor(turns.length / 2)] ?? 0,
    maxTurns: turns[turns.length - 1] ?? 0,
    winsBySeat: wins,
    avgShowdowns: done.reduce((t, r) => t + r.showdowns, 0) / Math.max(1, done.length),
  };
}
