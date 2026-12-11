import { CARDS_BY_ID } from './catalog.js';

/**
 * Expand a map of { cardId: count } into a 30-card array of IDs and validate legality.
 */
export function buildDeckList(spec) {
  const cards = [];
  for (const [idStr, count] of Object.entries(spec)) {
    const id = Number(idStr);
    if (!CARDS_BY_ID[id]) {
      throw new Error(`Invalid card ID #${id} in deck spec`);
    }
    if (count < 1 || count > 3) {
      throw new Error(`Illegal copy count (${count}) for card #${id} (max 3)`);
    }
    for (let i = 0; i < count; i++) cards.push(id);
  }
  if (cards.length !== 30) {
    throw new Error(`Deck must have exactly 30 cards, got ${cards.length}`);
  }
  return cards;
}

export function modifyDeckSpec(baseSpec, changes) {
  const next = { ...baseSpec };
  for (const [idStr, delta] of Object.entries(changes)) {
    const cur = next[idStr] ?? 0;
    const updated = cur + delta;
    if (updated <= 0) delete next[idStr];
    else next[idStr] = updated;
  }
  return next;
}

// =============================================================================
// User's Current Deck: U06 Paladin « Apex-HP Anti-Mage » (from documentation/decklist.md)
// =============================================================================
export const PLAYER_DECK_SPEC = {
  2: 3,   // 1 MP 1/2 Taunt
  3: 3,   // 1 MP 1/1 Divine Shield
  52: 3,  // 2 MP 1/1 Charge, Battlecry: +1/+1 per 1-attack ally
  110: 3, // 2 MP 2/1 Charge, Divine Shield
  12: 3,  // 3 MP 3/1 Charge, Divine Shield
  60: 2,  // 3 MP 2/3 After Hero Power: deal 1 to all enemies
  105: 2, // 3 MP 2/2 Stealth, Deathrattle: Summon 2 #71 minions
  87: 3,  // 4 MP 4/4 Stealth, Charge
  17: 2,  // 5 MP 2/2 Battlecry: Deal 2 to all enemy minions
  89: 2,  // 5 MP 6/5 Stealth
  25: 2,  // 6 MP 6/3 Charge, Divine Shield
  57: 2,  // 7 MP 5/5 Battlecry: Deal 6 to opponent hero
};

export const PLAYER_DECK = {
  name: 'Paladin « Apex-HP Anti-Mage » (U06 Actuel)',
  archetype: 'Tempo Stealth-Burn',
  heroClass: 'Paladin',
  talent: 'ExtraCrystal',
  spec: PLAYER_DECK_SPEC,
  cards: buildDeckList(PLAYER_DECK_SPEC),
};

export const P19_PALADIN_SPEC = {
  2: 3, 3: 3, 5: 2, 52: 3, 110: 3, 12: 3, 60: 2, 87: 3, 17: 2, 24: 2, 25: 2, 57: 2,
};

export const LEGACY_PALADIN_SPEC = {
  3: 3, 5: 3, 110: 3, 63: 2, 12: 3, 67: 2, 16: 3, 19: 2, 111: 2, 24: 3, 25: 3, 70: 1,
};

// =============================================================================
// Diverse Opponent Meta Archetypes (Aggro, Contrôle, Midrange, Burn, Tempo, Mirror)
// =============================================================================
export const OPPONENT_DECKS = [
  {
    name: 'Aggro Rogue (Charge / Stealth)',
    archetype: 'Aggro',
    heroClass: 'Rogue',
    talent: 'SpawnMinion',
    cards: buildDeckList({
      4: 3,   // 1 MP 1/1 Charge
      71: 3,  // 1 MP 1/1 DR 2 face
      110: 3, // 2 MP 2/1 Charge DS
      44: 3,  // 2 MP 4/3 BC -3 own HP
      88: 3,  // 2 MP 2/2 Stealth
      12: 3,  // 3 MP 3/1 Charge DS
      15: 3,  // 3 MP 3/2 BC 2 face
      84: 3,  // 3 MP 2/2 BC Stealth +2/+2
      90: 3,  // 3 MP 2/3 Stealth Charge
      87: 3,  // 4 MP 4/4 Stealth Charge
    }),
  },
  {
    name: 'Mage Restorer (Tempo-AoE & Soin)',
    archetype: 'Mage Restorer Tempo',
    heroClass: 'Mage',
    talent: 'Restorer',
    cards: buildDeckList({
      3: 3,   // 1 MP 1/1 DS
      5: 3,   // 2 MP 2/2 DS
      110: 2, // 2 MP 2/1 Charge DS
      14: 3,  // 3 MP 2/2 BC +4 HP
      60: 3,  // 3 MP 2/3 HP AoE 1 (clears shields + triggers Restorer!)
      61: 3,  // 3 MP 3/2 HP Leech 2
      106: 2, // 3 MP 3/3 Refresh HP (double AoE + 6 pings + 2 heal!)
      17: 3,  // 5 MP 2/2 BC AoE 2
      39: 2,  // 6 MP 6/6 BC AoE 1
      69: 2,  // 6 MP 5/6 DR +5 HP
      62: 2,  // 7 MP 5/5 HP AoE 2
      93: 2,  // 7 MP 4/5 EOT AoE 1
    }),
  },
  {
    name: 'Mage Restorer (AoE / Soin / HP)',
    archetype: 'Mage Restorer',
    heroClass: 'Mage',
    talent: 'Restorer',
    cards: buildDeckList({
      2: 2,   // 1 MP 1/2 Taunt
      50: 2,  // 2 MP 0/7 Doomsayer
      63: 2,  // 2 MP 2/1 DR Draw
      14: 3,  // 3 MP 2/2 BC +4 HP
      60: 3,  // 3 MP 2/3 HP AoE 1 (strips all Divine Shields + Restorer heal!)
      61: 2,  // 3 MP 3/2 HP Leech 2
      106: 2, // 3 MP 3/3 Refresh HP
      17: 3,  // 5 MP 2/2 BC AoE 2
      39: 2,  // 6 MP 6/6 BC AoE 1 all
      68: 2,  // 6 MP 4/4 Taunt DR AoE 2
      69: 3,  // 6 MP 5/6 DR +5 HP
      62: 2,  // 7 MP 5/5 HP AoE 2
      93: 1,  // 7 MP 4/5 EOT AoE 1
      103: 1, // 10 MP 2/2 Taunt BC +12 HP
    }),
  },
  {
    name: 'Mage Restorer (Heal-Scale & Clears)',
    archetype: 'Mage Heal-Scale',
    heroClass: 'Mage',
    talent: 'Restorer',
    cards: buildDeckList({
      107: 2, // 2 MP 1/1 Charge Heal +1/+1
      63: 2,  // 2 MP 2/1 DR Draw
      14: 3,  // 3 MP 2/2 BC +4 HP
      60: 3,  // 3 MP 2/3 HP AoE 1
      61: 2,  // 3 MP 3/2 HP Leech 2
      108: 3, // 3 MP 3/2 Heal +2/+2
      106: 2, // 3 MP 3/3 Refresh HP
      51: 3,  // 4 MP 1/4 Taunt Heal +1/+1
      17: 3,  // 5 MP 2/2 BC AoE 2
      39: 2,  // 6 MP 6/6 BC AoE 1
      69: 2,  // 6 MP 5/6 DR +5 HP
      62: 2,  // 7 MP 5/5 HP AoE 2
      103: 1, // 10 MP 2/2 Taunt BC +12 HP
    }),
  },
  {
    name: 'Contrôle Mage (AoE / Removal)',
    archetype: 'Contrôle',
    heroClass: 'Mage',
    talent: 'LifeBoost',
    cards: buildDeckList({
      2: 2,   // 1 MP 1/2 Taunt
      50: 2,  // 2 MP 0/7 Start destroy all
      63: 2,  // 2 MP 2/1 DR Draw
      14: 3,  // 3 MP 2/2 BC +4 HP
      60: 2,  // 3 MP 2/3 HP AoE 1
      16: 2,  // 4 MP 4/2 Taunt DS
      111: 2, // 4 MP 2/4 Taunt DS
      17: 3,  // 5 MP 2/2 BC 2 AoE
      41: 2,  // 5 MP 2/3 BC Destroy random enemy
      65: 2,  // 5 MP 2/6 Taunt DR Destroy enemy
      39: 2,  // 6 MP 6/6 BC 1 AoE all
      69: 2,  // 6 MP 5/6 DR +5 HP
      62: 2,  // 7 MP 5/5 HP AoE 2
      54: 1,  // 8 MP 2/2 BC Destroy enemies (-2 HP each)
      33: 1,  // 10 MP 1/1 BC Destroy all
    }),
  },
  {
    name: 'Midrange Warrior (Taunt & AoE)',
    archetype: 'Midrange',
    heroClass: 'Warrior',
    talent: 'ShieldProtection',
    cards: buildDeckList({
      2: 3,   // 1 MP 1/2 Taunt
      7: 2,   // 2 MP 2/2 Taunt
      63: 2,  // 2 MP 2/1 DR Draw
      13: 2,  // 3 MP 3/3 Taunt
      55: 3,  // 3 MP 1/1 BC Taunts +2/+2
      60: 2,  // 3 MP 2/3 HP AoE 1 (strips Divine Shields!)
      16: 2,  // 4 MP 4/2 Taunt DS
      111: 2, // 4 MP 2/4 Taunt DS
      17: 2,  // 5 MP 2/2 BC 2 AoE
      49: 2,  // 5 MP 3/4 Start spawn 2/2 Taunt
      65: 2,  // 5 MP 2/6 Taunt DR Destroy enemy
      39: 2,  // 6 MP 6/6 BC 1 AoE all
      112: 2, // 7 MP 5/7 Taunt DS
      29: 2,  // 8 MP 8/8 Taunt
    }),
  },
  {
    name: 'Drain Warlock (Soin / AoE / Burn)',
    archetype: 'Contrôle / Burn',
    heroClass: 'Warlock',
    talent: 'Restorer',
    cards: buildDeckList({
      2: 2,   // 1 MP 1/2 Taunt
      9: 3,   // 2 MP 2/2 BC Leech 1
      107: 2, // 2 MP 1/1 Charge Heal +1/+1
      14: 2,  // 3 MP 2/2 BC +4 HP
      60: 3,  // 3 MP 2/3 HP AoE 1 (strips Divine Shields!)
      61: 3,  // 3 MP 3/2 HP Leech 2
      108: 3, // 3 MP 3/2 Heal +2/+2
      106: 2, // 3 MP 3/3 Refresh HP
      20: 2,  // 4 MP 3/3 BC Leech 2
      51: 2,  // 4 MP 1/4 Taunt Heal +1/+1
      17: 2,  // 5 MP 2/2 BC 2 AoE
      69: 2,  // 6 MP 5/6 DR +5 HP
      57: 2,  // 7 MP 5/5 BC 6 face
    }),
  },
  {
    name: 'Tempo DemonHunter (Board & Reach)',
    archetype: 'Midrange / Tempo',
    heroClass: 'DemonHunter',
    talent: 'ExtraCrystal',
    cards: buildDeckList({
      3: 2,   // 1 MP 1/1 DS
      4: 2,   // 1 MP 1/1 Charge
      5: 3,   // 2 MP 2/2 DS
      110: 3, // 2 MP 2/1 Charge DS
      59: 2,  // 2 MP 2/1 BC +1/+1
      12: 3,  // 3 MP 3/1 Charge DS
      67: 2,  // 3 MP 3/2 DR +1/+1
      40: 2,  // 4 MP 2/3 Charge Kill +1/+2
      56: 2,  // 4 MP 2/3 Taunt Spawn 2/1 Charge
      66: 2,  // 4 MP 3/1 Charge DR 2/1 Charge
      17: 2,  // 5 MP 2/2 BC 2 AoE
      25: 2,  // 6 MP 6/3 Charge DS
      70: 1,  // 6 MP 3/2 Destroy Taunts
      57: 2,  // 7 MP 5/5 BC 6 face
    }),
  },
  {
    name: 'Paladin Mirror (Bouclier Divin)',
    archetype: 'Mirror',
    heroClass: 'Paladin',
    talent: 'ExtraCrystal',
    cards: buildDeckList(PLAYER_DECK_SPEC),
  },
];

// =============================================================================
// Candidate Variants for A/B Deck Optimization Experiments (relative to U06)
// =============================================================================
export const AB_VARIANTS = [
  {
    name: 'V1: Ancien P19 (+2 #24 +2 #5 / -2 #105 -2 #89)',
    description: 'Compare U06 contre la précédente liste P19 avec #24 et #5',
    heroClass: 'Paladin',
    talent: 'ExtraCrystal',
    cards: buildDeckList(P19_PALADIN_SPEC),
  },
  {
    name: 'V2: U06 Anti-Heal (+2 #109 / -2 #60)',
    description: 'Remplace 2x #60 par 2x #109 (Stealth grossit à chaque soin adverse)',
    heroClass: 'Paladin',
    talent: 'ExtraCrystal',
    cards: buildDeckList(modifyDeckSpec(PLAYER_DECK_SPEC, { 60: -2, 109: 2 })),
  },
  {
    name: 'V3: U06 +Pioche (+2 #63 / -1 #52 -1 #2)',
    description: 'Ajoute 2x #63 (pioche) en retirant 1x #52 et 1x #2',
    heroClass: 'Paladin',
    talent: 'ExtraCrystal',
    cards: buildDeckList(modifyDeckSpec(PLAYER_DECK_SPEC, { 52: -1, 2: -1, 63: 2 })),
  },
];
