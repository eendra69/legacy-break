import type { CardDef } from './types';

// Full M3 set. Ids stay stable; art is optional per id (emblem stands in). All names are original to
// Legacy Break / Noblemure City and are checked against bannedNames.ts.

export const CARD_DEFS: CardDef[] = [
  // ---------------- ALARM DECK: supervillains ----------------
  { id: 'v_preman', deck: 'alarm', kind: 'villain', copies: 3, name: 'Redline Gang Thug', text: 'Redline. Bad stuff: lose 1 Rank.', level: 1, treasures: 1, tags: ['redline'], badStuff: { kind: 'loseRank', n: 1 } },
  { id: 'v_penyelundup', deck: 'alarm', kind: 'villain', copies: 2, name: 'Harbor Smuggler', text: 'Bad stuff: lose your footgear.', level: 2, treasures: 1, badStuff: { kind: 'loseSlot', slot: 'feet' } },
  { id: 'v_penembak', deck: 'alarm', kind: 'villain', copies: 2, name: 'Redline Sniper', text: 'Redline. Bad stuff: lose your headgear.', level: 3, treasures: 1, tags: ['redline'], badStuff: { kind: 'loseSlot', slot: 'head' } },
  { id: 'v_drone', deck: 'alarm', kind: 'villain', copies: 2, name: 'HOC Enforcer Drone', text: 'Tech. Bad stuff: lose 1 item.', level: 4, treasures: 2, tags: ['tech'], badStuff: { kind: 'loseItems', n: 1 } },
  { id: 'v_static', deck: 'alarm', kind: 'villain', copies: 2, name: 'Static Queen', text: 'Tech. +3 vs Strike Team. Bad stuff: discard your whole hand.', level: 6, treasures: 2, tags: ['tech'], vsUnit: { unit: 'strike', mod: 3 }, badStuff: { kind: 'discardHand' } },
  { id: 'v_ironclad', deck: 'alarm', kind: 'villain', copies: 2, name: 'Ironclad', text: 'Tech. Bad stuff: lose your suit or armor.', level: 8, treasures: 2, tags: ['tech'], badStuff: { kind: 'loseSlot', slot: 'body' } },
  { id: 'v_null', deck: 'alarm', kind: 'villain', copies: 2, name: 'Dr. Null', text: '+2 vs Support Unit. Bad stuff: lose 2 Ranks.', level: 10, treasures: 3, vsUnit: { unit: 'support', mod: 2 }, badStuff: { kind: 'loseRank', n: 2 } },
  { id: 'v_mesin', deck: 'alarm', kind: 'villain', copies: 1, name: 'HOC Wrecker Mech', text: 'Tech. Bad stuff: lose 3 Ranks.', level: 12, treasures: 3, tags: ['tech'], badStuff: { kind: 'loseRank', n: 3 } },
  { id: 'v_kaiju', deck: 'alarm', kind: 'villain', copies: 1, name: 'Bay Kaiju', text: 'Gives 2 Ranks. Bad stuff: KO.', level: 14, treasures: 4, ranksGranted: 2, badStuff: { kind: 'ko' } },
  { id: 'v_lastri', deck: 'alarm', kind: 'villain', copies: 1, name: 'Madam Lastri, Redline Boss', text: 'Redline. Gives 2 Ranks. Bad stuff: KO.', level: 16, treasures: 4, ranksGranted: 2, tags: ['redline'], badStuff: { kind: 'ko' } },

  // ---------------- ALARM DECK: enhancers, traps, others ----------------
  { id: 'e_bersenjata', deck: 'alarm', kind: 'enhancer', copies: 3, name: 'Heavily Armed', text: 'Villain +5, +1 loot.', enhance: 5, treasureMod: 1 },
  { id: 'e_terluka', deck: 'alarm', kind: 'enhancer', copies: 2, name: 'Badly Wounded', text: 'Villain -5, -1 loot.', enhance: -5, treasureMod: -1 },
  { id: 't_bocor', deck: 'alarm', kind: 'trap', copies: 2, name: 'Identity Leak', text: 'Lose 1 Rank.', trap: { kind: 'loseRank', n: 1 } },
  { id: 't_sabotase', deck: 'alarm', kind: 'trap', copies: 2, name: 'Suit Sabotage', text: 'Lose your suit or armor.', trap: { kind: 'loseSlot', slot: 'body' } },
  { id: 't_emp', deck: 'alarm', kind: 'trap', copies: 2, name: 'EMP Blast', text: 'Lose all equipped hand gadgets.', trap: { kind: 'loseSlot', slot: 'hands' } },
  { id: 'w_bala', deck: 'alarm', kind: 'wandering', copies: 2, name: 'Enemy Backup', text: 'Add 1 villain from your hand to the combat.' },
  { id: 'u_strike', deck: 'alarm', kind: 'unit', copies: 2, name: 'Strike Team', text: '+1 when you fight without help. Clean Sweep: win without help and take 1 extra loot card.', unit: 'strike' },
  { id: 'u_support', deck: 'alarm', kind: 'unit', copies: 2, name: 'Support Unit', text: '+2 when you help or are helped. Supply Line: your hand limit is 7.', unit: 'support' },
  { id: 'p_kuat', deck: 'alarm', kind: 'power', copies: 2, name: 'Super Strength', text: 'Rank 2. +1, +1 more vs Redline.', rank: 2, bonus: 1, vsTagBonus: { tag: 'redline', bonus: 1 } },
  { id: 'p_kilat', deck: 'alarm', kind: 'power', copies: 2, name: 'Lightning Speed', text: 'Rank 1. +1, +1 to escape.', rank: 1, bonus: 1, fleeBonus: 1 },
  { id: 'p_ledakan', deck: 'alarm', kind: 'power', copies: 2, name: 'Energy Blast', text: 'Rank 3. +2, -1 to escape (all-out).', rank: 3, bonus: 2, fleeBonus: -1 },

  // ---------------- M3: more supervillains ----------------
  { id: 'v_vandal', deck: 'alarm', kind: 'villain', copies: 2, name: 'Neon Vandal', text: 'Redline. Bad stuff: lose 1 item.', level: 2, treasures: 1, tags: ['redline'], badStuff: { kind: 'loseItems', n: 1 } },
  { id: 'v_fixer', deck: 'alarm', kind: 'villain', copies: 1, name: 'Night Market Fixer', text: 'Redline. +2 in Downtown. Bad stuff: lose your ally.', level: 3, treasures: 2, tags: ['redline'], districtMod: { district: 'downtown', mod: 2 }, badStuff: { kind: 'loseAlly' } },
  { id: 'v_driver', deck: 'alarm', kind: 'villain', copies: 2, name: 'Redline Getaway Driver', text: 'Redline. Escape rolls -1. Bad stuff: lose your footgear.', level: 5, treasures: 2, tags: ['redline'], fleeMod: -1, badStuff: { kind: 'loseSlot', slot: 'feet' } },
  { id: 'v_hacker', deck: 'alarm', kind: 'villain', copies: 1, name: 'Blackout Hacker', text: 'Tech. Bad stuff: your Secret Identity goes public; you are forced out of costume.', level: 5, treasures: 2, tags: ['tech'], badStuff: { kind: 'forceCivilian' } },
  { id: 'v_brute', deck: 'alarm', kind: 'villain', copies: 2, name: 'Dockyard Brute', text: '+3 in Harbor District. Bad stuff: lose your suit or armor.', level: 7, treasures: 2, districtMod: { district: 'harbor', mod: 3 }, badStuff: { kind: 'loseSlot', slot: 'body' } },
  { id: 'v_cloud', deck: 'alarm', kind: 'villain', copies: 1, name: 'Microdrone Cloud', text: 'Tech. +2 vs Recon Unit. Bad stuff: lose your unit.', level: 7, treasures: 2, tags: ['tech'], vsUnit: { unit: 'recon', mod: 2 }, badStuff: { kind: 'loseUnit' } },
  { id: 'v_magnet', deck: 'alarm', kind: 'villain', copies: 1, name: 'Lodestone', text: 'Tech. Bad stuff: lose every equipped hand gadget.', level: 9, treasures: 3, tags: ['tech'], badStuff: { kind: 'loseSlot', slot: 'hands' } },
  { id: 'v_baron', deck: 'alarm', kind: 'villain', copies: 1, name: 'Rust Baron', text: '+2 in League HQ Ruins. Bad stuff: lose 2 items.', level: 9, treasures: 3, districtMod: { district: 'ruins', mod: 2 }, badStuff: { kind: 'loseItems', n: 2 } },
  { id: 'v_rot', deck: 'alarm', kind: 'villain', copies: 1, name: 'Mother Rot', text: 'Escape rolls -1. Bad stuff: lose 2 Ranks.', level: 11, treasures: 3, fleeMod: -1, badStuff: { kind: 'loseRank', n: 2 } },
  { id: 'v_fault', deck: 'alarm', kind: 'villain', copies: 1, name: 'Faultline', text: 'Bad stuff: lose 3 items.', level: 13, treasures: 3, badStuff: { kind: 'loseItems', n: 3 } },
  { id: 'v_sentinel', deck: 'alarm', kind: 'villain', copies: 1, name: 'HOC Prototype Custodian', text: 'Tech. Gives 2 Ranks. Escape rolls -2. Bad stuff: lose 3 Ranks.', level: 15, treasures: 4, ranksGranted: 2, tags: ['tech'], fleeMod: -2, badStuff: { kind: 'loseRank', n: 3 } },
  { id: 'v_gridlock', deck: 'alarm', kind: 'villain', copies: 1, name: 'Gridlock', text: 'Tech. Gives 2 Ranks. Bad stuff: KO.', level: 17, treasures: 5, ranksGranted: 2, tags: ['tech'], badStuff: { kind: 'ko' } },

  // ---------------- M3: more enhancers, traps, units, powers ----------------
  { id: 'e_live', deck: 'alarm', kind: 'enhancer', copies: 2, name: 'Livestreaming the Fight', text: 'Villain +3, +1 loot.', enhance: 3, treasureMod: 1 },
  { id: 'e_overdrive', deck: 'alarm', kind: 'enhancer', copies: 1, name: 'Overdrive Serum', text: 'Villain +10, +2 loot.', enhance: 10, treasureMod: 2 },
  { id: 'e_rookie', deck: 'alarm', kind: 'enhancer', copies: 1, name: 'First Day on the Job', text: 'Villain -3, -1 loot.', enhance: -3, treasureMod: -1 },
  { id: 't_wipe', deck: 'alarm', kind: 'trap', copies: 1, name: 'Data Wipe', text: 'Discard your whole hand.', trap: { kind: 'discardHand' } },
  { id: 't_pickpocket', deck: 'alarm', kind: 'trap', copies: 1, name: 'Pickpocketed', text: 'Lose 1 item.', trap: { kind: 'loseItems', n: 1 } },
  { id: 't_glue', deck: 'alarm', kind: 'trap', copies: 1, name: 'Glue Trap', text: 'Lose your footgear.', trap: { kind: 'loseSlot', slot: 'feet' } },
  { id: 't_visor', deck: 'alarm', kind: 'trap', copies: 1, name: 'Shattered Visor', text: 'Lose your headgear.', trap: { kind: 'loseSlot', slot: 'head' } },
  { id: 't_unmask', deck: 'alarm', kind: 'trap', copies: 2, name: 'Caught on Camera', text: 'You are forced into your Secret Identity.', trap: { kind: 'forceCivilian' } },
  { id: 't_disband', deck: 'alarm', kind: 'trap', copies: 1, name: 'Unit Disbanded', text: 'Lose your unit.', trap: { kind: 'loseUnit' } },
  { id: 'w_bala2', deck: 'alarm', kind: 'wandering', copies: 1, name: 'Surprise Crossover', text: 'Add 1 villain from your hand to the combat.' },
  { id: 'u_recon', deck: 'alarm', kind: 'unit', copies: 2, name: 'Recon Unit', text: 'Light gear: -1 in combat, +2 to escape. Scout Ahead: when you answer an emergency call, look at 1 more Alarm card and pick which to answer.', unit: 'recon', fleeBonus: 2 },
  { id: 'u_rescue', deck: 'alarm', kind: 'unit', copies: 2, name: 'Rescue Squad', text: '+1, or +3 in a district with Chaos. Calm the Streets: a win lowers Chaos by 2.', unit: 'rescue' },
  { id: 'p_field', deck: 'alarm', kind: 'power', copies: 2, name: 'Force Field', text: 'Rank 1. +1, +1 to escape.', rank: 1, bonus: 1, fleeBonus: 1 },
  { id: 'p_phase', deck: 'alarm', kind: 'power', copies: 1, name: 'Phase Shift', text: 'Rank 2. +1, +2 to escape.', rank: 2, bonus: 1, fleeBonus: 2 },
  { id: 'p_sonic', deck: 'alarm', kind: 'power', copies: 1, name: 'Sonic Scream', text: 'Rank 3. +1, +1 to escape, +2 more vs Tech.', rank: 3, bonus: 1, fleeBonus: 1, vsTagBonus: { tag: 'tech', bonus: 2 } },
  { id: 'p_tk', deck: 'alarm', kind: 'power', copies: 1, name: 'Telekinesis', text: 'Rank 4. +2, +2 to escape.', rank: 4, bonus: 2, fleeBonus: 2 },

  // ---------------- ARSENAL DECK ----------------
  { id: 'a_talia', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Talia "Anvil" Fenie', text: '+3. Cannot be lost to traps, bad stuff or KO. Cannot be sacrificed. +1 more with Super Strength or Force Field.', bonus: 3, immuneLoss: true, noSacrifice: true, powerSynergy: { powers: ['p_kuat', 'p_field'], bonus: 1 } },
  { id: 'a_torque', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Torque', text: '+1, +2 to escape. With Lightning Speed or Phase Shift: +2 more to escape.', bonus: 1, fleeBonus: 2, powerSynergy: { powers: ['p_kilat', 'p_phase'], fleeBonus: 2 } },
  { id: 'a_ghost', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Ghostline', text: '+2, +4 vs Tech. Escapes Tech villains automatically.', bonus: 2, vsTagBonus: { tag: 'tech', bonus: 2 }, autoEscapeTag: 'tech' },
  { id: 'a_relay', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Relay', text: '+1, +2 more with a Drone item equipped. Answering an emergency call: look at the top 2 Alarm cards, take 1, put the other on the bottom.', bonus: 1, withTagBonus: { tag: 'drone', bonus: 2 }, peekAlarm: 2 },
  { id: 'a_undertow', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Undertow', text: '+2, +4 more in a Harbor District combat. +1 when fighting alongside Patch.', bonus: 2, districtBonus: { district: 'harbor', bonus: 4 }, bond: { ally: 'a_patch', bonus: 1 } },
  { id: 'a_patch', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Patch', text: '+1. On a failed escape, ignore an equipment loss or a 1-Rank loss, then discard Patch. +1 when fighting alongside Undertow.', bonus: 1, absorbPenalty: true, bond: { ally: 'a_undertow', bonus: 1 } },
  { id: 'a_keystone', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Keystone', text: '+2. Ignore the strongest villain enhancer (+5 or less; any size with Force Field) in your combat.', bonus: 2, ignoreEnhancerUpTo: 5, powerSynergy: { powers: ['p_field'], ignoreEnhancerUpTo: 99 } },
  { id: 'a_rivet', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Rivet', text: '+1, +3 more with a vehicle equipped. You may equip 1 extra hand gadget.', bonus: 1, withTagBonus: { tag: 'vehicle', bonus: 3 }, extraHandSlot: true },
  { id: 'a_echo9', deck: 'arsenal', kind: 'ally', copies: 1, name: 'ECHO-9', text: '+0. Once per turn: see 1 random card in another player’s hand. When you win a combat, loot +1 card.', bonus: 0, extraLoot: 1, scanHand: true },
  { id: 'a_hale', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Det. Rahman Hale', text: '+1. A trap another player plays on you is cancelled on a roll of 4+. Vox cannot pass you the Media Spotlight.', bonus: 1, cancelTrapOn: 4, blockSpotlightPass: true },
  { id: 'a_vox', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Vox', text: '+1. Once per turn, on your turn: pass the Media Spotlight to a player within 1 Rank of you.', bonus: 1, passSpotlight: true },
  { id: 'a_rook', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Rook', text: '+2. When sacrificed to escape, on a roll of 5+ Rook returns to your hand. +1 more with Super Strength.', bonus: 2, returnOnSacrificeOn: 5, powerSynergy: { powers: ['p_kuat'], bonus: 1 } },
  { id: 'a_kade', deck: 'arsenal', kind: 'ally', copies: 1, name: 'Kade "Turncoat" Voss', text: '+3, +2 more vs Redline. When a combat starts while you hold the Media Spotlight, on a roll of 1-2 Kade walks out.', bonus: 3, vsTagBonus: { tag: 'redline', bonus: 2 }, defectUnderSpotlightOn: 2 },
  { id: 'i_topeng', deck: 'arsenal', kind: 'item', copies: 2, name: 'Tactical Mask', text: 'Head. +1.', slot: 'head', bonus: 1, gold: 300 },
  { id: 'i_helm', deck: 'arsenal', kind: 'item', copies: 2, name: 'Protective Helmet', text: 'Head. +2.', slot: 'head', bonus: 2, gold: 400 },
  { id: 'i_kevlar', deck: 'arsenal', kind: 'item', copies: 2, name: 'Kevlar Suit', text: 'Suit. +2.', slot: 'body', bonus: 2, gold: 400 },
  { id: 'i_exo', deck: 'arsenal', kind: 'item', copies: 1, name: 'Prototype Exo-Armor', text: 'Suit. +2, +1 to escape (jump jets).', slot: 'body', bonus: 2, fleeBonus: 1, gold: 600 },
  { id: 'i_boots', deck: 'arsenal', kind: 'item', copies: 2, name: 'Magnetic Boots', text: 'Feet. +1, +1 to escape.', slot: 'feet', bonus: 1, fleeBonus: 1, gold: 300 },
  { id: 'i_gauntlet', deck: 'arsenal', kind: 'item', copies: 3, name: 'Plasma Gauntlet', text: '1 hand. +2.', slot: 'hand1', bonus: 2, gold: 400 },
  { id: 'i_drone', deck: 'arsenal', kind: 'item', copies: 2, name: 'Companion Drone', text: '1 hand. +1.', slot: 'hand1', bonus: 1, gold: 200, tags: ['drone'] },
  { id: 'i_ion', deck: 'arsenal', kind: 'item', copies: 2, name: 'Ion Rifle', text: '2 hands. +4.', slot: 'hand2', bonus: 4, gold: 600 },
  { id: 'o_flash', deck: 'arsenal', kind: 'oneshot', copies: 3, name: 'Flash Grenade', text: 'One-shot. +3 to either side.', bonus: 3, gold: 200 },
  { id: 'o_stim', deck: 'arsenal', kind: 'oneshot', copies: 3, name: 'Combat Stim', text: 'One-shot. +2 for the heroes.', bonus: 2, gold: 100, heroesOnly: true },
  { id: 'o_asap', deck: 'arsenal', kind: 'oneshot', copies: 2, name: 'Smoke Bomb', text: 'One-shot. Escape every villain automatically.', autoEscape: true, gold: 300 },
  { id: 'l_liputan', deck: 'arsenal', kind: 'levelup', copies: 3, name: 'Heroic Headline', text: 'Gain 1 Rank (not to Rank 10).' },

  // ---------------- M3: more Arsenal ----------------
  { id: 'i_goggles', deck: 'arsenal', kind: 'item', copies: 2, name: 'Night-Vision Goggles', text: 'Head. +1.', slot: 'head', bonus: 1, gold: 200 },
  { id: 'i_stealth', deck: 'arsenal', kind: 'item', copies: 1, name: 'Stealth Suit', text: 'Suit. +1, +2 to escape.', slot: 'body', bonus: 1, fleeBonus: 2, gold: 500 },
  { id: 'i_jet', deck: 'arsenal', kind: 'item', copies: 1, name: 'Rocket Boots', text: 'Feet. +1, +2 to escape.', slot: 'feet', bonus: 1, fleeBonus: 2, gold: 500 },
  { id: 'i_grapple', deck: 'arsenal', kind: 'item', copies: 2, name: 'Grapple Gun', text: '1 hand. +1, +1 to escape.', slot: 'hand1', bonus: 1, fleeBonus: 1, gold: 300 },
  { id: 'i_shield', deck: 'arsenal', kind: 'item', copies: 2, name: 'Riot Shield', text: '1 hand. +3.', slot: 'hand1', bonus: 3, gold: 500 },
  { id: 'i_baton', deck: 'arsenal', kind: 'item', copies: 2, name: 'Shock Baton', text: '1 hand. +1.', slot: 'hand1', bonus: 1, gold: 200 },
  { id: 'i_arc', deck: 'arsenal', kind: 'item', copies: 1, name: 'Arc Cannon', text: '2 hands. +3, +3 more vs Tech.', slot: 'hand2', bonus: 3, vsTagBonus: { tag: 'tech', bonus: 3 }, gold: 600 },
  { id: 'i_comms', deck: 'arsenal', kind: 'item', copies: 2, name: 'Team Comms Earpiece', text: 'No slot. +1.', slot: 'none', bonus: 1, gold: 200 },
  { id: 'i_bike', deck: 'arsenal', kind: 'item', copies: 1, name: 'Hover Bike', text: 'Vehicle. No slot. +1, +2 to escape.', slot: 'none', bonus: 1, fleeBonus: 2, gold: 600, tags: ['vehicle'] },
  { id: 'o_overcharge', deck: 'arsenal', kind: 'oneshot', copies: 2, name: 'Overcharge Cell', text: 'One-shot. +5 to either side.', bonus: 5, gold: 400 },
  { id: 'o_freeze', deck: 'arsenal', kind: 'oneshot', copies: 1, name: 'Freeze Grenade', text: 'One-shot. +4 to either side.', bonus: 4, gold: 300 },
  { id: 'o_medkit', deck: 'arsenal', kind: 'oneshot', copies: 2, name: 'Med-Kit Spray', text: 'One-shot. +3 for the heroes.', bonus: 3, gold: 200, heroesOnly: true },
  { id: 'o_decoy', deck: 'arsenal', kind: 'oneshot', copies: 2, name: 'Decoy Hologram', text: 'One-shot. Escape every villain automatically.', autoEscape: true, gold: 300 },
  { id: 'l_bus', deck: 'arsenal', kind: 'levelup', copies: 2, name: 'Saved the Night Bus', text: 'Gain 1 Rank (not to Rank 10).' },
  { id: 'l_clip', deck: 'arsenal', kind: 'levelup', copies: 2, name: 'Viral Rescue Clip', text: 'Gain 1 Rank (not to Rank 10).' },
  { id: 'l_medal', deck: 'arsenal', kind: 'levelup', copies: 1, name: 'HOC Commendation', text: 'Gain 1 Rank (not to Rank 10).' },

  // ---------------- BOSS (not in a deck) ----------------
  { id: 'b_rift', deck: 'alarm', kind: 'villain', copies: 0, name: 'Colonel Rift', text: 'Final Showdown. Bad stuff: lose 1 Rank.', level: 18, treasures: 0, badStuff: { kind: 'loseRank', n: 1 } },
];

export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries(
  CARD_DEFS.map((c) => [c.id, c]),
);
