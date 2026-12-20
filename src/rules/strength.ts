import { def, fighterStrength, strongestRivalPower } from './engine';
import type { GameState } from './types';

export interface StrengthPart {
  label: string;
  value: number;
}

/**
 * Where a player's strength comes from, for display. The parts always add up to `fighterStrength`:
 * what cards add only in certain fights is listed as "This fight".
 */
export function strengthParts(s: GameState, pid: number): { total: number; parts: StrengthPart[] } {
  const p = s.players[pid];
  const total = fighterStrength(s, pid);
  const calm = s.combat ? fighterStrength({ ...s, combat: null }, pid) : total;
  const gear = p.items.filter((i) => i.equipped).reduce((t, i) => t + (def(s, i.uid).bonus ?? 0), 0);
  const powers = p.powers.map((u) => {
    const d = def(s, u);
    return { label: d.name, value: (d.bonus ?? 0) + (d.absorbPower ? strongestRivalPower(s, pid) : 0) };
  });
  const side = p.side === 'hero' ? 1 : -1;
  // what is left outside a fight comes from the ally, their gear and power synergies included
  const ally = calm - p.rank - side - gear - powers.reduce((t, x) => t + x.value, 0);
  const parts: StrengthPart[] = [
    { label: 'Rank', value: p.rank },
    { label: side > 0 ? 'Hero Mode' : 'Secret Identity', value: side },
    { label: 'Gear', value: gear },
    ...powers,
    { label: p.ally !== null ? def(s, p.ally).name : 'Other', value: ally },
    { label: 'This fight', value: total - calm },
  ];
  return { total, parts: parts.filter((x) => x.value !== 0) };
}
