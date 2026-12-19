import { DISTRICT_INFO, def, districtChaos } from '../rules/engine';
import type { Action, GameState } from '../rules/types';

/** Short label for an action, written from the acting player's view. */
export function actionLabel(s: GameState, a: Action): string {
  const name = (pid: number) => (pid === a.p ? 'yourself' : s.players[pid].name);
  const card = (uid: number) => def(s, uid).name;
  switch (a.t) {
    case 'playItem':
      return 'Put on the table';
    case 'unequip':
      return `Put away ${card(a.uid)}`;
    case 'drop':
      return `Give up ${card(a.uid)}`;
    case 'trade':
      return 'Offer the trade';
    case 'answerTrade':
      return a.accept ? 'Accept' : 'Refuse';
    case 'equip':
      return `Equip ${card(a.uid)}`;
    case 'playUnit':
      return a.replace === undefined ? 'Join this unit' : `Join, and leave ${card(a.replace)}`;
    case 'playTeamUp':
      return 'Form a Team-Up';
    case 'playPower':
      return 'Activate power';
    case 'playAlly':
      return 'Recruit ally';
    case 'flipSide':
      return s.players[a.p].side === 'hero' ? 'Secret Identity' : 'Hero Mode';
    case 'sell': {
      const gold = a.uids.reduce((t, u) => t + (def(s, u).gold ?? 0), 0);
      return `Sell ${a.uids.length} item${a.uids.length === 1 ? '' : 's'} (${gold} gold) → +1 Rank`;
    }
    case 'levelUp':
      if (def(s, a.uid).stealRank) return `Steal a Rank from ${s.players[a.target].name}`;
      if (a.fetch !== undefined) return `Raise your Rank, take ${card(a.fetch)}`;
      return `Raise ${a.target === a.p ? 'your' : `${s.players[a.target].name}'s`} Rank`;
    case 'trap':
      return `Trap ${name(a.target)}`;
    case 'kick': {
      if (!a.district) return 'FINAL SHOWDOWN: face Colonel Rift';
      const chaos = districtChaos(s, a.district);
      return `${DISTRICT_INFO[a.district].name}${chaos ? ` · chaos ${chaos}` : ''}`;
    }
    case 'fightFromHand':
      return 'Fight this villain';
    case 'loot':
      return 'Search the area (take 1 Alarm)';
    case 'oneshot':
      return a.side === 'heroes' ? 'Help the heroes' : 'Boost the villains';
    case 'enhance':
      return s.combat && s.combat.villains.length > 1 ? `Play on ${card(s.combat.villains[a.villainIdx].uid)}` : 'Play on the villain';
    case 'wandering':
      return `Call ${card(a.villainUid)} into the combat`;
    case 'askHelp':
      return `${s.players[a.target].name} · reward ${a.share}`;
    case 'answerHelp':
      return a.accept ? 'Help' : 'Refuse';
    case 'pass':
      return 'Continue';
    case 'flee':
      if (a.villain !== undefined) return `Roll to escape ${card(s.combat!.villains[a.villain].uid)}`;
      if (a.method === 'roll') return 'Roll the Action Die to escape';
      if (a.method === 'sacrifice') return `Sacrifice ${card(s.players[a.p].ally!)}${a.saveHelper ? `, save ${s.players[s.combat!.helper!].name} too` : ''}`;
      return `Use ${card(a.uid!)}`;
    case 'peekPick':
      return `Answer: ${card(a.uid)}`;
    case 'scan':
      return `${card(a.uid)}: ${s.players[a.target].name}`;
    case 'passSpotlight':
      return `${card(s.players[a.p].ally!)}: pass the Spotlight to ${s.players[a.target].name}`;
    case 'lootPick':
      return `Take ${card(a.uid)}`;
    case 'giveAway':
      return s.charity && s.charity.recipients.length ? `Give away ${card(a.uid)}` : `Discard ${card(a.uid)}`;
    case 'endTurn':
      return 'End turn';
  }
}

/** The hand card an action is played from, if any (drives the hand card menu). */
export function actionHandCard(s: GameState, a: Action): number | null {
  const hand = s.players[a.p].hand;
  switch (a.t) {
    case 'playItem':
    case 'playUnit':
    case 'playTeamUp':
    case 'playPower':
    case 'playAlly':
    case 'levelUp':
    case 'trap':
    case 'fightFromHand':
    case 'oneshot':
    case 'enhance':
    case 'wandering':
    case 'giveAway':
      return hand.includes(a.uid) ? a.uid : null;
    case 'flee':
      return a.method === 'bomb' ? a.uid! : null;
    default:
      return null;
  }
}
