import { describe, expect, it } from 'vitest';
import { findBannedNames } from '../bannedNames';
import { CARD_DEFS } from '../cards';

describe('content', () => {
  it('uses no names reserved by the other game', () => {
    const hits = CARD_DEFS.flatMap((c) => findBannedNames(`${c.name} ${c.text}`).map((n) => `${c.id}: ${n}`));
    expect(hits).toEqual([]);
  });

  it('matches whole words only', () => {
    expect(findBannedNames('Kota Halcyon')).toEqual(['Halcyon']);
    expect(findBannedNames('lampu sirene dan eksperimen')).toEqual([]);
  });

  it('has unique ids and sane numbers', () => {
    expect(new Set(CARD_DEFS.map((c) => c.id)).size).toBe(CARD_DEFS.length);
    for (const c of CARD_DEFS) {
      if (c.kind === 'villain') expect(c.level! > 0 && c.badStuff !== undefined).toBe(true);
      if (c.kind === 'item') expect(c.slot !== undefined && (c.gold ?? 0) > 0).toBe(true);
      if (c.kind === 'power') expect(c.rank! >= 1 && c.rank! <= 4).toBe(true);
    }
  });
});
