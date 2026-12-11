/**
 * Magix Best Move Engine v4 (Merged: Beam Search + 2-Ply Counter-Sim + card-mechanics.js + Deck Memory)
 *
 * Pure ES module with zero React / DOM dependencies.
 * Combines:
 * - Pre-computed cached card mechanics (card.fx via ./card-mechanics.js)
 * - Dynamic deck/synergy profiler with seenDeckCards game memory (analyzeDeckContext + detectArchetypeProfile)
 * - Exact maxHp, initialTalent (Restorer / ShieldProtection), #102 Stealth-Taunt, #104 opp mill/draw, and #19 DS recycling
 * - Positional stateSignature & positional deduplication (#80, #102, #85, DemonHunter)
 * - Dedicated fast exact multi-step guaranteed lethal solver (with #60/#61/#62 in hand, #106 refresh, #68 sacrifice & self-lethal guard)
 * - Combo-preserving beam search over full turn sequences
 * - Fast 2-ply opponent counter-response simulation on top terminal candidates
 * - Optional getSmartMoveHints() helper for UI highlight layers
 *
 * Output contract of evaluateBestMove:
 * {
 *   type: 'PLAY_CARD' | 'ATTACK' | 'HERO_POWER' | 'END_TURN',
 *   sourceId: number | null,   // card.uid for PLAY_CARD / ATTACK
 *   targetId: number | null,   // enemy card.uid or 0 (enemy hero) for ATTACK
 *   reason: string,            // concise French explanation for tooltip/debug
 *   score: number,             // heuristic evaluation of the best line
 *   isLethal: boolean,         // true when the recommended sequence guarantees lethal
 *   sequence: Array<{ type: string, sourceId: number | null, targetId: number | null, reason: string }>
 * }
 */

import {
  HERO_POWER_COST,
  MAX_BOARD_SIZE,
  MAX_HAND_SIZE,
  canMinionAttack,
  extractCardEffects,
  getCardShortName,
  getHeroPowerSpec,
  getTalentSpec,
} from './card-mechanics.js';

export const DEFAULT_WEIGHTS = {
  // Board presence (calibrated via 7,320+ paired duplicate benchmark games)
  atkWeight: 2.3,
  hpWeight: 1.9,
  minionBaseBonus: 1.5,
  enemyBoardThreatMultiplier: 1.08,
  divineShieldBonus: 3.3,
  divineShieldSynergyBonus: 1.45, // dynamically applied when deck runs DS payoffs (#24 / Paladin DS)
  tauntBaseBonus: 1.15,
  tauntLowHpMultiplier: 2.7,
  tauntSynergyBonus: 1.0, // dynamically applied when deck runs #55 / Warrior Taunt
  stealthBonus: 1.35,
  stealthSynergyBonus: 1.25, // dynamically applied when deck runs #84 / Rogue Stealth
  cannotAttackPenalty: 0.85,
  fragileOneHpPenalty: 0.9,
  fragilePingClassExtra: 0.55,
  confusedOwnEndTurnPenalty: 2.2,

  // Hero HP, racing & 2-turn lethal clock
  enemyHpDamageWeight: 0.95,
  enemyLowHpUrgencyBonus: 2.25,
  ownHpWeight: 1.2,
  ownLowHpSurvivalMultiplier: 2.85,
  lethalThreatPenalty: 42.0,
  nearLethalThreatPenalty: 14.0,
  twoTurnLethalSetupBonus: 8.0,

  // Resources, card advantage & anti-overextension
  cardInHandValue: 2.35,
  burnCardPenalty: 4.2,
  crystalGainValue: 4.6,
  costReductionPerCardValue: 1.3,
  manaSpentBonus: 0.2,
  antiAoeOverextendPenalty: 1.75, // guards against unseen enemy hand AoE (#17, #33, #39, #54)

  // Dynamic situational holding values (adapt automatically to whatever cards are in hand)
  holdTechTauntDestroyerBonus: 4.8, // #70 when opponent has 0 Taunts
  holdDivineShieldBuffBonus: 6.4, // #24 when < 2 Divine Shield allies on board
  holdTauntBuffBonus: 4.6, // #55 when < 2 Taunt allies on board
  holdStealthBuffBonus: 4.8, // #84 when < 2 Stealth allies on board
  holdAoeClearBonus: 0, // evaluated dynamically via 2-ply counter-sim
  holdSilenceBonus: 3.2, // #78 when opponent has <= 1 minion
  holdBoardClearBonus: 5.5, // #33 / #54 when opponent board is small
  holdOneAtkChargeBonus: 0, // evaluated dynamically via beam lookahead

  // 2-ply opponent counter-response blending (validated at 72.3% decisive WR vs v2.1)
  counterSimTopK: 10,
  counterSimWeight: 0.4, // blends 60% end-of-turn + 40% post-opponent-response

  // Search budgets (tuned for ~3-5 ms in browser)
  maxDepth: 12,
  beamWidth: 24,
  maxBranchingPerState: 18,
  lethalMaxNodes: 260,
};

const LETHAL_SCORE = 100000;
const SELF_LETHAL_PENALTY = -90000;

export const HERO_POWER_INFO = {
  Warrior: { type: 'SPAWN', atk: 1, hp: 2, mechanics: ['Taunt'], directHeroDamage: 0, healSelf: 0 },
  Priest: { type: 'BUFF_RANDOM', atkBuff: 2, hpBuff: 1, directHeroDamage: 0, healSelf: 0 },
  Hunter: { type: 'DRAW', count: 1, directHeroDamage: 0, healSelf: 0 },
  Warlock: { type: 'LEECH', amount: 2, directHeroDamage: 2, healSelf: 2 },
  DemonHunter: { type: 'DEMON_HUNTER', directHeroDamage: 3, healSelf: 0 },
  Rogue: { type: 'SPAWN', atk: 2, hp: 1, mechanics: ['Charge', 'Stealth'], directHeroDamage: 2, healSelf: 0 },
  Paladin: { type: 'SPAWN', atk: 1, hp: 1, mechanics: ['Divine Shield'], directHeroDamage: 0, healSelf: 0 },
  Shaman: {
    type: 'SPAWN',
    atk: 0,
    hp: 1,
    mechanics: ["At the end of your turn, deal 2 to the opponent's hero"],
    directHeroDamage: 2,
    healSelf: 0,
  },
  Druid: { type: 'SPAWN_HEAL', atk: 1, hp: 1, mechanics: [], directHeroDamage: 0, healSelf: 2 },
  Mage: { type: 'RANDOM_PING', amount: 3, directHeroDamage: 3, healSelf: 0 },
};

// --- Mechanic helpers & cached fx accessors ---

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function getCardFx(card) {
  return card.fx ?? extractCardEffects(card);
}

function refreshCardFx(card) {
  card.fx = extractCardEffects(card);
  return card;
}

export function hasMech(card, keyword) {
  if (!card || !Array.isArray(card.mechanics)) return false;
  const kw = keyword.toLowerCase();
  return card.mechanics.some((m) => m.toLowerCase().includes(kw));
}

export function hasExactKeyword(card, keyword) {
  if (!card || !Array.isArray(card.mechanics)) return false;
  const kw = keyword.toLowerCase();
  return card.mechanics.some((m) => m.trim().toLowerCase() === kw);
}

function removeMech(card, keyword) {
  const kw = keyword.toLowerCase();
  if (card.fx) {
    const flags = card.fx.flags;
    if (kw === 'stealth' && !flags.hasStealth) return false;
    if (kw === 'divine shield' && !flags.hasDivineShield) return false;
    if (kw === 'confused' && !flags.hasConfused) return false;
    if (kw === 'taunt' && !flags.hasTaunt) return false;
  }
  const prevLen = card.mechanics.length;
  card.mechanics = card.mechanics.filter((m) => !m.toLowerCase().includes(kw));
  if (card.mechanics.length !== prevLen) {
    refreshCardFx(card);
    return true;
  }
  return false;
}

function addMech(card, mech) {
  const kw = mech.trim().toLowerCase();
  if (card.fx) {
    const flags = card.fx.flags;
    if (
      (kw === 'taunt' && flags.hasTaunt) ||
      (kw === 'stealth' && flags.hasStealth) ||
      (kw === 'divine shield' && flags.hasDivineShield) ||
      (kw === 'confused' && flags.hasConfused) ||
      (kw === 'charge' && flags.hasCharge)
    ) {
      return false;
    }
  } else if (hasExactKeyword(card, mech)) {
    return false;
  }
  card.mechanics.push(mech);
  refreshCardFx(card);
  return true;
}

export function isTauntActive(card) {
  if (!card) return false;
  const flags = getCardFx(card).flags;
  return flags.hasTaunt && !flags.hasStealth;
}

export function canCardAttack(card) {
  if (!card) return false;
  return canMinionAttack(card, card.fx);
}

// --- Dynamic Deck & Matchup Profiler (100% Deck-Adaptive with seenDeckCards Memory) ---

const CONTROL_CARD_IDS = new Set([17, 33, 39, 50, 54, 62, 65, 68, 69, 93, 103]);
const BURN_AGGRO_IDS = new Set([4, 12, 15, 44, 52, 57, 71, 87, 90, 105, 110]);
const AOE_HEAL_OPP_IDS = new Set([14, 17, 39, 50, 51, 60, 61, 62, 68, 69, 93, 103, 106, 108]);

function buildDeckContextInternal(state, seenDeckCards = []) {
  const uniqueMap = new Map();
  const addCard = (card) => {
    if (!card) return;
    const key = card.uid ?? `${card.id}-${card.cost}-${card.atk}-${card.hp}`;
    if (!uniqueMap.has(key)) uniqueMap.set(key, card);
  };

  if (Array.isArray(seenDeckCards)) {
    for (const c of seenDeckCards) addCard(c);
  }
  for (const c of state?.hand ?? []) addCard(c);
  for (const c of state?.board ?? []) addCard(c);

  const cards = Array.from(uniqueMap.values());
  const observedCount = cards.length;
  const remaining = Math.max(0, Number(state?.remainingCardsCount) || 0);
  const estimatedDeckTotal = Math.max(20, observedCount + remaining);
  const deckKnowledgePct = clamp(Math.round((observedCount / estimatedDeckTotal) * 100), 10, 100);

  let totalCost = 0;
  let aggroPoints = 0;
  let controlPoints = 0;
  let synergyPoints = 0;
  let tempoPoints = 0;

  let tauntCount = 0;
  let divineShieldCount = 0;
  let chargeCount = 0;
  let stealthCount = 0;
  let deathrattleCount = 0;
  let healSynergyCount = 0;
  let heroPowerSynergyCount = 0;
  let controlIdCount = 0;
  let aggroIdCount = 0;

  let sawDivineShieldBuff = false;
  let sawTauntBuff = false;
  let sawStealthBuff = false;
  let sawSelfHealTrigger = false;
  let sawOppHealTrigger = false;

  for (const card of cards) {
    const cost = Math.max(0, Number(card.cost) || 0);
    const atk = Math.max(0, Number(card.atk) || 0);
    const hp = Math.max(0, Number(card.hp ?? card.baseHP) || 0);
    const fx = getCardFx(card);
    const flags = fx.flags;

    totalCost += cost;
    if (flags.hasTaunt) tauntCount += 1;
    if (flags.hasDivineShield) divineShieldCount += 1;
    if (flags.hasCharge) chargeCount += 1;
    if (flags.hasStealth) stealthCount += 1;
    if (flags.hasDeathrattle) deathrattleCount += 1;
    if (fx.triggersOnOwnHeroHeal || fx.triggersOnOppHeroHeal || fx.hasHeal) healSynergyCount += 1;
    if (fx.triggersOnHeroPower || fx.refreshesHeroPower) heroPowerSynergyCount += 1;

    if (fx.buffDivineShields) sawDivineShieldBuff = true;
    if (fx.buffTaunts) sawTauntBuff = true;
    if (fx.buffStealths) sawStealthBuff = true;
    if (fx.triggersOnOwnHeroHeal) sawSelfHealTrigger = true;
    if (fx.triggersOnOppHeroHeal) sawOppHealTrigger = true;

    if (CONTROL_CARD_IDS.has(card.id)) controlIdCount += 1;
    if (BURN_AGGRO_IDS.has(card.id)) aggroIdCount += 1;

    if (cost <= 2) aggroPoints += 1.2;
    if (atk > hp && atk >= 3) aggroPoints += 1;
    if (flags.hasCharge || fx.battlecryFaceDamage >= 2) aggroPoints += 2.2;
    if (flags.hasStealth) aggroPoints += 1.5;

    if (cost >= 5) controlPoints += 1.4;
    if (flags.hasTaunt) controlPoints += 2;
    if (fx.hasHeal || fx.hasAoeDamage || fx.destroysAllMinions || fx.destroysAllEnemyMinions) {
      controlPoints += 2.4;
    }
    if (hp >= atk + 2) controlPoints += 0.9;

    if (
      fx.hasFriendlyBoardBuff ||
      fx.hasSummon ||
      fx.triggersOnHeroPower ||
      fx.triggersOnOwnHeroHeal ||
      fx.triggersOnOppHeroHeal ||
      fx.triggersOnCardPlay
    ) {
      synergyPoints += 2.4;
    }
    if (flags.hasDivineShield) {
      tempoPoints += 1.4;
      synergyPoints += 0.9;
    }
    if (flags.hasDeathrattle) {
      synergyPoints += 0.9;
      controlPoints += 0.8;
    }
    if (cost >= 2 && cost <= 4) tempoPoints += 1;
  }

  const heroTraits = state?.heroPowerSpec ?? getHeroPowerSpec(state?.heroClass);
  if (heroTraits.style === 'aggro') aggroPoints += 2.2;
  if (heroTraits.style === 'control') controlPoints += 2.2;
  if (heroTraits.style === 'synergy') synergyPoints += 2.2;
  if (heroTraits.style === 'tempo') tempoPoints += 2;

  const avgCost = observedCount > 0 ? Number((totalCost / observedCount).toFixed(1)) : 3.0;

  let archetypeKey = 'tempo';
  let archetype = 'Tempo / Équilibré';
  const maxStyle = Math.max(aggroPoints, controlPoints, synergyPoints, tempoPoints);
  if (maxStyle === aggroPoints && aggroPoints >= tempoPoints + 1) {
    archetypeKey = 'aggro';
    archetype = 'Aggro / Assaut';
  } else if (maxStyle === controlPoints && controlPoints >= tempoPoints + 1) {
    archetypeKey = 'control';
    archetype = 'Contrôle / Défense';
  } else if (maxStyle === synergyPoints && synergyPoints >= tempoPoints + 1) {
    archetypeKey = 'synergy';
    archetype = 'Synergie / Plateau';
  }

  const synergies = [];
  if (divineShieldCount >= 2) synergies.push('Bouclier divin');
  if (tauntCount >= 2) synergies.push('Mur de Provocation');
  if (chargeCount + stealthCount >= 2) synergies.push('Pression / Burst');
  if (heroPowerSynergyCount >= 1) synergies.push('Synergie Pouvoir');
  if (healSynergyCount >= 2) synergies.push('Synergie Soin');
  if (deathrattleCount >= 2) synergies.push("Valeur Râle d'agonie");

  return {
    context: {
      archetypeKey,
      archetype,
      heroTraits,
      avgCost,
      observedCount,
      deckKnowledgePct,
      synergies: synergies.slice(0, 2),
    },
    counts: {
      observedCount,
      divineShieldCount,
      tauntCount,
      stealthCount,
      heroPowerSynergyCount,
      controlIdCount,
      aggroIdCount,
      sawDivineShieldBuff,
      sawTauntBuff,
      sawStealthBuff,
      sawSelfHealTrigger,
      sawOppHealTrigger,
    },
  };
}

/**
 * Analyse le deck observé du joueur (main + plateau + cartes vues depuis le début de la partie)
 * pour détecter sa stratégie, sa courbe de mana et ses synergies Magix actives.
 */
export function analyzeDeckContext(gameState, seenDeckCards = []) {
  return buildDeckContextInternal(gameState, seenDeckCards).context;
}

/**
 * Inspects the live hand, board, seenDeckCards, heroClass, and opponent state to adapt weights
 * automatically whenever the player switches decks, classes, or faces a new matchup.
 */
export function detectArchetypeProfile(st, seenDeckCards = []) {
  const { context: deckCtx, counts } = buildDeckContextInternal(st, seenDeckCards);
  const hand = st.hand ?? [];
  const oppBoard = st.oppBoard ?? [];
  const heroKey = deckCtx.heroTraits.key;
  const oppHeroSpec = st.oppHeroPowerSpec ?? getHeroPowerSpec(st.oppHeroClass ?? st.opponent?.heroClass);
  const oppHeroKey = oppHeroSpec.key;

  const hasShieldBuffInHand = hand.some((c) => getCardFx(c).buffDivineShields);
  const hasTauntBuffInHand = hand.some((c) => getCardFx(c).buffTaunts);
  const hasStealthBuffInHand = hand.some((c) => getCardFx(c).buffStealths);
  const hasOneAtkChargeInHand = hand.some((c) => getCardFx(c).scalesWith1Atk);
  const hasBigHandGiant = hand.some((c) => getCardFx(c).scalesWithHand);

  const denom = counts.observedCount || 1;
  const dsRatio = counts.divineShieldCount / denom;

  const isControlDeck =
    deckCtx.archetypeKey === 'control' ||
    (counts.controlIdCount >= 2 && counts.controlIdCount >= counts.aggroIdCount) ||
    (['mage', 'warrior', 'warlock'].includes(heroKey) && deckCtx.avgCost >= 4.4 && counts.aggroIdCount <= 1);
  const isAggroBurnDeck =
    !isControlDeck &&
    (deckCtx.archetypeKey === 'aggro' ||
      counts.aggroIdCount >= 3 ||
      (['rogue', 'demonhunter', 'shaman'].includes(heroKey) && deckCtx.avgCost <= 3.6));

  const oppIsPingClass = oppHeroKey === 'mage' || oppHeroKey === 'demonhunter';
  const oppIsAoeControl =
    oppHeroKey === 'mage' ||
    oppHeroKey === 'warlock' ||
    oppBoard.some((e) => {
      const efx = getCardFx(e);
      return (
        AOE_HEAL_OPP_IDS.has(e.id) ||
        efx.hasAoeDamage ||
        efx.startOfTurnBoardWipe ||
        efx.endOfTurnEnemyAoeDmg > 0 ||
        efx.heroPowerAoeDmg > 0
      );
    });
  const oppIsHealer =
    ['mage', 'warlock', 'druid', 'warrior'].includes(oppHeroKey) ||
    oppBoard.some((e) => {
      const efx = getCardFx(e);
      return efx.hasHeal || efx.triggersOnOwnHeroHeal;
    });

  return {
    hasShieldBuffInHand,
    wantsDivineShields:
      hasShieldBuffInHand || counts.sawDivineShieldBuff || (heroKey === 'paladin' && dsRatio >= 0.3),
    hasTauntBuffInHand,
    wantsTaunts: hasTauntBuffInHand || counts.sawTauntBuff || (heroKey === 'warrior' && counts.tauntCount >= 2),
    hasStealthBuffInHand,
    wantsStealth:
      hasStealthBuffInHand ||
      counts.sawStealthBuff ||
      (heroKey === 'rogue' && counts.stealthCount >= 2) ||
      counts.stealthCount >= 3,
    hasOneAtkChargeInHand,
    wantsHeroPowerEngines: counts.heroPowerSynergyCount > 0,
    wantsSelfHealTriggers: counts.sawSelfHealTrigger,
    wantsOppHealTriggers: counts.sawOppHealTrigger,
    hasBigHandGiant,
    isControlDeck,
    isAggroBurnDeck,
    oppIsPingClass,
    oppIsAoeControl,
    oppIsHealer,
    // Merged deck memory metadata from analyzeDeckContext
    archetypeKey: deckCtx.archetypeKey,
    archetype: deckCtx.archetype,
    avgCost: deckCtx.avgCost,
    observedCount: deckCtx.observedCount,
    deckKnowledgePct: deckCtx.deckKnowledgePct,
    synergies: deckCtx.synergies,
  };
}

// --- Virtual state cloning & projection ---

function cloneCard(c) {
  const cloned = {
    id: c.id,
    uid: c.uid,
    cost: c.cost,
    atk: c.atk,
    hp: c.hp,
    baseHP: c.baseHP ?? c.hp,
    state: c.state ?? 'SLEEP',
    mechanics: Array.isArray(c.mechanics) ? [...c.mechanics] : [],
    fx: c.fx ?? extractCardEffects(c),
  };
  if (c.name !== undefined) cloned.name = c.name;
  return cloned;
}

function createVirtualState(gameState) {
  const opp = gameState.opponent ?? {};
  const hp = gameState.hp ?? 30;
  const oppHp = opp.hp ?? 30;
  const heroClass = gameState.heroClass ?? 'Paladin';
  const oppHeroClass = opp.heroClass ?? 'Warrior';
  return {
    hp,
    maxHp: Number(gameState.maxHp) || Math.max(30, Number(gameState.hp) || 30),
    mp: gameState.mp ?? 0,
    maxMp: gameState.maxMp ?? 1,
    heroClass,
    heroPowerSpec: getHeroPowerSpec(heroClass),
    initialTalent: gameState.initialTalent ?? null,
    talentSpec: getTalentSpec(gameState.initialTalent),
    heroPowerAlreadyUsed: Boolean(gameState.heroPowerAlreadyUsed),
    remainingCardsCount: gameState.remainingCardsCount ?? 15,
    hand: (gameState.hand ?? []).map(cloneCard),
    board: (gameState.board ?? []).map(cloneCard),
    oppHp,
    oppMaxHp: Number(opp.maxHp) || Math.max(30, Number(opp.hp) || 30),
    oppHeroClass,
    oppHeroPowerSpec: getHeroPowerSpec(oppHeroClass),
    oppHandSize: opp.handSize ?? 4,
    oppBoard: (opp.board ?? []).map(cloneCard),
    nextVirtualUid: -1,
    cardsDrawnThisTurn: 0,
    cardsBurnedThisTurn: 0,
    oppCardsGainedThisTurn: 0,
    oppCardsBurnedThisTurn: 0,
    manaSpentThisTurn: 0,
    enemyDiscardsThisTurn: 0,
    crystalGainedThisTurn: 0,
    earlyDrawBonus: 0,
    evAdjustment: 0,
    usedRandomLethalAction: false,
  };
}

function cloneVirtualState(st) {
  return {
    ...st,
    hand: st.hand.map(cloneCard),
    board: st.board.map(cloneCard),
    oppBoard: st.oppBoard.map(cloneCard),
  };
}

function spawnVirtualToken(st, side, { id = 0, cost = 1, atk = 1, hp = 1, mechanics = [] }) {
  const board = side === 'my' ? st.board : st.oppBoard;
  if (board.length >= MAX_BOARD_SIZE) return null;
  const token = {
    id,
    uid: st.nextVirtualUid--,
    cost,
    atk,
    hp,
    baseHP: hp,
    state: 'SLEEP',
    mechanics: [...mechanics],
  };
  refreshCardFx(token);
  if (token.fx.flags.hasCharge) {
    token.state = 'IDLE';
  }
  board.push(token);
  return token;
}

function triggerHeroHeal(st, side, amount) {
  if (amount <= 0) return;
  if (side === 'my') {
    const healed = Math.min(st.maxHp - st.hp, amount);
    if (healed > 0) {
      st.hp += healed;
      for (const m of st.board) {
        if (m.hp <= 0) continue;
        const fx = getCardFx(m);
        if (fx.triggersOnOwnHeroHeal) {
          const delta = fx.ownHeroHealGain || 1;
          m.atk += delta;
          m.hp += delta;
          m.baseHP += delta;
        }
      }
      for (const m of st.oppBoard) {
        if (m.hp <= 0) continue;
        if (getCardFx(m).triggersOnOppHeroHeal) {
          m.atk += 1;
          m.hp += 1;
          m.baseHP += 1;
        }
      }
    }
  } else {
    const healed = Math.min(st.oppMaxHp - st.oppHp, amount);
    if (healed > 0) {
      st.oppHp += healed;
      for (const m of st.board) {
        if (m.hp <= 0) continue;
        if (getCardFx(m).triggersOnOppHeroHeal) {
          m.atk += 1;
          m.hp += 1;
          m.baseHP += 1;
        }
      }
      for (const m of st.oppBoard) {
        if (m.hp <= 0) continue;
        const fx = getCardFx(m);
        if (fx.triggersOnOwnHeroHeal) {
          const delta = fx.ownHeroHealGain || 1;
          m.atk += delta;
          m.hp += delta;
          m.baseHP += delta;
        }
      }
    }
  }
}

function applyVirtualDamage(minion, dmg) {
  if (dmg <= 0 || minion.hp <= 0) return false;
  if (getCardFx(minion).flags.hasDivineShield) {
    removeMech(minion, 'divine shield');
    return false;
  }
  minion.hp -= dmg;
  return true;
}

function addVirtualDraws(st, count, side = 'my') {
  if (side === 'my') {
    for (let i = 0; i < count; i++) {
      if (st.hand.length + st.cardsDrawnThisTurn < MAX_HAND_SIZE) {
        st.cardsDrawnThisTurn += 1;
      } else {
        st.cardsBurnedThisTurn += 1;
      }
    }
  } else {
    for (let i = 0; i < count; i++) {
      if (st.oppHandSize < MAX_HAND_SIZE) {
        st.oppHandSize += 1;
        st.oppCardsGainedThisTurn = (st.oppCardsGainedThisTurn ?? 0) + 1;
      } else {
        st.oppCardsBurnedThisTurn = (st.oppCardsBurnedThisTurn ?? 0) + 1;
      }
    }
  }
}

function pickConservativeRandomTarget(list) {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a.atk + a.hp - (b.atk + b.hp));
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function resolveDeathrattle(st, minion, ownerSide) {
  const fx = getCardFx(minion);
  if (!fx.flags.hasDeathrattle) return;
  const oppSide = ownerSide === 'my' ? 'opp' : 'my';
  const myBoard = ownerSide === 'my' ? st.board : st.oppBoard;
  const enemyBoard = ownerSide === 'my' ? st.oppBoard : st.board;

  if (fx.deathrattleDraw > 0) {
    addVirtualDraws(st, fx.deathrattleDraw, ownerSide);
  }
  if (fx.deathrattleOppHeroDmg > 0) {
    if (ownerSide === 'my') st.oppHp -= fx.deathrattleOppHeroDmg;
    else st.hp -= fx.deathrattleOppHeroDmg;
  }
  if (fx.healsOwnOnDeath > 0) {
    triggerHeroHeal(st, ownerSide, fx.healsOwnOnDeath);
  }
  if (fx.healsOpponentOnDeath > 0) {
    triggerHeroHeal(st, oppSide, fx.healsOpponentOnDeath);
  }
  if (fx.deathrattleBuffAllies > 0) {
    for (const ally of myBoard) {
      if (ally.hp > 0) {
        ally.atk += fx.deathrattleBuffAllies;
        ally.hp += fx.deathrattleBuffAllies;
        ally.baseHP += fx.deathrattleBuffAllies;
      }
    }
  }
  if (fx.deathrattleSpawnChargeAtk === 2) {
    spawnVirtualToken(st, ownerSide, { atk: 2, hp: 1, mechanics: ['Charge'] });
  } else if (fx.deathrattleSpawnChargeAtk === 3) {
    spawnVirtualToken(st, ownerSide, { atk: 3, hp: 1, mechanics: ['Charge'] });
    spawnVirtualToken(st, ownerSide, { atk: 1, hp: 3, mechanics: ['Taunt'] });
  } else if (fx.deathrattleSummon71Count > 0) {
    for (let i = 0; i < fx.deathrattleSummon71Count; i++) {
      spawnVirtualToken(st, ownerSide, {
        id: 71,
        atk: 1,
        hp: 1,
        mechanics: ["Deathrattle : Deal 2 to the opponent's hero"],
      });
    }
  } else if (fx.deathrattleSpawnPower >= 15) {
    spawnVirtualToken(st, ownerSide, { atk: 7, hp: 7, mechanics: ['Taunt'] });
  } else if (fx.deathrattleSpawnPower >= 10) {
    spawnVirtualToken(st, ownerSide, { atk: 2, hp: 3, mechanics: [] });
    spawnVirtualToken(st, ownerSide, { atk: 2, hp: 3, mechanics: [] });
  }
  if (fx.deathrattleDestroyRandomEnemy) {
    const living = enemyBoard.filter((e) => e.hp > 0);
    if (living.length > 1) st.usedRandomLethalAction = true;
    const victim = pickConservativeRandomTarget(living);
    if (victim) victim.hp = 0;
  }
  if (fx.deathrattleAllCharDmg > 0) {
    st.hp -= fx.deathrattleAllCharDmg;
    st.oppHp -= fx.deathrattleAllCharDmg;
    for (const m of st.board) applyVirtualDamage(m, fx.deathrattleAllCharDmg);
    for (const m of st.oppBoard) applyVirtualDamage(m, fx.deathrattleAllCharDmg);
  }
  if (fx.deathrattleTransformAll) {
    st.usedRandomLethalAction = true;
    for (const m of [...st.board, ...st.oppBoard]) {
      if (m.hp > 0) {
        const nc = Math.max(0, (m.cost ?? 1) - 1);
        m.cost = nc;
        m.atk = Math.max(1, nc);
        m.hp = Math.max(1, nc);
        m.baseHP = m.hp;
        m.mechanics = [];
        refreshCardFx(m);
      }
    }
  }
}

function cleanupDeadMinions(st, maxPasses = 8) {
  for (let pass = 0; pass < maxPasses; pass++) {
    const deadMy = st.board.filter((m) => m.hp <= 0);
    const deadOpp = st.oppBoard.filter((m) => m.hp <= 0);
    if (deadMy.length === 0 && deadOpp.length === 0) break;
    st.board = st.board.filter((m) => m.hp > 0);
    st.oppBoard = st.oppBoard.filter((m) => m.hp > 0);
    for (const d of deadMy) resolveDeathrattle(st, d, 'my');
    for (const d of deadOpp) resolveDeathrattle(st, d, 'opp');
  }
}

function resolveBattlecry(st, playedCard) {
  const fx = getCardFx(playedCard);
  if (!fx.flags.hasBattlecry) return;
  const otherAllies = st.board.filter((m) => m.uid !== playedCard.uid && m.hp > 0);

  if (fx.buffDivineShields) {
    for (const ally of otherAllies) {
      if (getCardFx(ally).flags.hasDivineShield) {
        ally.atk += 3;
        ally.hp += 3;
        ally.baseHP += 3;
      }
    }
  }
  if (fx.giveDivineShieldFriendly) {
    const withoutShield = otherAllies.filter((a) => !getCardFx(a).flags.hasDivineShield);
    if (withoutShield.length > 0 && otherAllies.length > 0) {
      const hitProb = withoutShield.length / otherAllies.length;
      const avgTargetAtk = withoutShield.reduce((s, a) => s + a.atk, 0) / withoutShield.length;
      if (hitProb === 1) {
        const target = pickConservativeRandomTarget(withoutShield);
        addMech(target, 'Divine Shield');
        if (avgTargetAtk > target.atk) {
          st.evAdjustment += (avgTargetAtk - target.atk) * 0.55;
        }
      } else {
        st.evAdjustment += hitProb * (3.1 + avgTargetAtk * 0.55);
      }
    }
  }
  if (fx.destroysAllTaunts) {
    for (const m of st.board) {
      if (m.uid !== playedCard.uid && getCardFx(m).flags.hasTaunt) m.hp = 0;
    }
    for (const m of st.oppBoard) {
      if (getCardFx(m).flags.hasTaunt) m.hp = 0;
    }
  }
  if (fx.silencesAll) {
    for (const m of [...st.board, ...st.oppBoard]) {
      if (m.uid !== playedCard.uid) {
        m.mechanics = [];
        refreshCardFx(m);
      }
    }
  }
  if (fx.destroysAllEnemyMinions) {
    const count = st.oppBoard.length;
    for (const m of st.oppBoard) m.hp = 0;
    if (fx.selfDamagePerEnemyKilled > 0) {
      st.hp -= fx.selfDamagePerEnemyKilled * count;
    }
  }
  if (fx.destroysAllMinions) {
    for (const m of st.board) if (m.uid !== playedCard.uid) m.hp = 0;
    for (const m of st.oppBoard) m.hp = 0;
  }
  if (fx.destroysRandomEnemy) {
    if (st.oppBoard.length > 1) st.usedRandomLethalAction = true;
    const victim = pickConservativeRandomTarget(st.oppBoard);
    if (victim) victim.hp = 0;
  }
  if (fx.hasAoeDamage && fx.aoeDamageAmount > 0) {
    if (fx.selfHeroDamage > 0) {
      for (const m of otherAllies) applyVirtualDamage(m, fx.aoeDamageAmount);
    }
    for (const m of st.oppBoard) applyVirtualDamage(m, fx.aoeDamageAmount);
  }
  if (fx.battlecryFaceDamage > 0) {
    st.oppHp -= fx.battlecryFaceDamage;
  }
  if (fx.selfHeroDamage > 0) {
    st.hp -= fx.selfHeroDamage;
  }
  if (fx.battlecryHealOwnHero > 0) {
    triggerHeroHeal(st, 'my', fx.battlecryHealOwnHero);
  }
  if (fx.buffAllAtkAmount > 0) {
    for (const ally of otherAllies) ally.atk += fx.buffAllAtkAmount;
  }
  if (fx.buffAllHpAmount > 0) {
    for (const ally of otherAllies) {
      ally.hp += fx.buffAllHpAmount;
      ally.baseHP += fx.buffAllHpAmount;
    }
  }
  if (fx.buffRandomFriendly) {
    if (otherAllies.length > 0) {
      if (otherAllies.length > 1) st.usedRandomLethalAction = true;
      const target = pickConservativeRandomTarget(otherAllies);
      target.atk += 1;
      target.hp += 1;
      target.baseHP += 1;
    }
  }
  if (fx.buffTaunts) {
    for (const ally of otherAllies) {
      if (getCardFx(ally).flags.hasTaunt) {
        ally.atk += 2;
        ally.hp += 2;
        ally.baseHP += 2;
      }
    }
  }
  if (fx.buffStealths) {
    for (const ally of otherAllies) {
      if (getCardFx(ally).flags.hasStealth) {
        ally.atk += 2;
        ally.hp += 2;
        ally.baseHP += 2;
      }
    }
  }
  if (fx.giveTauntLeftmost) {
    if (otherAllies.length > 0) addMech(otherAllies[0], 'Taunt');
  }
  if (fx.giveStealthLeftmost) {
    if (otherAllies.length > 0) addMech(otherAllies[0], 'Stealth');
  }
  if (fx.cardsAddedToHand > 0) {
    addVirtualDraws(st, fx.cardsAddedToHand, 'my');
  }
  if (fx.opponentDraws > 0) {
    addVirtualDraws(st, fx.opponentDraws, 'opp');
  }
  if (fx.battlecrySpawnCount > 0) {
    const spawnSpec =
      fx.battlecrySpawnChargeAtk > 0
        ? { atk: fx.battlecrySpawnChargeAtk, hp: 1, mechanics: ['Charge'] }
        : { atk: 1, hp: 1, mechanics: [] };
    for (let i = 0; i < fx.battlecrySpawnCount; i++) {
      spawnVirtualToken(st, 'my', spawnSpec);
    }
  }
  if (fx.gainsCrystal) {
    st.crystalGainedThisTurn += 1;
    st.maxMp = Math.min(10, st.maxMp + 1);
  }
  if (fx.refreshesHeroPower) {
    st.heroPowerAlreadyUsed = false;
  }
  if (fx.discardsOpponent) {
    if (st.oppHandSize > 0) {
      st.oppHandSize -= 1;
      st.enemyDiscardsThisTurn += 1;
    }
  }
  if (fx.scalesWithHand) {
    const n = st.hand.length;
    playedCard.atk += n;
    playedCard.hp += n;
    playedCard.baseHP += n;
  }
  if (fx.scalesWithBoard) {
    const n = otherAllies.length + st.oppBoard.length;
    playedCard.atk += n;
    playedCard.hp += n;
    playedCard.baseHP += n;
  }
  if (fx.scalesWith1Atk) {
    const n = otherAllies.filter((a) => a.atk === 1).length;
    playedCard.atk += n;
    playedCard.hp += n;
    playedCard.baseHP += n;
  }
  if (fx.setsAllStatsTo3) {
    for (const m of [...st.board, ...st.oppBoard]) {
      m.atk = 3;
      m.hp = 3;
      m.baseHP = 3;
    }
  }
  if (fx.takesControlRandomEnemy) {
    if (st.oppBoard.length > 0 && st.board.length < MAX_BOARD_SIZE) {
      if (st.oppBoard.length > 1) st.usedRandomLethalAction = true;
      const victim = pickConservativeRandomTarget(st.oppBoard);
      st.oppBoard = st.oppBoard.filter((m) => m.uid !== victim.uid);
      victim.state = 'SLEEP';
      st.board.push(victim);
    }
  }
  if (fx.confusesRandomEnemy) {
    if (st.oppBoard.length > 0 && st.board.length < MAX_BOARD_SIZE) {
      if (st.oppBoard.length > 1) st.usedRandomLethalAction = true;
      const victim = pickConservativeRandomTarget(st.oppBoard);
      st.oppBoard = st.oppBoard.filter((m) => m.uid !== victim.uid);
      victim.state = 'IDLE';
      addMech(victim, 'Confused');
      st.board.push(victim);
    }
  }
  if (fx.returnsFriendlyToHand) {
    if (otherAllies.length > 0) {
      const bounced = pickConservativeRandomTarget(otherAllies);
      st.board = st.board.filter((m) => m.uid !== bounced.uid);
      addVirtualDraws(st, 1, 'my');
    }
  }
}

function applyVirtualAction(prevState, action, stepIndex) {
  const st = cloneVirtualState(prevState);

  if (action.type === 'PLAY_CARD') {
    const idx = st.hand.findIndex((c) => c.uid === action.sourceId);
    if (idx === -1) return null;
    const card = st.hand.splice(idx, 1)[0];
    if (card.cost > st.mp || st.board.length >= MAX_BOARD_SIZE) return null;

    const cardFx = getCardFx(card);
    st.mp -= card.cost;
    st.manaSpentThisTurn += card.cost;

    for (const ally of st.board) {
      if (getCardFx(ally).triggersOnCardPlay) {
        ally.atk += 1;
        ally.hp += 1;
        ally.baseHP += 1;
      }
    }

    card.state = cardFx.flags.hasCharge ? 'IDLE' : 'SLEEP';
    st.board.push(card);

    // Talent ShieldProtection: restore HP when playing a Taunt card
    if ((st.talentSpec?.healOnPlayTaunt ?? 0) > 0 && cardFx.flags.hasTaunt) {
      triggerHeroHeal(st, 'my', st.talentSpec.healOnPlayTaunt);
    }

    resolveBattlecry(st, card);
    cleanupDeadMinions(st);

    if (cardFx.cardsAddedToHand > 0 && stepIndex === 0) {
      st.earlyDrawBonus += 0.35;
    }
    return st;
  }

  if (action.type === 'HERO_POWER') {
    if (st.heroPowerAlreadyUsed || st.mp < HERO_POWER_COST) return null;
    st.mp -= HERO_POWER_COST;
    st.manaSpentThisTurn += HERO_POWER_COST;
    st.heroPowerAlreadyUsed = true;

    const hpSpec = st.heroPowerSpec ?? getHeroPowerSpec(st.heroClass);
    switch (hpSpec.key) {
      case 'warrior':
        spawnVirtualToken(st, 'my', { atk: 1, hp: 2, mechanics: ['Taunt'] });
        break;
      case 'paladin':
        spawnVirtualToken(st, 'my', { atk: 1, hp: 1, mechanics: ['Divine Shield'] });
        break;
      case 'rogue':
        spawnVirtualToken(st, 'my', { atk: 2, hp: 1, mechanics: ['Charge', 'Stealth'] });
        break;
      case 'shaman':
        spawnVirtualToken(st, 'my', {
          atk: 0,
          hp: 1,
          mechanics: ["At the end of your turn, deal 2 to the opponent's hero"],
        });
        break;
      case 'druid':
        spawnVirtualToken(st, 'my', { atk: 1, hp: 1, mechanics: [] });
        triggerHeroHeal(st, 'my', hpSpec.healsOwnHero);
        break;
      case 'priest':
        if (st.board.length > 0) {
          if (st.board.length > 1) st.usedRandomLethalAction = true;
          const target = pickConservativeRandomTarget(st.board);
          target.atk += hpSpec.buffsRandomAllyAtk;
          target.hp += hpSpec.buffsRandomAllyHp;
          target.baseHP += hpSpec.buffsRandomAllyHp;
        }
        break;
      case 'hunter':
        addVirtualDraws(st, hpSpec.drawsCard, 'my');
        if (stepIndex === 0) st.earlyDrawBonus += 0.35;
        break;
      case 'warlock':
        st.oppHp -= hpSpec.faceDamage;
        triggerHeroHeal(st, 'my', hpSpec.healsOwnHero);
        break;
      case 'demonhunter':
        if (st.oppBoard.length === 0) {
          st.oppHp -= hpSpec.emptyBoardHeroDmg;
        } else if (st.oppBoard.length === 1) {
          applyVirtualDamage(st.oppBoard[0], hpSpec.singleMinionDmg);
        } else {
          applyVirtualDamage(st.oppBoard[0], hpSpec.edgeMinionDmg);
          applyVirtualDamage(st.oppBoard[st.oppBoard.length - 1], hpSpec.edgeMinionDmg);
        }
        break;
      case 'mage':
        if (st.oppBoard.length === 0) {
          st.oppHp -= hpSpec.randomEnemyDamage;
        } else {
          st.usedRandomLethalAction = true;
          const targets = st.oppBoard.length + 1;
          const facePings = Math.floor(hpSpec.randomEnemyDamage / targets);
          st.oppHp -= facePings;
          let rem = hpSpec.randomEnemyDamage - facePings;
          let cursor = 0;
          let guard = 0;
          while (rem > 0 && guard < 12) {
            guard += 1;
            const living = st.oppBoard.filter((m) => m.hp > 0);
            if (living.length === 0) {
              st.oppHp -= rem;
              break;
            }
            const m = living[cursor % living.length];
            applyVirtualDamage(m, 1);
            rem -= 1;
            cursor += 1;
          }
        }
        break;
      default:
        spawnVirtualToken(st, 'my', { atk: 1, hp: 1, mechanics: ['Divine Shield'] });
        break;
    }

    // Talent Restorer: restore HP on Hero Power
    if ((st.talentSpec?.healOnHeroPower ?? 0) > 0) {
      triggerHeroHeal(st, 'my', st.talentSpec.healOnHeroPower);
    }

    for (const ally of st.board) {
      if (ally.hp <= 0) continue;
      const afx = getCardFx(ally);
      if (!afx.triggersOnHeroPower) continue;
      if (afx.heroPowerAoeDmg > 0) {
        st.oppHp -= afx.heroPowerAoeDmg;
        for (const e of st.oppBoard) applyVirtualDamage(e, afx.heroPowerAoeDmg);
      }
      if (afx.heroPowerLeech > 0) {
        st.oppHp -= afx.heroPowerLeech;
        triggerHeroHeal(st, 'my', afx.heroPowerLeech);
      }
    }

    cleanupDeadMinions(st);
    return st;
  }

  if (action.type === 'ATTACK') {
    const attacker = st.board.find((m) => m.uid === action.sourceId);
    if (!attacker || !canCardAttack(attacker)) return null;

    const enemyTaunts = st.oppBoard.filter(isTauntActive);
    if (action.targetId === 0) {
      if (enemyTaunts.length > 0) return null;
      removeMech(attacker, 'stealth');
      attacker.state = 'SLEEP';
      st.oppHp -= attacker.atk;
      return st;
    }

    const target = st.oppBoard.find((m) => m.uid === action.targetId);
    if (!target || getCardFx(target).flags.hasStealth) return null;
    if (enemyTaunts.length > 0 && !isTauntActive(target)) return null;

    removeMech(attacker, 'stealth');
    attacker.state = 'SLEEP';

    const atkDmg = attacker.atk;
    const defDmg = target.atk;

    applyVirtualDamage(target, atkDmg);
    applyVirtualDamage(attacker, defDmg);

    const attackerFx = getCardFx(attacker);
    if (target.hp <= 0 && attacker.hp > 0 && attackerFx.gainsOnKill) {
      attacker.atk += 1;
      attacker.hp += 2;
      attacker.baseHP += 2;
    }

    if (attacker.hp <= 0 && attackerFx.deathrattleDraw > 0 && stepIndex === 0) {
      st.earlyDrawBonus += 0.45;
    }

    cleanupDeadMinions(st);
    return st;
  }

  return st;
}

// --- Heuristic Board Evaluation (Deck-Adaptive) ---

function getSpecialThreatScore(card, isEnemy, st, profile) {
  const fx = getCardFx(card);
  let bonus = 0;

  if (fx.startOfTurnBoardWipe) {
    bonus += isEnemy ? 8.5 + st.board.length * 4.2 : st.oppBoard.length * 2.5 - st.board.length * 2.0;
  }
  if (fx.startOfTurnFaceDamage > 0) {
    bonus += fx.startOfTurnFaceDamage >= 3 ? 5.8 : 4.2;
  }
  if (fx.startOfTurnSpawnTaunt) {
    bonus += 6.0;
  }
  if (fx.startOfTurnSelfBuff) {
    bonus += 4.5;
  }
  if (fx.startOfTurnAllyHpBuff) {
    bonus += 1.8;
  }
  if (fx.reducesHandCost) {
    bonus += 6.2;
  }
  if (fx.endOfTurnEnemyAoeDmg > 0) {
    // #93 is extra deadly against Divine Shield / wide boards
    bonus += isEnemy && profile.wantsDivineShields ? 7.4 : 6.0;
  }
  if (fx.endOfTurnFaceDamage > 0) {
    bonus += 4.0;
  }
  if (fx.triggersOnHeroPower) {
    // #60/#61/#62 are priority #1 targets (especially enemy Mage/Warlock AoE/Leech engines!)
    const isAoeEngine = fx.heroPowerAoeDmg > 0;
    bonus += isEnemy
      ? isAoeEngine
        ? 6.4 + (profile.wantsDivineShields ? 1.8 : 0)
        : 5.2
      : 4.4;
  }
  if (fx.triggersOnCardPlay) {
    bonus += 3.8;
  }
  if (fx.triggersOnOwnHeroHeal) {
    bonus += fx.ownHeroHealGain >= 2 ? 5.0 : 3.2;
  }
  if (fx.triggersOnOppHeroHeal) {
    // #109 is huge against healing classes when protected in Stealth!
    const healMatchup = isEnemy ? false : profile.oppIsHealer;
    bonus += healMatchup ? 4.4 : 2.2;
  }
  if (fx.gainsOnKill) {
    bonus += 2.3;
  }
  if (fx.flags.hasDeathrattle) {
    if (fx.deathrattleSpawnPower >= 15) bonus += 7.8;
    else if (fx.deathrattleSpawnPower >= 10) bonus += 4.8;
    else if (fx.deathrattleSpawnChargeAtk === 3) bonus += 4.6;
    else if (fx.deathrattleSummon71Count > 0) bonus += 4.0;
    else if (fx.deathrattleDestroyRandomEnemy) bonus += 3.8;
    else if (fx.deathrattleBuffAllies > 0) bonus += 3.0;
    else if (fx.deathrattleDraw > 0) bonus += 2.4;
    else if (fx.deathrattleSpawnChargeAtk === 2) bonus += 2.3;
    else if (fx.deathrattleOppHeroDmg > 0) bonus += 2.0;
    else if (fx.healsOwnOnDeath > 0 && fx.healsOpponentOnDeath === 0) bonus += 2.4;
    else if (fx.healsOpponentOnDeath > 0 && fx.healsOwnOnDeath === 0) bonus -= 2.4;
  }

  return bonus;
}

function evaluateMinion(card, isEnemy, st, w, profile) {
  const fx = getCardFx(card);
  const flags = fx.flags;
  const effectiveAtk = flags.cannotAttack ? card.atk * (1 - w.cannotAttackPenalty) : card.atk;
  let val = w.minionBaseBonus + effectiveAtk * w.atkWeight + card.hp * w.hpWeight;

  const hasDS = flags.hasDivineShield;
  const hasStealth = flags.hasStealth;
  const tauntActive = isTauntActive(card);

  if (hasDS) {
    const dsSyn =
      !isEnemy && profile.wantsDivineShields ? (profile.hasShieldBuffInHand ? w.divineShieldSynergyBonus : 0.45) : 0;
    val += w.divineShieldBonus + effectiveAtk * 0.55 + dsSyn;
  } else if (!hasStealth && card.hp === 1) {
    const myHeroKey = (st.heroPowerSpec ?? getHeroPowerSpec(st.heroClass)).key;
    const oppIsPingClass = isEnemy ? myHeroKey === 'mage' || myHeroKey === 'demonhunter' : profile.oppIsPingClass;
    val -= w.fragileOneHpPenalty + (oppIsPingClass ? w.fragilePingClassExtra : 0);
  }

  // Correction #102: a Stealthed Taunt does not protect the hero until Stealth breaks
  if (tauntActive) {
    const ownerHp = isEnemy ? st.oppHp : st.hp;
    const urgency = ownerHp <= 12 ? w.tauntLowHpMultiplier : ownerHp <= 20 ? 1.5 : 1.0;
    const tauntSyn = !isEnemy && profile.wantsTaunts ? (profile.hasTauntBuffInHand ? w.tauntSynergyBonus : 0.35) : 0;
    val += (w.tauntBaseBonus + card.hp * 0.25) * urgency + tauntSyn;
  }

  if (hasStealth) {
    const stealthSyn =
      !isEnemy && profile.wantsStealth ? (profile.hasStealthBuffInHand ? w.stealthSynergyBonus : 0.45) : 0;
    val += w.stealthBonus + effectiveAtk * 0.25 + stealthSyn;
  }

  // Dynamic synergy for 1-attack allies when #52 is in hand
  if (!isEnemy && profile.hasOneAtkChargeInHand && card.atk === 1) {
    val += 0.65;
  }

  val += getSpecialThreatScore(card, isEnemy, st, profile);

  // Confused ally returns to opponent at END_TURN -> keeping it alive hurts us
  if (!isEnemy && flags.hasConfused) {
    val = -val * 0.85 - w.confusedOwnEndTurnPenalty;
  }

  return val;
}

function projectEndOfTurnEffects(st) {
  let eotEnemyDamage = 0;
  let eotBoardAoe = 0;
  let eotCostReduction = 0;
  for (const m of st.board) {
    const fx = getCardFx(m);
    if (fx.endOfTurnEnemyAoeDmg > 0) {
      eotEnemyDamage += fx.endOfTurnEnemyAoeDmg;
      eotBoardAoe += fx.endOfTurnEnemyAoeDmg;
    }
    if (fx.endOfTurnFaceDamage > 0) {
      eotEnemyDamage += fx.endOfTurnFaceDamage;
    }
    if (fx.reducesHandCost) {
      eotCostReduction += st.hand.length;
    }
  }
  return { eotEnemyDamage, eotBoardAoe, eotCostReduction };
}

function computeOppHeroPowerReach(st, myTauntSoak) {
  const oppKey = (st.oppHeroPowerSpec ?? getHeroPowerSpec(st.oppHeroClass)).key;
  switch (oppKey) {
    case 'warlock':
      return 2;
    case 'shaman':
      return 2;
    case 'demonhunter':
      return st.board.length === 0 ? 3 : 0;
    case 'rogue':
      return myTauntSoak > 0 ? 0 : 2;
    case 'mage':
      return st.board.length === 0 ? 3 : 3 / (st.board.length + 1);
    default:
      return 0;
  }
}

function computeMyHeroPowerReach(st, oppHasTaunt) {
  const myKey = (st.heroPowerSpec ?? getHeroPowerSpec(st.heroClass)).key;
  switch (myKey) {
    case 'warlock':
      return 2;
    case 'shaman':
      return 2;
    case 'demonhunter':
      return st.oppBoard.length === 0 ? 3 : 0;
    case 'rogue':
      return oppHasTaunt ? 0 : 2;
    case 'mage':
      return st.oppBoard.length === 0 ? 3 : 1;
    default:
      return 0;
  }
}

export function evaluateState(st, weights = DEFAULT_WEIGHTS, cachedProfile = null) {
  const w = weights;
  const profile = cachedProfile ?? detectArchetypeProfile(st);
  const { eotEnemyDamage, eotBoardAoe, eotCostReduction } = projectEndOfTurnEffects(st);

  if (st.hp <= 0) {
    return st.oppHp <= 0 ? -25000 : SELF_LETHAL_PENALTY;
  }

  const effectiveOppHp = st.oppHp - eotEnemyDamage;
  if (effectiveOppHp <= 0) {
    if (isEotSelfLethal(st, eotBoardAoe)) {
      return -25000;
    }
    const randomDiscount = st.usedRandomLethalAction ? -15000 : 0;
    return LETHAL_SCORE + randomDiscount + (10 - effectiveOppHp) * 50 + st.hp * 10;
  }

  // Board value & combat totals
  let myBoardScore = 0;
  let mySurvivingAtk = 0;
  let myTauntSoak = 0;
  let myFragileCount = 0;

  let oppAttackerSum = 0;
  let oppAttackerCount = 0;
  for (const e of st.oppBoard) {
    if (!getCardFx(e).flags.cannotAttack && e.atk > 0) {
      oppAttackerSum += e.atk;
      oppAttackerCount += 1;
    }
  }
  const avgOppAtk = oppAttackerCount > 0 ? oppAttackerSum / oppAttackerCount : 2.5;

  for (const m of st.board) {
    const mFlags = getCardFx(m).flags;
    myBoardScore += evaluateMinion(m, false, st, w, profile);
    if (!mFlags.cannotAttack && !mFlags.hasConfused) {
      mySurvivingAtk += m.atk;
    }
    if (isTauntActive(m)) {
      myTauntSoak += m.hp + (mFlags.hasDivineShield ? avgOppAtk : 0);
    }
    if (m.hp <= 2 && !mFlags.hasStealth) {
      myFragileCount += 1;
    }
  }

  let oppBoardScore = 0;
  let oppVisibleAtk = 0;
  let oppHasDoomsayer = false;
  let oppHasTaunt = false;
  for (const e of st.oppBoard) {
    let effE = e;
    if (eotBoardAoe > 0) {
      effE = cloneCard(e);
      applyVirtualDamage(effE, eotBoardAoe);
      if (effE.hp <= 0) continue;
    }
    const eFx = getCardFx(effE);
    oppBoardScore += evaluateMinion(effE, true, st, w, profile);
    if (!eFx.flags.cannotAttack) {
      oppVisibleAtk += effE.atk;
    }
    if (eFx.startOfTurnBoardWipe) {
      oppHasDoomsayer = true;
    }
    if (isTauntActive(effE)) {
      oppHasTaunt = true;
    }
  }

  if (oppHasDoomsayer && st.board.length > 0) {
    myBoardScore *= 0.2;
  }

  // Adaptive face / survival weights based on detected deck style
  const faceStyleMult = profile.isAggroBurnDeck ? 1.12 : profile.isControlDeck ? 0.85 : 1.0;
  const survivalStyleMult = profile.isControlDeck ? 1.15 : 1.0;

  const oppHpLost = st.oppMaxHp - effectiveOppHp;
  const oppUrgency = effectiveOppHp <= 10 ? w.enemyLowHpUrgencyBonus : effectiveOppHp <= 18 ? 1.35 : 1.0;
  const faceScore = oppHpLost * w.enemyHpDamageWeight * faceStyleMult * oppUrgency;

  const ownHpDeficit = st.maxHp - st.hp;
  const ownUrgency = st.hp <= 10 ? w.ownLowHpSurvivalMultiplier : st.hp <= 18 ? 1.55 : 1.0;
  const survivalScore = -ownHpDeficit * w.ownHpWeight * survivalStyleMult * ownUrgency;

  const oppReach = computeOppHeroPowerReach(st, myTauntSoak);
  const incomingFaceThreat = Math.max(0, oppVisibleAtk - myTauntSoak) + oppReach;
  let dangerPenalty = 0;
  if (incomingFaceThreat >= st.hp) {
    dangerPenalty -= w.lethalThreatPenalty + (incomingFaceThreat - st.hp) * 2.5;
  } else if (incomingFaceThreat >= st.hp - 5) {
    dangerPenalty -= w.nearLethalThreatPenalty;
  }

  // 2-turn lethal setup clock ("Who's the Beatdown?")
  let setupClockBonus = 0;
  if (!oppHasDoomsayer && incomingFaceThreat < st.hp && !oppHasTaunt) {
    const nextTurnMp = Math.min(10, st.maxMp + 1);
    let handBurstNextTurn = 0;
    let remMp = nextTurnMp;
    for (const c of st.hand) {
      if (c.cost <= remMp) {
        const cfx = getCardFx(c);
        if (cfx.flags.hasCharge) {
          handBurstNextTurn += c.atk;
          remMp -= c.cost;
        } else if (cfx.battlecryFaceDamage >= 2) {
          handBurstNextTurn += cfx.battlecryFaceDamage;
          remMp -= c.cost;
        }
      }
    }
    const myNextTurnDamage = mySurvivingAtk + handBurstNextTurn + computeMyHeroPowerReach(st, false);
    if (myNextTurnDamage >= effectiveOppHp) {
      setupClockBonus += w.twoTurnLethalSetupBonus;
    }
  }

  // Anti-AoE overextension guard (e.g. vs Mage Restorer at >= 5 MP when already ahead & low on cards)
  let overextendPenalty = 0;
  if (
    w.antiAoeOverextendPenalty > 0 &&
    profile.oppIsAoeControl &&
    st.maxMp >= 4 &&
    myFragileCount >= 4 &&
    myBoardScore > oppBoardScore + 8 &&
    st.hand.length + st.cardsDrawnThisTurn <= 2
  ) {
    overextendPenalty -= (myFragileCount - 3) * w.antiAoeOverextendPenalty;
  }

  // Hand, opponent mill/draw (#104) & adaptive situational holding values
  const handCardVal = profile.isControlDeck ? w.cardInHandValue * 1.12 : w.cardInHandValue;
  let handScore = (st.hand.length + st.cardsDrawnThisTurn) * handCardVal;
  handScore -= st.cardsBurnedThisTurn * w.burnCardPenalty;
  handScore += st.enemyDiscardsThisTurn * (handCardVal * 1.1);
  handScore += (st.oppCardsBurnedThisTurn ?? 0) * (handCardVal * 0.9);
  handScore -= (st.oppCardsGainedThisTurn ?? 0) * (handCardVal * 0.85);
  handScore += st.crystalGainedThisTurn * w.crystalGainValue;
  handScore += eotCostReduction * w.costReductionPerCardValue;

  let oppTauntCount = 0;
  for (const m of st.oppBoard) {
    if (getCardFx(m).flags.hasTaunt) oppTauntCount += 1;
  }
  let myShieldCount = 0;
  let myTauntCount = 0;
  let myStealthCount = 0;
  let myOneAtkCount = 0;
  for (const m of st.board) {
    const mf = getCardFx(m).flags;
    if (mf.hasDivineShield) myShieldCount += 1;
    if (mf.hasTaunt) myTauntCount += 1;
    if (mf.hasStealth) myStealthCount += 1;
    if (m.atk === 1) myOneAtkCount += 1;
  }

  for (const c of st.hand) {
    const cfx = getCardFx(c);
    if (cfx.destroysAllTaunts && oppTauntCount === 0) {
      handScore += w.holdTechTauntDestroyerBonus;
    } else if (cfx.buffDivineShields && myShieldCount < 2) {
      handScore += w.holdDivineShieldBuffBonus;
    } else if (cfx.buffTaunts && myTauntCount < 2) {
      handScore += w.holdTauntBuffBonus;
    } else if (cfx.buffStealths && myStealthCount < 2) {
      handScore += w.holdStealthBuffBonus;
    } else if (cfx.hasAoeDamage && cfx.selfHeroDamage === 0 && st.oppBoard.length <= 1) {
      handScore += w.holdAoeClearBonus;
    } else if (cfx.silencesAll && st.oppBoard.length <= 1) {
      handScore += w.holdSilenceBonus;
    } else if ((cfx.destroysAllMinions || cfx.destroysAllEnemyMinions) && st.oppBoard.length <= 2) {
      handScore += w.holdBoardClearBonus;
    } else if (cfx.scalesWith1Atk && myOneAtkCount === 0 && st.maxMp >= 2) {
      handScore += w.holdOneAtkChargeBonus;
    }
  }

  const efficiencyScore = st.manaSpentThisTurn * w.manaSpentBonus + st.earlyDrawBonus + st.evAdjustment;

  return (
    myBoardScore -
    oppBoardScore * (w.enemyBoardThreatMultiplier ?? 1.08) +
    faceScore +
    survivalScore +
    dangerPenalty +
    setupClockBonus +
    overextendPenalty +
    handScore +
    efficiencyScore
  );
}

// --- Fast 2-Ply Opponent Counter-Response Simulation ---

/**
 * Simulates a realistic fast 1-turn opponent response from our candidate end-of-turn state:
 * 1. Applies our EOT triggers & returns our Confused minions to opponent.
 * 2. Applies opponent start-of-turn triggers (#50 Doomsayer, #37/#38 burn, #49 taunt, #82/#85).
 * 3. Fires opponent Hero Power (Mage pings, DemonHunter outer pings, Warlock leech, Rogue 2/1, etc.)
 *    PLUS opponent's surviving #60/#61/#62 Hero Power AoE/Leech triggers!
 * 4. Runs smart greedy enemy board trades/face attacks against our surviving minions/hero.
 */
function simulateOpponentCounter(endState, w, profile) {
  const st = cloneVirtualState(endState);

  // 1. Our own End-of-Turn triggers
  const { eotEnemyDamage, eotBoardAoe } = projectEndOfTurnEffects(st);
  st.oppHp -= eotEnemyDamage;
  if (eotBoardAoe > 0) {
    for (const e of st.oppBoard) applyVirtualDamage(e, eotBoardAoe);
    cleanupDeadMinions(st);
  }
  if (st.hp <= 0) return st.oppHp <= 0 ? -25000 : SELF_LETHAL_PENALTY;
  if (st.oppHp <= 0) return LETHAL_SCORE;

  // Confused allies return to opponent at end of our turn
  const returning = st.board.filter((m) => getCardFx(m).flags.hasConfused);
  if (returning.length > 0) {
    st.board = st.board.filter((m) => !getCardFx(m).flags.hasConfused);
    for (const m of returning) {
      removeMech(m, 'confused');
      if (st.oppBoard.length < MAX_BOARD_SIZE) {
        m.state = 'IDLE';
        st.oppBoard.push(m);
      }
    }
  }

  // 2. Opponent Start-of-Turn triggers
  for (const e of [...st.oppBoard]) {
    if (e.hp <= 0) continue;
    const efx = getCardFx(e);
    if (efx.startOfTurnBoardWipe) {
      for (const x of st.board) x.hp = 0;
      for (const x of st.oppBoard) x.hp = 0;
    }
    if (efx.startOfTurnFaceDamage > 0) {
      st.hp -= efx.startOfTurnFaceDamage;
    }
    if (efx.startOfTurnSpawnTaunt) {
      spawnVirtualToken(st, 'opp', { atk: 2, hp: 2, mechanics: ['Taunt'] });
    }
    if (efx.startOfTurnSelfBuff) {
      e.atk += 1;
      e.hp += 1;
      e.baseHP += 1;
    }
    if (efx.startOfTurnAllyHpBuff && st.oppBoard.length > 0) {
      st.oppBoard[0].hp += 1;
      st.oppBoard[0].baseHP += 1;
    }
  }
  cleanupDeadMinions(st);
  if (st.hp <= 0) return SELF_LETHAL_PENALTY;

  // Wake up opponent's surviving board
  for (const e of st.oppBoard) e.state = 'IDLE';

  // 3. Opponent Hero Power (assume usable when opp next maxMp >= HERO_POWER_COST)
  const oppNextMp = Math.min(10, st.maxMp + 1);
  if (oppNextMp >= HERO_POWER_COST) {
    const oppSpec = st.oppHeroPowerSpec ?? getHeroPowerSpec(st.oppHeroClass);
    // Trigger opponent's #60/#61/#62 Hero Power engines FIRST/ALONGSIDE their Hero Power!
    for (const e of [...st.oppBoard]) {
      if (e.hp <= 0) continue;
      const efx = getCardFx(e);
      if (!efx.triggersOnHeroPower) continue;
      if (efx.heroPowerAoeDmg > 0) {
        st.hp -= efx.heroPowerAoeDmg;
        for (const m of st.board) applyVirtualDamage(m, efx.heroPowerAoeDmg);
      }
      if (efx.heroPowerLeech > 0) {
        st.hp -= efx.heroPowerLeech;
        triggerHeroHeal(st, 'opp', efx.heroPowerLeech);
      }
    }

    switch (oppSpec.key) {
      case 'demonhunter': {
        const living = st.board.filter((m) => m.hp > 0);
        if (living.length === 0) st.hp -= 3;
        else if (living.length === 1) applyVirtualDamage(living[0], 2);
        else {
          applyVirtualDamage(living[0], 1);
          applyVirtualDamage(living[living.length - 1], 1);
        }
        break;
      }
      case 'mage': {
        // Conservative expected impact: Mage's 3 pings hurt fragile 1-HP & Divine Shield minions most
        const living = st.board.filter((m) => m.hp > 0);
        if (living.length === 0) {
          st.hp -= 3;
        } else {
          const targets = living.length + 1;
          const facePings = Math.floor(3 / targets);
          st.hp -= facePings;
          const rem = 3 - facePings;
          const vuln = [...living].sort(
            (a, b) =>
              a.hp + (getCardFx(a).flags.hasDivineShield ? 0.5 : 0) -
              (b.hp + (getCardFx(b).flags.hasDivineShield ? 0.5 : 0))
          );
          for (let p = 0; p < rem; p++) {
            const cur = vuln.filter((m) => m.hp > 0);
            if (cur.length === 0) {
              st.hp -= 1;
            } else {
              applyVirtualDamage(cur[p % cur.length], 1);
            }
          }
        }
        break;
      }
      case 'warlock':
        st.hp -= 2;
        triggerHeroHeal(st, 'opp', 2);
        break;
      case 'rogue':
        spawnVirtualToken(st, 'opp', { atk: 2, hp: 1, mechanics: ['Charge', 'Stealth'] });
        break;
      case 'paladin':
        spawnVirtualToken(st, 'opp', { atk: 1, hp: 1, mechanics: ['Divine Shield'] });
        break;
      case 'warrior':
        spawnVirtualToken(st, 'opp', { atk: 1, hp: 2, mechanics: ['Taunt'] });
        break;
      case 'druid':
        spawnVirtualToken(st, 'opp', { atk: 1, hp: 1, mechanics: [] });
        triggerHeroHeal(st, 'opp', 2);
        break;
      case 'shaman':
        spawnVirtualToken(st, 'opp', {
          atk: 0,
          hp: 1,
          mechanics: ["At the end of your turn, deal 2 to the opponent's hero"],
        });
        break;
      case 'priest':
        if (st.oppBoard.length > 0) {
          st.oppBoard[0].atk += 2;
          st.oppBoard[0].hp += 1;
          st.oppBoard[0].baseHP += 1;
        }
        break;
      default:
        break;
    }

    cleanupDeadMinions(st);
    if (st.hp <= 0) return SELF_LETHAL_PENALTY;
  }

  // 4. Greedy smart opponent attacks (checks opponent board lethal first, else favorable trades / face)
  const attackers = st.oppBoard.filter((e) => e.hp > 0 && canCardAttack(e));
  const myTauntsNow = st.board.filter((m) => m.hp > 0 && isTauntActive(m));
  const totalOppAtk = attackers.reduce((s, a) => s + a.atk, 0);

  if (myTauntsNow.length === 0 && totalOppAtk >= st.hp) {
    return SELF_LETHAL_PENALTY;
  }

  for (const attacker of attackers) {
    if (attacker.hp <= 0) continue;
    const myTaunts = st.board.filter((m) => m.hp > 0 && isTauntActive(m));
    const targetPool =
      myTaunts.length > 0
        ? myTaunts
        : st.board.filter((m) => m.hp > 0 && !getCardFx(m).flags.hasStealth);

    const attackerHasDS = getCardFx(attacker).flags.hasDivineShield;
    let bestTarget = null;
    let bestTradeGain = myTaunts.length > 0 ? -999 : 0.8; // must beat threshold to trade instead of going face

    for (const t of targetPool) {
      const targetHasDS = getCardFx(t).flags.hasDivineShield;
      const killsT = !targetHasDS && attacker.atk >= t.hp;
      const attackerDies = !attackerHasDS && t.atk >= attacker.hp;
      const tVal = t.atk * 2.1 + t.hp * 1.5 + (targetHasDS ? 3 : 0);
      const aVal = attacker.atk * 2.1 + attacker.hp * 1.5 + (attackerHasDS ? 3 : 0);

      let gain = 0;
      if (killsT && !attackerDies) gain = tVal + 2.0; // free kill!
      else if (killsT && attackerDies) gain = tVal - aVal; // trade-up
      else if (targetHasDS && !attackerDies) gain = 2.6; // free shield pop
      else if (myTaunts.length > 0) gain = attacker.atk - (attackerDies ? aVal : 0);

      if (gain > bestTradeGain) {
        bestTradeGain = gain;
        bestTarget = t;
      }
    }

    if (bestTarget) {
      removeMech(attacker, 'stealth');
      const aDmg = attacker.atk;
      const dDmg = bestTarget.atk;
      applyVirtualDamage(bestTarget, aDmg);
      applyVirtualDamage(attacker, dDmg);
      cleanupDeadMinions(st);
    } else if (myTaunts.length === 0) {
      removeMech(attacker, 'stealth');
      st.hp -= attacker.atk;
    }

    if (st.hp <= 0) return SELF_LETHAL_PENALTY;
  }

  // Evaluate resulting post-counter board from our perspective (skip double-counting dangerPenalty)
  return evaluateState(
    st,
    { ...w, lethalThreatPenalty: 0, nearLethalThreatPenalty: 0, enemyBoardThreatMultiplier: 1.0 },
    profile
  );
}

// --- Legal Action Generator ---

function describeCard(card) {
  return getCardShortName(card);
}

function formatActionReason(act, st) {
  if (act.reason) return act.reason;
  if (act.type === 'PLAY_CARD') {
    const card = act.cardRef ?? st.hand.find((c) => c.uid === act.sourceId);
    return card ? `Jouer ${describeCard(card)} (${card.cost} MP)` : 'Jouer une carte';
  }
  if (act.type === 'HERO_POWER') {
    return `Utiliser le pouvoir héroïque (${st.heroClass}, ${HERO_POWER_COST} MP)`;
  }
  if (act.type === 'ATTACK') {
    const attacker = st.board.find((m) => m.uid === act.sourceId);
    if (act.targetId === 0) {
      return `Attaquer le héros adverse avec ${attacker ? describeCard(attacker) : 'votre serviteur'}`;
    }
    const target = st.oppBoard.find((m) => m.uid === act.targetId);
    return `Attaquer ${target ? describeCard(target) : 'une cible'} avec ${attacker ? describeCard(attacker) : 'votre serviteur'}`;
  }
  return 'Terminer le tour';
}

export function getLegalActions(st, includeReasons = true) {
  const actions = [];

  if (st.board.length < MAX_BOARD_SIZE) {
    const seenCardKey = new Set();
    for (const card of st.hand) {
      if (card.cost <= st.mp) {
        const key = `${card.id}|${card.cost}|${card.atk}|${card.hp}`;
        if (seenCardKey.has(key)) continue;
        seenCardKey.add(key);
        actions.push({
          type: 'PLAY_CARD',
          sourceId: card.uid,
          targetId: null,
          cardRef: card,
          reason: includeReasons ? `Jouer ${describeCard(card)} (${card.cost} MP)` : '',
        });
      }
    }
  }

  const myHpSpec = st.heroPowerSpec ?? getHeroPowerSpec(st.heroClass);
  const oppHpSpec = st.oppHeroPowerSpec ?? getHeroPowerSpec(st.oppHeroClass);

  if (!st.heroPowerAlreadyUsed && st.mp >= HERO_POWER_COST) {
    const hasHpSynergy =
      st.board.some((m) => getCardFx(m).triggersOnHeroPower) ||
      ((st.talentSpec?.healOnHeroPower ?? 0) > 0 && st.hp < st.maxHp);
    const isBoardFullSummon =
      myHpSpec.spawns > 0 && myHpSpec.healsOwnHero === 0 && st.board.length >= MAX_BOARD_SIZE && !hasHpSynergy;
    const isEmptyPriestBuff = myHpSpec.buffsRandomAllyAtk > 0 && st.board.length === 0 && !hasHpSynergy;
    const isFullHandHunter =
      myHpSpec.drawsCard > 0 && st.hand.length + st.cardsDrawnThisTurn >= MAX_HAND_SIZE && !hasHpSynergy;
    if (!isBoardFullSummon && !isEmptyPriestBuff && !isFullHandHunter) {
      actions.push({
        type: 'HERO_POWER',
        sourceId: null,
        targetId: null,
        reason: includeReasons ? `Utiliser le pouvoir héroïque (${st.heroClass}, ${HERO_POWER_COST} MP)` : '',
      });
    }
  }

  const enemyTaunts = st.oppBoard.filter(isTauntActive);
  const validEnemyMinions =
    enemyTaunts.length > 0 ? enemyTaunts : st.oppBoard.filter((m) => !getCardFx(m).flags.hasStealth);
  const canHitFace = enemyTaunts.length === 0;

  // Positional sensitivity checks: avoid deduplicating distinct positional roles
  const oppIsDH = oppHpSpec.key === 'demonhunter';
  const myIsDH = myHpSpec.key === 'demonhunter';
  const hasLeftmostSynergy =
    st.hand.some((c) => {
      const fx = getCardFx(c);
      return fx.giveTauntLeftmost || fx.giveStealthLeftmost || fx.startOfTurnAllyHpBuff;
    }) || st.board.some((m) => getCardFx(m).startOfTurnAllyHpBuff);
  const oppHasPos85 = st.oppBoard.some((e) => getCardFx(e).startOfTurnAllyHpBuff);

  const oppIndexByUid = myIsDH || oppHasPos85 ? new Map(st.oppBoard.map((e, idx) => [e.uid, idx])) : null;
  const myBoardLen = st.board.length;
  const oppBoardLen = st.oppBoard.length;

  const seenAttackers = new Set();
  for (let i = 0; i < myBoardLen; i++) {
    const attacker = st.board[i];
    if (!canCardAttack(attacker)) continue;

    let atkPosTag = '';
    if (hasLeftmostSynergy && i <= 1) atkPosTag += `P${i}`;
    if (oppIsDH) atkPosTag += i === 0 ? 'L' : i === myBoardLen - 1 ? 'R' : 'M';

    const atkKey = `${attacker.id}|${attacker.atk}|${attacker.hp}|${attacker.mechanics.join(',')}|${atkPosTag}`;
    if (seenAttackers.has(atkKey)) continue;
    seenAttackers.add(atkKey);

    if (canHitFace) {
      actions.push({
        type: 'ATTACK',
        sourceId: attacker.uid,
        targetId: 0,
        reason: includeReasons ? `Attaquer le héros adverse avec ${describeCard(attacker)}` : '',
      });
    }

    const seenTargets = new Set();
    for (const target of validEnemyMinions) {
      let tPosTag = '';
      if (oppIndexByUid) {
        const oppIdx = oppIndexByUid.get(target.uid);
        if (myIsDH) tPosTag += oppIdx === 0 ? 'L' : oppIdx === oppBoardLen - 1 ? 'R' : 'M';
        if (oppHasPos85 && oppIdx <= 1) tPosTag += `P${oppIdx}`;
      }
      const tKey = `${target.id}|${target.atk}|${target.hp}|${target.mechanics.join(',')}|${tPosTag}`;
      if (seenTargets.has(tKey)) continue;
      seenTargets.add(tKey);
      actions.push({
        type: 'ATTACK',
        sourceId: attacker.uid,
        targetId: target.uid,
        reason: includeReasons ? `Attaquer ${describeCard(target)} avec ${describeCard(attacker)}` : '',
      });
    }
  }

  return actions;
}

// --- Dedicated Fast Multi-Step Guaranteed Lethal Solver ---

function estimateUpperBoundBurst(st) {
  let maxDmg = 0;
  let idleCount = 0;
  let boardHpTriggerDmg = 0;
  let readyHealScalerGain = 0;
  let hasHealSource = false;

  for (const m of st.board) {
    const fx = getCardFx(m);
    const canAtk = canCardAttack(m);
    if (canAtk) {
      maxDmg += m.atk;
      idleCount += 1;
      if (fx.triggersOnOwnHeroHeal) {
        readyHealScalerGain += fx.ownHeroHealGain || 1;
      }
    }
    maxDmg += fx.endOfTurnEnemyAoeDmg;
    maxDmg += fx.endOfTurnFaceDamage;
    maxDmg += fx.deathrattleOppHeroDmg;
    maxDmg += fx.deathrattleAllCharDmg;
    if (fx.deathrattleBuffAllies > 0) maxDmg += idleCount * fx.deathrattleBuffAllies;
    maxDmg += fx.deathrattleSpawnChargeAtk;
    if (fx.deathrattleSummon71Count > 0) maxDmg += fx.deathrattleSummon71Count * 2;
    if (fx.triggersOnHeroPower) {
      boardHpTriggerDmg += fx.heroPowerAoeDmg + fx.heroPowerLeech;
      if (fx.heroPowerLeech > 0) hasHealSource = true;
    }
  }

  // Enemy #68 (deathrattleAllCharDmg) can also deal damage to opponent hero when sacrificed into
  let maxOppAtk = 0;
  for (const e of st.oppBoard) {
    const efx = getCardFx(e);
    if (e.atk > maxOppAtk) maxOppAtk = e.atk;
    maxDmg += efx.deathrattleAllCharDmg;
  }

  const refreshCosts = [];
  let playableHpTriggerCards = [];
  let healEventsFromHand = 0;

  for (const c of st.hand) {
    if (c.cost > st.mp) continue;
    const fx = getCardFx(c);
    if (fx.flags.hasCharge) {
      maxDmg += c.atk;
      if (fx.triggersOnOwnHeroHeal) {
        readyHealScalerGain += fx.ownHeroHealGain || 1;
      }
    }
    maxDmg += fx.battlecryFaceDamage;
    maxDmg += fx.endOfTurnEnemyAoeDmg;
    if (fx.battlecrySpawnChargeAtk > 0) {
      maxDmg += fx.battlecrySpawnCount * fx.battlecrySpawnChargeAtk;
    }
    if (fx.deathrattleSpawnChargeAtk > 0 && fx.flags.hasCharge) {
      maxDmg += fx.deathrattleSpawnChargeAtk;
    }
    if (fx.buffDivineShields) maxDmg += 3 * Math.max(1, idleCount);
    if (fx.buffAllAtkAmount > 0) maxDmg += fx.buffAllAtkAmount * idleCount;
    if (fx.buffTaunts || fx.buffStealths) maxDmg += 2 * idleCount;
    if (fx.buffRandomFriendly) maxDmg += 1;
    if (fx.scalesWith1Atk) maxDmg += 6;
    if (fx.confusesRandomEnemy) maxDmg += maxOppAtk;
    if (fx.refreshesHeroPower) refreshCosts.push(c.cost);
    if (fx.triggersOnHeroPower) playableHpTriggerCards.push({ cost: c.cost, dmg: fx.heroPowerAoeDmg + fx.heroPowerLeech, leech: fx.heroPowerLeech });
    if (fx.battlecryHealOwnHero > 0 || ((st.talentSpec?.healOnPlayTaunt ?? 0) > 0 && fx.flags.hasTaunt)) {
      healEventsFromHand += 1;
      hasHealSource = true;
    }
  }

  // Hero Power uses including #106 Refresh Hero Power in hand
  refreshCosts.sort((a, b) => a - b);
  let maxHpUses = 0;
  let remMpForHp = st.mp;
  if (!st.heroPowerAlreadyUsed && remMpForHp >= HERO_POWER_COST) {
    maxHpUses = 1;
    remMpForHp -= HERO_POWER_COST;
  }
  for (const rc of refreshCosts) {
    if (rc + HERO_POWER_COST <= remMpForHp) {
      maxHpUses += 1;
      remMpForHp -= rc + HERO_POWER_COST;
    }
  }

  if (maxHpUses > 0) {
    const hpSpec = st.heroPowerSpec ?? getHeroPowerSpec(st.heroClass);
    const minMpForOneHp = !st.heroPowerAlreadyUsed
      ? HERO_POWER_COST
      : refreshCosts.length > 0
        ? refreshCosts[0] + HERO_POWER_COST
        : Infinity;

    let handHpTriggerDmg = 0;
    for (const trig of playableHpTriggerCards) {
      if (trig.cost + minMpForOneHp <= st.mp) {
        handHpTriggerDmg += trig.dmg;
        if (trig.leech > 0) hasHealSource = true;
      }
    }

    const hpHealsHero = hpSpec.healsOwnHero > 0 || (st.talentSpec?.healOnHeroPower ?? 0) > 0;
    if (hpHealsHero) hasHealSource = true;
    const healPerHpUse = st.hp < st.maxHp && (hpHealsHero || hasHealSource) ? readyHealScalerGain * 2 : 0;

    maxDmg += maxHpUses * (3 + boardHpTriggerDmg + handHpTriggerDmg + healPerHpUse);
  }

  if (st.hp < st.maxHp && readyHealScalerGain > 0 && healEventsFromHand > 0) {
    maxDmg += readyHealScalerGain * healEventsFromHand;
  }

  return maxDmg;
}

function isLethalRelevantAction(st, act) {
  if (act.type === 'ATTACK') {
    if (act.targetId === 0) return true;
    const target = st.oppBoard.find((m) => m.uid === act.targetId);
    const attacker = st.board.find((m) => m.uid === act.sourceId);
    if (target && isTauntActive(target)) return true;
    // Allow attacking enemy #68 (deals 2 to all characters on death) even without Taunt
    if (target && getCardFx(target).deathrattleAllCharDmg > 0) return true;
    if (attacker) {
      const afx = getCardFx(attacker);
      if (
        afx.deathrattleOppHeroDmg > 0 ||
        afx.deathrattleAllCharDmg > 0 ||
        afx.deathrattleBuffAllies > 0 ||
        afx.deathrattleSpawnChargeAtk > 0 ||
        afx.deathrattleSummon71Count > 0
      ) {
        return true;
      }
    }
    return false;
  }

  if (act.type === 'HERO_POWER') {
    if (st.board.some((m) => getCardFx(m).triggersOnHeroPower)) return true;
    const hpSpec = st.heroPowerSpec ?? getHeroPowerSpec(st.heroClass);
    if (['warlock', 'rogue', 'demonhunter', 'mage', 'shaman', 'priest'].includes(hpSpec.key)) return true;
    // Also allow if #60/#61/#62 is playable in hand (e.g. combined with #106 refresh)
    if (st.hand.some((c) => getCardFx(c).triggersOnHeroPower && c.cost + HERO_POWER_COST <= st.mp)) return true;
    // Also allow if Restorer / healing Hero Power buffs a ready #51/#107/#108 attacker
    const hpHealsOwn = (st.talentSpec?.healOnHeroPower ?? 0) > 0 || hpSpec.healsOwnHero > 0;
    if (hpHealsOwn && st.hp < st.maxHp && st.board.some((m) => canCardAttack(m) && getCardFx(m).triggersOnOwnHeroHeal)) {
      return true;
    }
    return false;
  }

  if (act.type === 'PLAY_CARD') {
    const c = act.cardRef;
    if (!c) return false;
    const fx = getCardFx(c);
    if (
      fx.flags.hasCharge ||
      fx.battlecryFaceDamage > 0 ||
      fx.hasAoeDamage ||
      fx.destroysAllTaunts ||
      fx.destroysAllEnemyMinions ||
      fx.destroysAllMinions ||
      fx.destroysRandomEnemy ||
      fx.silencesAll ||
      fx.takesControlRandomEnemy ||
      fx.confusesRandomEnemy ||
      fx.buffAllAtkAmount > 0 ||
      fx.buffDivineShields ||
      fx.buffTaunts ||
      fx.buffStealths ||
      fx.buffRandomFriendly ||
      fx.battlecrySpawnChargeAtk > 0 ||
      fx.triggersOnHeroPower ||
      fx.refreshesHeroPower ||
      fx.endOfTurnEnemyAoeDmg > 0
    ) {
      return true;
    }
    // Heal Battlecry or ShieldProtection Taunt feeding a ready #51/#107/#108 attacker
    if (
      st.hp < st.maxHp &&
      (fx.battlecryHealOwnHero > 0 || ((st.talentSpec?.healOnPlayTaunt ?? 0) > 0 && fx.flags.hasTaunt)) &&
      st.board.some((m) => canCardAttack(m) && getCardFx(m).triggersOnOwnHeroHeal)
    ) {
      return true;
    }
    return false;
  }

  return false;
}

function isEotSelfLethal(st, eotBoardAoe) {
  if (eotBoardAoe <= 0) return false;
  if (!st.oppBoard.some((e) => getCardFx(e).deathrattleAllCharDmg > 0)) return false;
  const check = cloneVirtualState(st);
  for (const e of check.oppBoard) applyVirtualDamage(e, eotBoardAoe);
  cleanupDeadMinions(check);
  return check.hp <= 0;
}

function getPositionalSensitivity(st) {
  const myHpKey = (st.heroPowerSpec ?? getHeroPowerSpec(st.heroClass)).key;
  const oppHpKey = (st.oppHeroPowerSpec ?? getHeroPowerSpec(st.oppHeroClass)).key;
  const myBoardOrderMatters =
    oppHpKey === 'demonhunter' ||
    st.hand.some((c) => {
      const fx = getCardFx(c);
      return fx.giveTauntLeftmost || fx.giveStealthLeftmost || fx.startOfTurnAllyHpBuff;
    }) ||
    st.board.some((m) => getCardFx(m).startOfTurnAllyHpBuff);
  const oppBoardOrderMatters =
    myHpKey === 'demonhunter' || st.oppBoard.some((e) => getCardFx(e).startOfTurnAllyHpBuff);
  return { myBoardOrderMatters, oppBoardOrderMatters };
}

function findGuaranteedLethal(rootState, maxNodes) {
  if (estimateUpperBoundBurst(rootState) < rootState.oppHp) return null;

  const positional = getPositionalSensitivity(rootState);
  const queue = [{ state: rootState, actions: [], priority: rootState.oppHp }];
  const visited = new Set([stateSignature(rootState, positional)]);
  let expanded = 0;

  while (queue.length > 0 && expanded < maxNodes) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].priority < queue[bestIdx].priority) bestIdx = i;
    }
    const node = queue.splice(bestIdx, 1)[0];
    expanded += 1;

    const actions = getLegalActions(node.state, false);
    for (const act of actions) {
      if (!isLethalRelevantAction(node.state, act)) continue;
      const next = applyVirtualAction(node.state, act, node.actions.length);
      if (!next || next.hp <= 0 || next.usedRandomLethalAction) continue;

      const { eotEnemyDamage, eotBoardAoe } = projectEndOfTurnEffects(next);
      const effOppHp = next.oppHp - eotEnemyDamage;
      const seq = [...node.actions, act];

      if (effOppHp <= 0) {
        if (isEotSelfLethal(next, eotBoardAoe)) continue;
        return {
          state: next,
          actions: seq,
          score: LETHAL_SCORE + (10 - effOppHp) * 50 + next.hp * 10,
          isLethal: true,
        };
      }

      if (seq.length >= 10) continue;
      const sig = stateSignature(next, positional);
      if (visited.has(sig)) continue;
      visited.add(sig);

      const tauntHp = next.oppBoard
        .filter(isTauntActive)
        .reduce((s, m) => s + m.hp + (getCardFx(m).flags.hasDivineShield ? 3 : 0), 0);
      queue.push({ state: next, actions: seq, priority: effOppHp + tauntHp * 0.7 + seq.length * 0.25 });
    }
  }
  return null;
}

function isComboSetupAction(act) {
  if (act.type !== 'PLAY_CARD' || !act.cardRef) return false;
  const fx = getCardFx(act.cardRef);
  return Boolean(
    fx.hasAoeDamage ||
      fx.buffAllAtkAmount > 0 ||
      fx.buffAllHpAmount > 0 ||
      fx.buffDivineShields ||
      fx.buffTaunts ||
      fx.buffStealths ||
      fx.buffRandomFriendly ||
      fx.triggersOnCardPlay ||
      fx.scalesWithHand ||
      fx.scalesWithBoard ||
      fx.triggersOnOwnHeroHeal ||
      fx.triggersOnHeroPower ||
      fx.refreshesHeroPower ||
      fx.destroysAllTaunts ||
      fx.silencesAll
  );
}

function stateSignature(st, positional = null) {
  // Preserve exact positional order on both boards by default (and whenever positional rules apply:
  // #80, #102, #85, DemonHunter). Only collapse isomorphic play-order permutations when a board
  // has zero positional relevance during search deduplication.
  const bArr = st.board.map((m) => `${m.id}:${m.atk}/${m.hp}:${m.state}:${m.mechanics.join(';')}`);
  if (positional && !positional.myBoardOrderMatters) bArr.sort();
  const b = bArr.join(',');

  const obArr = st.oppBoard.map((m) => `${m.id}:${m.atk}/${m.hp}:${m.mechanics.join(';')}`);
  if (positional && !positional.oppBoardOrderMatters) obArr.sort();
  const ob = obArr.join(',');

  const h = st.hand
    .map((c) => `${c.id}:${c.cost}`)
    .sort()
    .join(',');
  return (
    `${st.hp}|${st.oppHp}|${st.mp}|${st.heroPowerAlreadyUsed ? 1 : 0}|` +
    `${st.cardsDrawnThisTurn}|${st.cardsBurnedThisTurn}|${st.crystalGainedThisTurn}|` +
    `${st.enemyDiscardsThisTurn}|${st.oppCardsGainedThisTurn ?? 0}|${st.oppCardsBurnedThisTurn ?? 0}|` +
    `${st.oppHandSize}|${Math.round((st.evAdjustment ?? 0) * 10)}|${b}|${ob}|${h}`
  );
}

function buildCleanSequence(actions, rootState) {
  const clean = [];
  let cur = rootState;
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    const reason = formatActionReason(a, cur);
    clean.push({
      type: a.type,
      sourceId: a.sourceId,
      targetId: a.targetId,
      reason,
    });
    const next = applyVirtualAction(cur, a, i);
    if (next) cur = next;
  }
  return clean;
}

function refineReason(firstAction, fullSequence, isLethal, rootState) {
  if (!firstAction || firstAction.type === 'END_TURN') {
    return 'Aucune action profitable — terminer le tour';
  }
  const baseReason = formatActionReason(firstAction, rootState);
  if (isLethal) {
    if (firstAction.type === 'ATTACK' && firstAction.targetId === 0) {
      const attacker = rootState.board.find((m) => m.uid === firstAction.sourceId);
      return `Létal garanti : attaquer le héros avec ${attacker ? describeCard(attacker) : 'votre serviteur'}`;
    }
    return `Létal garanti (${fullSequence.length} coups) : ${baseReason}`;
  }

  if (firstAction.type === 'PLAY_CARD') {
    const card = rootState.hand.find((c) => c.uid === firstAction.sourceId);
    if (!card) return baseReason;
    const fx = getCardFx(card);
    if (fx.buffDivineShields) {
      const shields = rootState.board.filter((m) => getCardFx(m).flags.hasDivineShield).length;
      return `Pic de puissance : ${describeCard(card)} (+3/+3 sur ${shields} Bouclier(s))`;
    }
    if (fx.buffStealths) {
      const stCount = rootState.board.filter((m) => getCardFx(m).flags.hasStealth).length;
      return `Synergie Camouflage : ${describeCard(card)} (+2/+2 sur ${stCount} Stealth)`;
    }
    if (fx.buffTaunts) {
      const tCount = rootState.board.filter((m) => getCardFx(m).flags.hasTaunt).length;
      return `Synergie Provocation : ${describeCard(card)} (+2/+2 sur ${tCount} Taunt)`;
    }
    if (fx.destroysAllTaunts) return `Détruire les Provocations (${describeCard(card)})`;
    if (fx.triggersOnHeroPower) return `Préparer la synergie Pouvoir Héroïque (${describeCard(card)})`;
    if (fx.hasAoeDamage) return `Dégâts de zone : ${describeCard(card)}`;
    if (isTauntActive(card) && rootState.hp <= 15) return `Défense prioritaire : ${describeCard(card)}`;
    if (fx.flags.hasCharge) return `Pression immédiate : ${describeCard(card)}`;
    return `Jouer ${describeCard(card)} (${card.cost} MP)`;
  }

  if (firstAction.type === 'ATTACK') {
    const attacker = rootState.board.find((m) => m.uid === firstAction.sourceId);
    if (firstAction.targetId === 0) {
      return `Attaquer le héros avec ${attacker ? describeCard(attacker) : 'votre serviteur'}`;
    }
    const target = rootState.oppBoard.find((m) => m.uid === firstAction.targetId);
    if (attacker && target) {
      const tfx = getCardFx(target);
      if (
        tfx.startOfTurnBoardWipe ||
        tfx.triggersOnHeroPower ||
        tfx.endOfTurnEnemyAoeDmg > 0 ||
        tfx.ownHeroHealGain >= 2 ||
        tfx.startOfTurnSpawnTaunt ||
        tfx.startOfTurnSelfBuff
      ) {
        return `Cible prioritaire : éliminer ${describeCard(target)} avec ${describeCard(attacker)}`;
      }
      return `Échange : ${describeCard(attacker)} -> ${describeCard(target)}`;
    }
  }

  return baseReason;
}

/**
 * Main entry point: evaluates the current turn and recommends the single best next action.
 * Automatically adapts to whatever deck, hero class, and opponent are in gameState.
 *
 * @param {object} gameState - Raw Magix API gameState object
 * @param {object} [options] - Optional overrides: { weights, seenDeckCards }
 * @returns {object|null} Structured move recommendation, or null if not player's turn
 */
export function evaluateBestMove(gameState, options = {}) {
  if (!gameState || !gameState.yourTurn) {
    return null;
  }

  const w = options.weights ? { ...DEFAULT_WEIGHTS, ...options.weights } : DEFAULT_WEIGHTS;
  const seenDeckCards = options.seenDeckCards ?? [];
  const rootState = createVirtualState(gameState);
  const profile = detectArchetypeProfile(rootState, seenDeckCards);

  // 1. Fast dedicated guaranteed lethal check before general beam search
  const lethalLine = findGuaranteedLethal(rootState, w.lethalMaxNodes);
  if (lethalLine && lethalLine.actions.length > 0) {
    const cleanSequence = buildCleanSequence(lethalLine.actions, rootState);
    const first = cleanSequence[0];
    return {
      type: first.type,
      sourceId: first.sourceId,
      targetId: first.targetId,
      reason: refineReason(first, cleanSequence, true, rootState),
      score: Number(lethalLine.score.toFixed(2)),
      isLethal: true,
      sequence: cleanSequence,
    };
  }

  // 2. Full turn-sequence beam search collecting top terminal candidates
  const positional = getPositionalSensitivity(rootState);
  const rootScore = evaluateState(rootState, w, profile);
  const rootNode = {
    state: rootState,
    actions: [],
    score: rootScore,
    isLethal: rootScore >= LETHAL_SCORE,
  };

  let bestNode = rootNode;
  const terminalPool = new Map([[stateSignature(rootState, positional), rootNode]]);
  let frontier = [rootNode];

  for (let depth = 0; depth < w.maxDepth; depth++) {
    if (frontier.length === 0) break;

    const nextCandidates = [];
    const comboReserve = [];
    const seen = new Set();

    for (const node of frontier) {
      if (node.isLethal) continue;

      const legalActions = getLegalActions(node.state, false);
      if (legalActions.length === 0) continue;

      const scoredChildren = [];
      for (const act of legalActions) {
        const nextState = applyVirtualAction(node.state, act, depth);
        if (!nextState || nextState.hp <= 0) continue;

        const score = evaluateState(nextState, w, profile);
        const isLethal = score >= LETHAL_SCORE && !nextState.usedRandomLethalAction;
        scoredChildren.push({
          state: nextState,
          actions: [...node.actions, act],
          score,
          isLethal,
          isSetup: isComboSetupAction(act),
        });
      }

      scoredChildren.sort((a, b) => b.score - a.score);
      const limited = scoredChildren.slice(0, w.maxBranchingPerState);

      for (const child of limited) {
        if (
          child.score > bestNode.score ||
          (child.isLethal && bestNode.isLethal && child.actions.length < bestNode.actions.length)
        ) {
          bestNode = child;
        }

        const sig = stateSignature(child.state, positional);
        const existing = terminalPool.get(sig);
        if (!existing || child.score > existing.score) {
          terminalPool.set(sig, child);
        }

        if (!child.isLethal && !seen.has(sig)) {
          seen.add(sig);
          nextCandidates.push(child);
          if (child.isSetup) comboReserve.push(child);
        }
      }
    }

    if (bestNode.isLethal) break;

    nextCandidates.sort((a, b) => b.score - a.score);
    const chosen = nextCandidates.slice(0, w.beamWidth);
    if (comboReserve.length > 0) {
      const chosenSet = new Set(chosen);
      comboReserve.sort((a, b) => b.score - a.score);
      let added = 0;
      for (const c of comboReserve) {
        if (!chosenSet.has(c) && added < 3) {
          chosen.push(c);
          added += 1;
        }
      }
    }
    frontier = chosen;
  }

  // 3. 2-Ply Opponent Counter-Response reranking on top K terminal candidates
  const counterK = w.counterSimTopK ?? 0;
  const counterW = w.counterSimWeight ?? 0;
  let effectiveRootScore = rootScore;

  if (!bestNode.isLethal && counterK > 0 && counterW > 0) {
    const topCandidates = [...terminalPool.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, counterK);

    // Ensure root ("do nothing / end turn") is always included for apples-to-apples comparison
    if (!topCandidates.includes(rootNode)) {
      topCandidates.push(rootNode);
    }

    let bestBlended = -Infinity;
    for (const cand of topCandidates) {
      const counterScore = simulateOpponentCounter(cand.state, w, profile);
      const blended = (1 - counterW) * cand.score + counterW * counterScore;
      if (cand === rootNode) effectiveRootScore = blended;
      if (blended > bestBlended) {
        bestBlended = blended;
        bestNode = { ...cand, score: blended };
      }
    }
  }

  const shouldEndTurn =
    bestNode.actions.length === 0 || (!bestNode.isLethal && bestNode.score <= effectiveRootScore + 0.05);

  if (shouldEndTurn) {
    return {
      type: 'END_TURN',
      sourceId: null,
      targetId: null,
      reason: refineReason(null, [], false, rootState),
      score: Number(effectiveRootScore.toFixed(2)),
      isLethal: false,
      sequence: [{ type: 'END_TURN', sourceId: null, targetId: null, reason: 'Terminer le tour' }],
    };
  }

  const cleanSequence = buildCleanSequence(bestNode.actions, rootState);
  const first = cleanSequence[0];

  return {
    type: first.type,
    sourceId: first.sourceId,
    targetId: first.targetId,
    reason: refineReason(first, cleanSequence, bestNode.isLethal, rootState),
    score: Number(bestNode.score.toFixed(2)),
    isLethal: bestNode.isLethal,
    sequence: cleanSequence,
  };
}

/**
 * Optional UI helper: computes legal plays, attackers, targets, best move highlights,
 * full recommended sequence, and best legal target for each ready attacker.
 *
 * @param {object} gameState - Raw Magix API gameState object
 * @param {Array<object>} [seenDeckCards=[]] - Cards observed from the player's deck so far
 * @param {object} [options={}] - Optional overrides passed to evaluateBestMove
 */
export function getSmartMoveHints(gameState, seenDeckCards = [], options = {}) {
  const empty = {
    legalPlays: new Set(),
    legalAttackers: new Set(),
    legalTargets: new Set(),
    canUseHeroPower: false,
    canEndTurn: false,
    noActionsLeft: false,
    bestMove: null,
    bestTargetByAttacker: new Map(),
    sequence: [],
    deckContext: analyzeDeckContext(gameState, seenDeckCards),
  };

  if (!gameState || !gameState.yourTurn) {
    return empty;
  }

  const w = options.weights ? { ...DEFAULT_WEIGHTS, ...options.weights } : DEFAULT_WEIGHTS;
  const rootState = createVirtualState(gameState);
  const profile = detectArchetypeProfile(rootState, seenDeckCards);
  const recommendation = evaluateBestMove(gameState, { ...options, seenDeckCards });

  const legalPlays = new Set();
  if (rootState.board.length < MAX_BOARD_SIZE) {
    for (const card of rootState.hand) {
      if (card.cost <= rootState.mp) {
        legalPlays.add(card.uid);
      }
    }
  }

  const readyAttackers = rootState.board.filter(canCardAttack);
  const legalAttackers = new Set(readyAttackers.map((c) => c.uid));

  const enemyTaunts = rootState.oppBoard.filter(isTauntActive);
  const validEnemyMinions =
    enemyTaunts.length > 0 ? enemyTaunts : rootState.oppBoard.filter((m) => !getCardFx(m).flags.hasStealth);

  const legalTargets = new Set();
  for (const enemy of validEnemyMinions) {
    legalTargets.add(enemy.uid);
  }
  if (enemyTaunts.length === 0) {
    legalTargets.add(0);
  }

  const canUseHeroPower = !rootState.heroPowerAlreadyUsed && rootState.mp >= HERO_POWER_COST;

  // Populate bestTargetByAttacker from best sequence first (if target is immediately legal),
  // then evaluate remaining ready attackers via 1-step applyVirtualAction + evaluateState.
  const bestTargetByAttacker = new Map();
  const sequence = recommendation?.sequence ?? [];
  for (const step of sequence) {
    if (
      step.type === 'ATTACK' &&
      legalAttackers.has(step.sourceId) &&
      legalTargets.has(step.targetId) &&
      !bestTargetByAttacker.has(step.sourceId)
    ) {
      bestTargetByAttacker.set(step.sourceId, step.targetId);
    }
  }

  if (legalTargets.size > 0) {
    for (const attacker of readyAttackers) {
      if (bestTargetByAttacker.has(attacker.uid)) continue;
      let bestTargetId = null;
      let bestScore = -Infinity;
      for (const targetId of legalTargets) {
        const nextState = applyVirtualAction(
          rootState,
          { type: 'ATTACK', sourceId: attacker.uid, targetId },
          0
        );
        if (!nextState) continue;
        const score = evaluateState(nextState, w, profile);
        if (score > bestScore) {
          bestScore = score;
          bestTargetId = targetId;
        }
      }
      if (bestTargetId !== null) {
        bestTargetByAttacker.set(attacker.uid, bestTargetId);
      }
    }
  }

  const bestMove = recommendation
    ? {
        type: recommendation.type === 'PLAY_CARD' ? 'PLAY' : recommendation.type,
        cardUid: recommendation.type === 'PLAY_CARD' ? recommendation.sourceId : null,
        attackerUid: recommendation.type === 'ATTACK' ? recommendation.sourceId : null,
        targetUid: recommendation.type === 'ATTACK' ? recommendation.targetId : null,
        sourceId: recommendation.sourceId,
        targetId: recommendation.targetId,
        reason: recommendation.reason,
        score: recommendation.score,
        isLethal: recommendation.isLethal,
      }
    : null;

  return {
    legalPlays,
    legalAttackers,
    legalTargets,
    canUseHeroPower,
    canEndTurn: true,
    noActionsLeft: legalPlays.size === 0 && legalAttackers.size === 0 && !canUseHeroPower,
    bestMove,
    bestTargetByAttacker,
    sequence,
    deckContext: {
      archetypeKey: profile.archetypeKey,
      archetype: profile.archetype,
      heroTraits: rootState.heroPowerSpec,
      avgCost: profile.avgCost,
      observedCount: profile.observedCount,
      deckKnowledgePct: profile.deckKnowledgePct,
      synergies: profile.synergies,
    },
  };
}
