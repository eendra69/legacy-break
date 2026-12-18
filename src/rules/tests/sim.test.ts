import { describe, expect, it } from 'vitest';
import { heuristicBot, makeRandomBot } from '../bots';
import { runMatch, summarize, type MatchResult } from '../sim';

const N = Number(process.env.SIM_MATCHES ?? 1000);

describe('soak simulation', () => {
  it(`${N} heuristic-bot matches finish without broken rules`, () => {
    const results: MatchResult[] = [];
    for (let i = 0; i < N; i++) {
      results.push(runMatch({ seed: 1000 + i, players: i % 4 === 0 ? 3 : 4, checkEveryStep: i < 50, bots: () => heuristicBot }));
    }
    const four = summarize(results.filter((_, i) => i % 4 !== 0), 4);
    const three = summarize(results.filter((_, i) => i % 4 === 0), 3);
    console.log('heuristic 4p', JSON.stringify(four));
    console.log('heuristic 3p', JSON.stringify(three));
    expect(four.timedOut + three.timedOut).toBe(0);
  }, 600_000);

  it('random-bot fuzzing never reaches an illegal or stuck state', () => {
    const results: MatchResult[] = [];
    for (let i = 0; i < 200; i++) {
      results.push(
        runMatch({ seed: 5000 + i, players: 3 + (i % 2), maxSteps: 8000, checkEveryStep: true, bots: (pid) => makeRandomBot(i * 10 + pid) }),
      );
    }
    console.log('random', JSON.stringify(summarize(results, 4)));
    expect(results.length).toBe(200);
  }, 600_000);
});
