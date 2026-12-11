export const MAX_BOARD_SIZE = 7;
export const MAX_HAND_SIZE = 8;
export const HERO_POWER_COST = 2;

export const MECHANIC_GLOSSARY = {
  taunt: "Provocation : doit être attaquée en premier.",
  stealth: "Camouflage : impossible à cibler tant qu'elle n'attaque pas.",
  charge: "Charge : peut attaquer dès le tour où elle est posée.",
  divine_shield: "Bouclier divin : absorbe intégralement la première source de dégâts.",
  cannot_attack: "Ne peut pas attaquer : reste en défense ou sert de support.",
  battlecry: "Cri de guerre : effet déclenché à la pose.",
  deathrattle: "Râle d'agonie : effet déclenché à la destruction.",
  confused: "Confus : créature volée à l'adversaire pour 1 tour.",
};

export const HERO_POWER_SPECS = Object.freeze({
  warrior: Object.freeze({
    key: "warrior",
    style: "control",
    spawns: 1,
    spawnAtk: 1,
    spawnHp: 2,
    spawnTaunt: true,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  priest: Object.freeze({
    key: "priest",
    style: "tempo",
    spawns: 0,
    spawnAtk: 0,
    spawnHp: 0,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 2,
    buffsRandomAllyHp: 1,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: true,
  }),
  hunter: Object.freeze({
    key: "hunter",
    style: "tempo",
    spawns: 0,
    spawnAtk: 0,
    spawnHp: 0,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 1,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  warlock: Object.freeze({
    key: "warlock",
    style: "aggro",
    spawns: 0,
    spawnAtk: 0,
    spawnHp: 0,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 2,
    healsOwnHero: 2,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  demonhunter: Object.freeze({
    key: "demonhunter",
    style: "aggro",
    spawns: 0,
    spawnAtk: 0,
    spawnHp: 0,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 1,
    singleMinionDmg: 2,
    emptyBoardHeroDmg: 3,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  rogue: Object.freeze({
    key: "rogue",
    style: "aggro",
    spawns: 1,
    spawnAtk: 2,
    spawnHp: 1,
    spawnTaunt: false,
    spawnCharge: true,
    spawnStealth: true,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  paladin: Object.freeze({
    key: "paladin",
    style: "synergy",
    spawns: 1,
    spawnAtk: 1,
    spawnHp: 1,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: true,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  shaman: Object.freeze({
    key: "shaman",
    style: "aggro",
    spawns: 1,
    spawnAtk: 0,
    spawnHp: 1,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 2,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  druid: Object.freeze({
    key: "druid",
    style: "synergy",
    spawns: 1,
    spawnAtk: 1,
    spawnHp: 1,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 2,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
  mage: Object.freeze({
    key: "mage",
    style: "tempo",
    spawns: 0,
    spawnAtk: 0,
    spawnHp: 0,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 3,
    hasRandomness: true,
  }),
  generic: Object.freeze({
    key: "generic",
    style: "tempo",
    spawns: 0,
    spawnAtk: 0,
    spawnHp: 0,
    spawnTaunt: false,
    spawnCharge: false,
    spawnStealth: false,
    spawnDivineShield: false,
    spawnEotHeroDmg: 0,
    faceDamage: 0,
    healsOwnHero: 0,
    drawsCard: 0,
    buffsRandomAllyAtk: 0,
    buffsRandomAllyHp: 0,
    edgeMinionDmg: 0,
    singleMinionDmg: 0,
    emptyBoardHeroDmg: 0,
    randomEnemyDamage: 0,
    hasRandomness: false,
  }),
});

export function getHeroPowerSpec(heroClass) {
  const norm = String(heroClass ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s_-]+/g, "");

  if (norm === "demonhunter" || norm.includes("demonhunter") || norm.includes("chasseurdedemons")) {
    return HERO_POWER_SPECS.demonhunter;
  }
  if (norm.includes("warlock") || norm.includes("demoniste")) return HERO_POWER_SPECS.warlock;
  if (norm.includes("hunter") || norm.includes("chasseur")) return HERO_POWER_SPECS.hunter;
  if (norm.includes("warrior") || norm.includes("guerrier")) return HERO_POWER_SPECS.warrior;
  if (norm.includes("priest") || norm.includes("pretre")) return HERO_POWER_SPECS.priest;
  if (norm.includes("rogue") || norm.includes("voleur")) return HERO_POWER_SPECS.rogue;
  if (norm.includes("paladin")) return HERO_POWER_SPECS.paladin;
  if (norm.includes("shaman") || norm.includes("chaman")) return HERO_POWER_SPECS.shaman;
  if (norm.includes("druid") || norm.includes("druide")) return HERO_POWER_SPECS.druid;
  if (norm.includes("mage") || norm.includes("sorc")) return HERO_POWER_SPECS.mage;
  return HERO_POWER_SPECS.generic;
}

const EMPTY_TALENT = Object.freeze({
  key: "none",
  healOnHeroPower: 0,
  healOnPlayTaunt: 0,
});

export function getTalentSpec(initialTalent) {
  const norm = String(initialTalent ?? "")
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  if (norm === "restorer") {
    return Object.freeze({ key: "restorer", healOnHeroPower: 1, healOnPlayTaunt: 0 });
  }
  if (norm === "shieldprotection") {
    return Object.freeze({ key: "shieldprotection", healOnHeroPower: 0, healOnPlayTaunt: 1 });
  }
  return EMPTY_TALENT;
}

export function canMinionAttack(card, fx) {
  if (!card) return false;
  if (String(card.state ?? "").toUpperCase() !== "IDLE") return false;
  if ((Number(card.atk) || 0) <= 0) return false;
  const flags = fx ? fx.flags : parseCardMechanics(card.mechanics).flags;
  return !flags.cannotAttack;
}

export function resolveCombat(attacker, target, attackerFx, targetFx) {
  const attackerFlags = attackerFx ? attackerFx.flags : parseCardMechanics(attacker?.mechanics).flags;
  const targetFlags = targetFx ? targetFx.flags : parseCardMechanics(target?.mechanics).flags;
  const rawAtk = Math.max(0, Number(attacker?.atk) || 0);
  const rawCounter = Math.max(0, Number(target?.atk) || 0);
  const targetHp = Math.max(0, Number(target?.hp) || 0);
  const attackerHp = Math.max(0, Number(attacker?.hp) || 0);

  const popsTargetShield = targetFlags.hasDivineShield && rawAtk > 0;
  const attackerShieldAbsorbs = attackerFlags.hasDivineShield && rawCounter > 0;
  const damageToTarget = popsTargetShield ? 0 : rawAtk;
  const damageToAttacker = attackerShieldAbsorbs ? 0 : rawCounter;

  return {
    rawAtk,
    rawCounter,
    popsTargetShield,
    attackerShieldAbsorbs,
    damageToTarget,
    damageToAttacker,
    targetDies: !popsTargetShield && damageToTarget >= targetHp,
    attackerDies: !attackerShieldAbsorbs && damageToAttacker >= attackerHp,
    overkill: !popsTargetShield && damageToTarget >= targetHp ? Math.max(0, damageToTarget - targetHp) : 0,
  };
}

const MECHANIC_DICTIONARY = [
  { match: /^taunt\b/i, key: "taunt", label: "Taunt" },
  { match: /^stealth\b/i, key: "stealth", label: "Stealth" },
  { match: /^charge\b/i, key: "charge", label: "Charge" },
  { match: /^divine\s+shield\b/i, key: "divine_shield", label: "Divine Shield" },
  { match: /^cannot\s+attack\b/i, key: "cannot_attack", label: "Cannot attack" },
  { match: /^battlecry\b/i, key: "battlecry", label: "Battlecry" },
  { match: /^deathrattle\b/i, key: "deathrattle", label: "Deathrattle" },
  { match: /^confused\b/i, key: "confused", label: "Confused" },
];

const MAX_MECHANIC_CACHE_SIZE = 512;
const parsedMechanicsCache = new Map();
const cardEffectsCache = new Map();

const EMPTY_FLAGS = Object.freeze({
  hasTaunt: false,
  hasStealth: false,
  hasCharge: false,
  hasDivineShield: false,
  cannotAttack: false,
  hasBattlecry: false,
  hasDeathrattle: false,
  hasConfused: false,
});

const EMPTY_PARSED = Object.freeze({
  flags: EMPTY_FLAGS,
  items: Object.freeze([]),
});

function getMechanicsCacheKey(mechanics) {
  if (!Array.isArray(mechanics) || mechanics.length === 0) return "";
  let key = "";
  for (let i = 0; i < mechanics.length; i += 1) {
    const raw = mechanics[i];
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (trimmed.length > 0) {
        key = key ? `${key}\0${trimmed}` : trimmed;
      }
    }
  }
  return key;
}

export function parseCardMechanics(mechanics) {
  const cacheKey = getMechanicsCacheKey(mechanics);
  if (!cacheKey) return EMPTY_PARSED;

  const cached = parsedMechanicsCache.get(cacheKey);
  if (cached) return cached;

  const list = mechanics;
  const flags = {
    hasTaunt: false,
    hasStealth: false,
    hasCharge: false,
    hasDivineShield: false,
    cannotAttack: false,
    hasBattlecry: false,
    hasDeathrattle: false,
    hasConfused: false,
  };

  const items = list
    .filter((raw) => typeof raw === "string" && raw.trim().length > 0)
    .map((raw) => {
      const trimmed = raw.trim();
      for (const entry of MECHANIC_DICTIONARY) {
        if (entry.match.test(trimmed)) {
          if (entry.key === "taunt") flags.hasTaunt = true;
          if (entry.key === "stealth") flags.hasStealth = true;
          if (entry.key === "charge") flags.hasCharge = true;
          if (entry.key === "divine_shield") flags.hasDivineShield = true;
          if (entry.key === "cannot_attack") flags.cannotAttack = true;
          if (entry.key === "battlecry") flags.hasBattlecry = true;
          if (entry.key === "deathrattle") flags.hasDeathrattle = true;
          if (entry.key === "confused") flags.hasConfused = true;

          const remainder = trimmed
            .replace(entry.match, "")
            .replace(/^\s*[:\-–—]\s*/, "")
            .trim();

          return Object.freeze({
            key: entry.key,
            label: entry.label,
            detail: remainder,
          });
        }
      }

      return Object.freeze({
        key: "generic",
        label: null,
        detail: trimmed,
      });
    });

  const result = Object.freeze({
    flags: Object.freeze(flags),
    items: Object.freeze(items),
  });

  if (parsedMechanicsCache.size >= MAX_MECHANIC_CACHE_SIZE) {
    parsedMechanicsCache.clear();
  }
  parsedMechanicsCache.set(cacheKey, result);
  return result;
}

/**
 * Extrait les propriétés tactiques et synergies exactes des 112 cartes Magix.
 */
export function extractCardEffects(card) {
  const rawList = Array.isArray(card?.mechanics) ? card.mechanics : [];
  const cacheKey = getMechanicsCacheKey(rawList);
  const cached = cardEffectsCache.get(cacheKey);
  if (cached) return cached;

  const { flags, items } = parseCardMechanics(rawList);
  const fullText = rawList.join(" | ");
  const lower = fullText.toLowerCase();

  // Séparation Battlecry vs Deathrattle pour éviter de confondre les moments d'activation
  const battlecryText = rawList
    .filter((m) => /^battlecry\b/i.test(String(m).trim()))
    .join(" ")
    .toLowerCase();
  const deathrattleText = rawList
    .filter((m) => /^deathrattle\b/i.test(String(m).trim()))
    .join(" ")
    .toLowerCase();

  // --- Dégâts directs au héros adverse via Battlecry (#9, #15, #20, #39, #57) ---
  let battlecryFaceDamage = 0;
  const bcFaceMatch =
    battlecryText.match(/deal\s+(\d+)\s+(?:damage\s+)?to\s+the\s+opponent'?s\s+hero/i) ??
    battlecryText.match(/leech\s+(\d+)\s+hp\s+from\s+the\s+opponent'?s\s+hero/i);
  if (bcFaceMatch) {
    battlecryFaceDamage = Number(bcFaceMatch[1]) || 0;
  } else if (/deal\s+1\s+damage\s+to\s+all\s+other\s+characters/i.test(battlecryText)) {
    battlecryFaceDamage = 1;
  }

  // --- Auto-dégâts à votre héros via Battlecry (#39, #44, #45, #54) ---
  let selfHeroDamage = 0;
  const selfDmgMatch = battlecryText.match(/deal\s+(\d+)\s+hp\s+to\s+your\s+hero/i);
  if (selfDmgMatch) {
    selfHeroDamage = Number(selfDmgMatch[1]) || 0;
  } else if (/deal\s+1\s+damage\s+to\s+all\s+other\s+characters/i.test(battlecryText)) {
    selfHeroDamage = 1;
  }
  const selfDamagePerEnemyKilled = /destroy\s+all\s+enemy\s+minions.*-2\s+hero\s+hp/i.test(battlecryText) ? 2 : 0;

  // --- AoE & Board Wipes ---
  const aoeEnemyMatch = battlecryText.match(/deal\s+(\d+)\s+(?:damage\s+)?to\s+all\s+enemy\s+minions/i);
  const aoeAllOtherMatch = battlecryText.match(/deal\s+(\d+)\s+(?:damage\s+)?to\s+all\s+other\s+characters/i);
  const hasAoeDamage = Boolean(aoeEnemyMatch || aoeAllOtherMatch);
  const aoeDamageAmount = aoeEnemyMatch
    ? Number(aoeEnemyMatch[1]) || 2
    : aoeAllOtherMatch
      ? Number(aoeAllOtherMatch[1]) || 1
      : 0;

  const destroysAllMinions = /destroy\s+all\s+minions\b/i.test(battlecryText);
  const destroysAllEnemyMinions = /destroy\s+all\s+enemy\s+minions\b/i.test(battlecryText);
  const destroysAllTaunts = /destroy\s+all\s+taunt\s+minions\b/i.test(battlecryText);
  const destroysRandomEnemy = /destroy\s+a\s+random\s+enemy\s+minion\b/i.test(battlecryText);
  const takesControlRandomEnemy = /take\s+control\s+of\s+a\s+random\s+enemy\s+minion\b/i.test(battlecryText);
  const confusesRandomEnemy = /confuse\s+a\s+random\s+enemy\s+minion\b/i.test(battlecryText);
  const silencesAll = /silence\s+all\s+minions\b/i.test(battlecryText);
  const setsAllStatsTo3 = /set\s+attack\s+and\s+health\s+of\s+all\s+minions\s+to\s+3/i.test(battlecryText);
  const startOfTurnBoardWipe = /at\s+the\s+start\s+of\s+your\s+turn,\s*destroy\s+all\s+minions/i.test(lower);

  // --- Soins & Contre-coups Deathrattle ---
  const bcHealOwnMatch =
    battlecryText.match(/restore\s+(\d+)\s+hp\s+to\s+your\s+hero/i) ??
    battlecryText.match(/leech\s+(\d+)\s+hp\s+from\s+the\s+opponent'?s\s+hero/i);
  const battlecryHealOwnHero = bcHealOwnMatch ? Number(bcHealOwnMatch[1]) || 0 : 0;

  const drHealOppMatch = deathrattleText.match(/restore\s+(\d+)\s+health\s+to\s+the\s+opponent'?s\s+hero/i);
  const drHealBothMatch = deathrattleText.match(/restore\s+(\d+)\s+health\s+to\s+both\s+heroes/i);
  const drHealOwnMatch = deathrattleText.match(/restore\s+(\d+)\s+hp\s+to\s+your\s+hero/i);
  const healsOpponentOnDeath = drHealOppMatch
    ? Number(drHealOppMatch[1]) || 5
    : drHealBothMatch
      ? Number(drHealBothMatch[1]) || 4
      : 0;
  const healsOwnOnDeath = drHealOwnMatch
    ? Number(drHealOwnMatch[1]) || 5
    : drHealBothMatch
      ? Number(drHealBothMatch[1]) || 4
      : 0;

  // --- Effets Deathrattle détaillés (#63, #64, #65, #66, #67, #68, #71, #72, #94, #96, #105) ---
  const drAllCharDmgMatch = deathrattleText.match(/deal\s+(\d+)\s+damage\s+to\s+all\s+characters/i);
  const deathrattleAllCharDmg = drAllCharDmgMatch ? Number(drAllCharDmgMatch[1]) || 0 : 0;

  const drOppHeroDmgMatch = deathrattleText.match(/deal\s+(\d+)\s+(?:damage\s+)?to\s+the\s+opponent'?s\s+hero/i);
  const deathrattleOppHeroDmg = drOppHeroDmgMatch ? Number(drOppHeroDmgMatch[1]) || 0 : 0;

  const deathrattleDraw = /\bdraw\s+a\s+card\b/i.test(deathrattleText) ? 1 : 0;
  const deathrattleDestroyRandomEnemy = /destroy\s+a\s+random\s+enemy\s+minion\b/i.test(deathrattleText);
  const deathrattleBuffAllies = /give\s+your\s+minions\s+\+1\/\+1/i.test(deathrattleText) ? 1 : 0;
  const deathrattleTransformAll = /all\s+minions\s+transform\s+into\s+one\s+that\s+costs\s+1\s+less/i.test(deathrattleText);

  let deathrattleSpawnChargeAtk = 0;
  let deathrattleSpawnPower = 0;
  let deathrattleSummon71Count = 0;
  if (/spawn\s+a\s+7\/7\s+card\s+with\s+taunt/i.test(deathrattleText)) {
    deathrattleSpawnPower = 17;
  } else if (/spawn\s+2\s+2\/3\s+minions/i.test(deathrattleText)) {
    deathrattleSpawnPower = 10;
  } else if (/spawn\s+a\s+3-1\s+charge\s+and\s+a\s+1-3\s+taunt/i.test(deathrattleText)) {
    deathrattleSpawnChargeAtk = 3;
    deathrattleSpawnPower = 9.5;
  } else if (/spawn\s+a\s+2\/1\s+charge\s+minion/i.test(deathrattleText)) {
    deathrattleSpawnChargeAtk = 2;
    deathrattleSpawnPower = 4.5;
  } else {
    const summon71Match = deathrattleText.match(/summon\s+(\d+)\s+#71\s+minions/i);
    if (summon71Match) {
      deathrattleSummon71Count = Number(summon71Match[1]) || 2;
      deathrattleSpawnPower = deathrattleSummon71Count * 3.4;
    }
  }

  // --- Buffs & Synergies de plateau ---
  const buffAllAtkMatch = battlecryText.match(/increase\s+attack\s+of\s+your\s+minions\s+by\s+(\d+)/i);
  const buffAllHpMatch = battlecryText.match(/increase\s+hp\s+of\s+your\s+minions\s+by\s+(\d+)/i);
  const buffDivineShields = /give\s+\+3\/\+3\s+to\s+your\s+divine\s+shield\s+minions/i.test(battlecryText);
  const buffTaunts = /give\s+your\s+taunt\s+minions\s+\+2\/\+2/i.test(battlecryText);
  const buffStealths = /give\s+your\s+stealth\s+minions\s+\+2\/\+2/i.test(battlecryText);
  const buffRandomFriendly = /give\s+a\s+random\s+friendly\s+minion\s+\+1\/\+1/i.test(battlecryText);
  const giveDivineShieldFriendly = /give\s+divine\s+shield\s+to\s+a\s+random\s+friendly\s+minion/i.test(battlecryText);
  const giveTauntLeftmost = /give\s+taunt\s+to\s+your\s+left\s*most\s+minion/i.test(battlecryText);
  const giveStealthLeftmost = /give\s+stealth\s+to\s+your\s+left\s*most\s+minion/i.test(battlecryText);

  const buffAllAtkAmount = buffAllAtkMatch ? Number(buffAllAtkMatch[1]) || 1 : 0;
  const buffAllHpAmount = buffAllHpMatch ? Number(buffAllHpMatch[1]) || 2 : 0;

  const hasFriendlyBoardBuff = Boolean(
    buffAllAtkAmount > 0 ||
      buffAllHpAmount > 0 ||
      buffDivineShields ||
      buffTaunts ||
      buffStealths ||
      buffRandomFriendly ||
      giveDivineShieldFriendly
  );

  // --- Cartes à statistiques évolutives à la pose (#42, #43, #52) ---
  const scalesWithHand = /gain\s+\+1\/\+1\s+for\s+each\s+card\s+in\s+your\s+hand/i.test(battlecryText);
  const scalesWithBoard = /gain\s+\+1\/\+1\s+for\s+each\s+minion\s+on\s+the\s+board/i.test(battlecryText);
  const scalesWith1Atk = /gain\s+\+1\/\+1\s+for\s+each\s+1\s+attack\s+minion/i.test(battlecryText);

  // --- Invocations & Charge invoquée (#6, #23, #53, #56) ---
  let battlecrySpawnCount = 0;
  let battlecrySpawnChargeAtk = 0;
  if (/spawn\s+4\s+1\/1\s+minions\s+with\s+charge/i.test(battlecryText)) {
    battlecrySpawnCount = 4;
    battlecrySpawnChargeAtk = 1;
  } else if (/spawn\s+a\s+2\/1\s+charge\s+minion/i.test(battlecryText)) {
    battlecrySpawnCount = 1;
    battlecrySpawnChargeAtk = 2;
  } else if (/spawn\s+2\s+minions/i.test(battlecryText)) {
    battlecrySpawnCount = 2;
  } else if (/spawn\s+a\s+minion/i.test(battlecryText)) {
    battlecrySpawnCount = 1;
  }
  const hasSummon = battlecrySpawnCount > 0 || /\b(spawn|summon)\b/i.test(lower);

  // --- Pioche & Ajouts en main (limite stricte : 8 cartes) ---
  let cardsAddedToHand = 0;
  let opponentDraws = 0;
  const bothDrawMatch = battlecryText.match(/both\s+players\s+draw\s+(\d+)\s+cards?/i);
  const drawMatch = battlecryText.match(/draw\s+(\d+)\s+cards?/i);
  if (bothDrawMatch) {
    cardsAddedToHand = Number(bothDrawMatch[1]) || 2;
    opponentDraws = Number(bothDrawMatch[1]) || 2;
  } else if (drawMatch) {
    cardsAddedToHand = Number(drawMatch[1]) || 2;
  } else if (/\bdraw\s+a\s+card\b/i.test(battlecryText)) {
    cardsAddedToHand = 1;
  } else if (/add\s+2\s+1\/1\s+taunt\s+minions\s+to\s+your\s+hand/i.test(battlecryText)) {
    cardsAddedToHand = 2;
  } else if (/add\s+a\s+random\s+card\s+to\s+your\s+hand/i.test(battlecryText)) {
    cardsAddedToHand = 1;
  }

  const hasDraw = cardsAddedToHand > 0 || /\bdraw\b/i.test(lower);

  // --- Déclencheurs récurrents / synergie Hero Power / Soin / Défausse / Ramp ---
  const triggersOnHeroPower = /after\s+using\s+your\s+hero\s+power/i.test(lower);
  const hpAoeMatch = lower.match(/after\s+using\s+your\s+hero\s+power,\s*deal\s+(\d+)\s+damage\s+to\s+all\s+enemies/i);
  const heroPowerAoeDmg = hpAoeMatch ? Number(hpAoeMatch[1]) : 0;
  const hpLeechMatch = lower.match(/after\s+using\s+your\s+hero\s+power,\s*leech\s+(\d+)/i);
  const heroPowerLeech = hpLeechMatch ? Number(hpLeechMatch[1]) : 0;
  const refreshesHeroPower = /refresh\s+your\s+hero\s+power/i.test(battlecryText);

  const hasHeal = battlecryHealOwnHero > 0 || healsOwnOnDeath > 0 || heroPowerLeech > 0;

  const ownHealGainMatch = lower.match(/every\s+time\s+your\s+hero\s+is\s+healed,\s*gain\s+\+(\d+)\/\+(\d+)/i);
  const triggersOnOwnHeroHeal = Boolean(ownHealGainMatch) || /every\s+time\s+your\s+hero\s+is\s+healed/i.test(lower);
  const ownHeroHealGain = ownHealGainMatch ? Number(ownHealGainMatch[1]) || 1 : triggersOnOwnHeroHeal ? 1 : 0;

  const triggersOnOppHeroHeal = /every\s+time\s+your\s+opponent\s+hero\s+is\s+healed/i.test(lower);
  const triggersOnCardPlay = /every\s+time\s+you\s+play\s+a\s+card/i.test(lower);
  const gainsOnKill = /after\s+killing\s+a\s+minion,\s*gain\s+\+1\/\+2/i.test(lower);
  const discardsOpponent = /opponent\s+discards\s+a\s+random\s+card/i.test(battlecryText);
  const returnsFriendlyToHand = /return\s+a\s+random\s+friendly\s+minion\s+to\s+your\s+hand/i.test(battlecryText);
  const gainsCrystal = /gain\s+a\s+crystal/i.test(battlecryText);
  const reducesHandCost = /reduce\s+the\s+cost\s+of\s+your\s+cards/i.test(lower);

  // --- Effets de début / fin de tour (#37, #38, #49, #82, #85, #93) ---
  const sotFaceMatch = lower.match(/at\s+the\s+start\s+of\s+your\s+turn,\s*deal\s+(\d+)\s+(?:damage\s+)?to\s+the\s+opponent'?s\s+hero/i);
  const startOfTurnFaceDamage = sotFaceMatch ? Number(sotFaceMatch[1]) || 0 : 0;
  const startOfTurnSpawnTaunt = /at\s+the\s+start\s+of\s+your\s+turn,\s*spawn\s+a\s+2\/2\s+minion\s+with\s+taunt/i.test(lower);
  const startOfTurnSelfBuff = /at\s+the\s+start\s+of\s+your\s+turn,\s*gain\s+\+1\/\+1/i.test(lower);
  const startOfTurnAllyHpBuff = /at\s+the\s+start\s+of\s+your\s+turn,\s*give\s+\+1\s+hp\s+to\s+a\s+random\s+friendly\s+minion/i.test(lower);
  const eotAoeMatch = lower.match(/at\s+the\s+end\s+of\s+your\s+turn,\s*deal\s+(\d+)\s+damage\s+to\s+all\s+enemies/i);
  const endOfTurnEnemyAoeDmg = eotAoeMatch ? Number(eotAoeMatch[1]) || 0 : 0;
  const eotFaceMatch = lower.match(/at\s+the\s+end\s+of\s+your\s+turn,\s*deal\s+(\d+)\s+(?:(?:damage|hp)\s+)?to\s+the\s+opponent'?s\s+hero/i);
  const endOfTurnFaceDamage = eotFaceMatch ? Number(eotFaceMatch[1]) || 0 : 0;

  const isRecurring = Boolean(
    /\b(at the start of your turn|at the end of your turn|every time|after using your hero power)\b/i.test(lower)
  );
  const hasSpecialText = items.some((i) => i.key === "generic" || Boolean(i.detail));

  const result = Object.freeze({
    flags,
    items,
    battlecryFaceDamage,
    selfHeroDamage,
    selfDamagePerEnemyKilled,
    hasAoeDamage,
    aoeDamageAmount,
    destroysAllMinions,
    destroysAllEnemyMinions,
    destroysAllTaunts,
    destroysRandomEnemy,
    takesControlRandomEnemy,
    confusesRandomEnemy,
    silencesAll,
    setsAllStatsTo3,
    startOfTurnBoardWipe,
    battlecryHealOwnHero,
    healsOpponentOnDeath,
    healsOwnOnDeath,
    hasHeal,
    deathrattleAllCharDmg,
    deathrattleOppHeroDmg,
    deathrattleDraw,
    deathrattleDestroyRandomEnemy,
    deathrattleBuffAllies,
    deathrattleTransformAll,
    deathrattleSpawnChargeAtk,
    deathrattleSpawnPower,
    deathrattleSummon71Count,
    buffAllAtkAmount,
    buffAllHpAmount,
    buffDivineShields,
    buffTaunts,
    buffStealths,
    buffRandomFriendly,
    giveDivineShieldFriendly,
    giveTauntLeftmost,
    giveStealthLeftmost,
    hasFriendlyBoardBuff,
    scalesWithHand,
    scalesWithBoard,
    scalesWith1Atk,
    battlecrySpawnCount,
    battlecrySpawnChargeAtk,
    hasSummon,
    cardsAddedToHand,
    opponentDraws,
    hasDraw,
    triggersOnHeroPower,
    heroPowerAoeDmg,
    heroPowerLeech,
    refreshesHeroPower,
    triggersOnOwnHeroHeal,
    ownHeroHealGain,
    triggersOnOppHeroHeal,
    triggersOnCardPlay,
    gainsOnKill,
    discardsOpponent,
    returnsFriendlyToHand,
    gainsCrystal,
    reducesHandCost,
    startOfTurnFaceDamage,
    startOfTurnSpawnTaunt,
    startOfTurnSelfBuff,
    startOfTurnAllyHpBuff,
    endOfTurnEnemyAoeDmg,
    endOfTurnFaceDamage,
    isRecurring,
    hasSpecialText,
  });

  if (cardEffectsCache.size >= MAX_MECHANIC_CACHE_SIZE) {
    cardEffectsCache.clear();
  }
  cardEffectsCache.set(cacheKey, result);
  return result;
}

export function getCardShortName(card) {
  if (!card) return "Carte";
  if (card.name && typeof card.name === "string" && card.name.trim()) {
    return card.name.trim();
  }
  const flags = card.fx ? card.fx.flags : parseCardMechanics(card.mechanics).flags;
  let role = "Tablette";
  if (flags.cannotAttack) role = "Colosse (Statique)";
  else if (flags.hasTaunt && flags.hasDivineShield) role = "Garde Divin";
  else if (flags.hasTaunt) role = "Garde (Taunt)";
  else if (flags.hasStealth) role = "Assassin (Stealth)";
  else if (flags.hasCharge && flags.hasDivineShield) role = "Dragon Divin";
  else if (flags.hasCharge) role = "Dragon (Charge)";
  else if (flags.hasDivineShield) role = "Sentinelle Divine";
  else if (flags.hasDeathrattle) role = "Phénix (Deathrattle)";
  else if (flags.hasBattlecry) role = "Empereur (Battlecry)";
  else if (flags.hasConfused) role = "Singe (Confused)";

  return `${role} ${card.atk ?? 0}/${card.hp ?? 0}`;
}
