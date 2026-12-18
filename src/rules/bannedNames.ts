// Names from the project owner's Halcyon game. Legacy Break shares its
// universe (prologue "Neon Vigil": Augustus Kane becomes Colonel Rift), but
// these names live only in lore documents. None may appear in card names,
// rules text, playable characters, districts or factions. Checked by
// src/rules/tests/content.test.ts whenever card data changes.
export const BANNED_NAMES: string[] = [
  // city
  'Halcyon',
  // heroes and teams
  'Paragon', 'Nocturne', 'Valkyr', 'Willforge', 'Blitz', 'Talon', 'Mimic', 'Fletch', 'Tidelord',
  'Solara', 'Aerialist', 'Circuit', 'Siren', 'Mirage',
  'Aegis League', 'Ascendants', 'Night Owls', 'Occult Circle',
  // hero card titles
  'Off-Duty Vance', 'Beacon of Resolve', 'Steel Bulwark', 'Elias Crane', 'Night Sentinel', 'Wingblade',
  'Cord of Candor', 'Gauntlets of Triumph', 'Shape Hardlight', 'Forge Oath', 'Theo Marsh',
  'Velocity Unbound', 'Sky Sentinel', 'Wheel of Rebirth', 'Jon Orr', 'True Form', 'Rafe Quill',
  'Jade Bowman', 'Warden of the Deep', 'King Beneath the Waves', 'Starflares', 'Supernova Rage',
  'Highwire Avenger', 'Datakinesis', 'Sonic Arm Cannon', 'Siren Cry', 'Shattering Scream',
  'Backward Summons', 'Forbidden Tomes',
  // starters and support
  'Vigil Patrol', 'Patrol Officer', 'Patrol Striker', 'Grid Operator', 'Spark Rookie',
  // masterminds and groups
  'Mister Rictus', 'Commander Rime', 'Augustus Kane', 'Hexmother', 'Ysolde', 'Kessler Vane',
  'Low City Underworld', 'Frostline', 'Cabal of Ruin', 'Feral Hexling', 'Blades for Hire',
  'Malice Corp', 'Dread Quintet', 'Sunbane Squad',
  // villains
  'Hexie', 'Dr. Toxin', 'Mind Leech', 'Argent Wing', 'Colossa', 'Relic',
  'Felina', 'Ashfall', 'Kopesh', 'Inkskin',
  'Gadgeteer', 'Mastodon', 'Glimmer', 'Cortex', 'Dr. Glare',
  'Looking-Glass', 'Gilded Skater', 'Stormcaller', 'Scorcher',
  'Coinflip', 'Ebon Visage', 'Tally', 'The Gentleman', 'Breaker',
  'Abyss Raider', 'Pounce', 'Bog Revenant', 'Simian Overmind', 'Inverso',
  'Blankslate', 'Empress Vexa', 'Shardheart', 'Warlord Gorm', 'Purger', 'Chrome Paragon',
  // henchmen and specials
  'Loyal Goon', 'Swarm Trooper', 'Hunter Unit', 'Cult Virologist', 'Crack the Biovault',
  // NPCs
  'Ace Reporter', 'Flight Lieutenant', 'Gadget Engineer', 'Evening Anchor', 'Kestrel', 'Mako',
];

/** Returns the banned names that appear (case-insensitive, whole word) in text. */
export function findBannedNames(text: string): string[] {
  return BANNED_NAMES.filter((name) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^\\p{L}])${escaped}($|[^\\p{L}])`, 'iu').test(text);
  });
}
