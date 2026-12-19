import { describe, expect, it } from 'vitest';
import { CARD_DEFS } from '../cards';
import { villainText } from '../../view/cardArt';

describe('villain card text', () => {
  it('splits into faction, ability and bad stuff without losing a word', () => {
    for (const d of CARD_DEFS.filter((c) => c.kind === 'villain')) {
      const { tag, ability, bad } = villainText(d.text);
      expect(bad, d.name).not.toBe('');
      expect([tag && `${tag}.`, ability, `Bad stuff: ${bad}`].filter(Boolean).join(' ')).toBe(d.text);
      expect(tag.toLowerCase(), d.name).toBe(d.tags?.[0] ?? '');
    }
  });
});
