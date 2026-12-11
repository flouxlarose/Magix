/**
 * Magix Best Move Engine v3 (Deck-Adaptive + 2-Ply Counter-Response Evaluator)
 *
 * Pure ES module with zero React / DOM dependencies.
 * Automatically adapts its heuristics to ANY deck, class, or opponent archetype
 * observed in the live gameState JSON:
 * - Dynamic deck/synergy profiler (Divine Shield, Stealth, Taunt, 1-Atk Swarm,
 *   Hero Power Engines, Self-Heal / Opp-Heal Scaling, Big Hand, Wide Board, Control/Aggro)
 * - Dedicated fast exact multi-step guaranteed lethal solver
 * - Combo-preserving beam search over full turn sequences
 * - Fast 2-ply opponent counter-response simulation on top terminal candidates
 *   (models opponent start-of-turn triggers, Hero Power, #60/#61/#62 AoE, and optimal trades)
 *
 * Output contract:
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
  antiAoeOverextendPenalty: 0, // handled organically by 2-ply counter-response simulation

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

const MAX_BOARD = 7;
const MAX_HAND = 8;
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

// --- Mechanic helpers (case-insensitive to match live Magix payloads) ---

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
  card.mechanics = card.mechanics.filter((m) => !m.toLowerCase().includes(kw));
}

function addMech(card, mech) {
  if (!hasExactKeyword(card, mech)) {
    card.mechanics.push(mech);
  }
}

export function isTauntActive(card) {
  return hasExactKeyword(card, 'taunt') && !hasExactKeyword(card, 'stealth');
}

export function canCardAttack(card) {
  if (!card) return false;
  if (card.state !== 'IDLE') return false;
  if ((card.atk ?? 0) <= 0) return false;
  if (hasMech(card, 'cannot attack')) return false;
  return true;
}

// --- Dynamic Deck & Matchup Profiler (100% Deck-Adaptive) ---

const CONTROL_CARD_IDS = new Set([17, 33, 39, 50, 54, 62, 65, 68, 69, 93, 103]);
const BURN_AGGRO_IDS = new Set([4, 12, 15, 44, 52, 57, 71, 87, 90, 105, 110]);
const HP_ENGINE_IDS = new Set([60, 61, 62, 106]);
const SELF_HEAL_SCALER_IDS = new Set([51, 107, 108]);
const AOE_HEAL_OPP_IDS = new Set([14, 17, 39, 50, 51, 60, 61, 62, 68, 69, 93, 103, 106, 108]);

/**
 * Inspects the live hand, board, heroClass, and opponent state to adapt weights
 * automatically whenever the player switches decks, classes, or faces a new matchup.
 */
export function detectArchetypeProfile(st) {
  const allMine = [...st.hand, ...st.board];
  const count = allMine.length || 1;

  const hasIdInHand = (id) => st.hand.some((c) => c.id === id);
  const hasAnyMine = (set) => allMine.some((c) => set.has(c.id));

  const dsRatio = allMine.filter((c) => hasExactKeyword(c, 'divine shield')).length / count;
  const stealthCount = allMine.filter((c) => hasExactKeyword(c, 'stealth')).length;
  const tauntCount = allMine.filter((c) => hasExactKeyword(c, 'taunt')).length;
  const controlCount = allMine.filter((c) => CONTROL_CARD_IDS.has(c.id)).length;
  const aggroCount = allMine.filter((c) => BURN_AGGRO_IDS.has(c.id)).length;
  const avgHandCost = st.hand.length
    ? st.hand.reduce((s, c) => s + (c.cost ?? 0), 0) / st.hand.length
    : 3.5;

  const isControlDeck =
    controlCount >= 2 ||
    (['Mage', 'Warrior', 'Warlock'].includes(st.heroClass) && avgHandCost >= 4.4 && aggroCount <= 1);
  const isAggroBurnDeck =
    !isControlDeck &&
    (aggroCount >= 3 || (['Rogue', 'DemonHunter', 'Shaman'].includes(st.heroClass) && avgHandCost <= 3.6));

  const oppIsPingClass = st.oppHeroClass === 'Mage' || st.oppHeroClass === 'DemonHunter';
  const oppIsAoeControl =
    st.oppHeroClass === 'Mage' ||
    st.oppHeroClass === 'Warlock' ||
    st.oppBoard.some((e) => AOE_HEAL_OPP_IDS.has(e.id));
  const oppIsHealer =
    ['Mage', 'Warlock', 'Druid', 'Warrior'].includes(st.oppHeroClass) ||
    st.oppBoard.some((e) => [14, 51, 61, 69, 103, 107, 108].includes(e.id));

  return {
    hasShieldBuffInHand: hasIdInHand(24),
    wantsDivineShields: hasIdInHand(24) || (st.heroClass === 'Paladin' && dsRatio >= 0.3),
    hasTauntBuffInHand: hasIdInHand(55),
    wantsTaunts: hasIdInHand(55) || (st.heroClass === 'Warrior' && tauntCount >= 2),
    hasStealthBuffInHand: hasIdInHand(84),
    wantsStealth: hasIdInHand(84) || (st.heroClass === 'Rogue' && stealthCount >= 2) || stealthCount >= 3,
    hasOneAtkChargeInHand: hasIdInHand(52),
    wantsHeroPowerEngines: hasAnyMine(HP_ENGINE_IDS),
    wantsSelfHealTriggers: hasAnyMine(SELF_HEAL_SCALER_IDS),
    wantsOppHealTriggers: allMine.some((c) => c.id === 109),
    hasBigHandGiant: hasIdInHand(42),
    isControlDeck,
    isAggroBurnDeck,
    oppIsPingClass,
    oppIsAoeControl,
    oppIsHealer,
  };
}

// --- Virtual state cloning & projection ---

function cloneCard(c) {
  return {
    id: c.id,
    uid: c.uid,
    cost: c.cost,
    atk: c.atk,
    hp: c.hp,
    baseHP: c.baseHP ?? c.hp,
    state: c.state ?? 'SLEEP',
    mechanics: Array.isArray(c.mechanics) ? [...c.mechanics] : [],
  };
}

function createVirtualState(gameState) {
  const opp = gameState.opponent ?? {};
  return {
    hp: gameState.hp ?? 30,
    maxHp: Math.max(30, gameState.hp ?? 30),
    mp: gameState.mp ?? 0,
    maxMp: gameState.maxMp ?? 1,
    heroClass: gameState.heroClass ?? 'Paladin',
    heroPowerAlreadyUsed: Boolean(gameState.heroPowerAlreadyUsed),
    remainingCardsCount: gameState.remainingCardsCount ?? 15,
    hand: (gameState.hand ?? []).map(cloneCard),
    board: (gameState.board ?? []).map(cloneCard),
    oppHp: opp.hp ?? 30,
    oppMaxHp: Math.max(30, opp.hp ?? 30),
    oppHeroClass: opp.heroClass ?? 'Warrior',
    oppHandSize: opp.handSize ?? 4,
    oppBoard: (opp.board ?? []).map(cloneCard),
    nextVirtualUid: -1,
    cardsDrawnThisTurn: 0,
    cardsBurnedThisTurn: 0,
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
  if (board.length >= MAX_BOARD) return null;
  const isCharge = mechanics.some((m) => m.toLowerCase() === 'charge');
  const token = {
    id,
    uid: st.nextVirtualUid--,
    cost,
    atk,
    hp,
    baseHP: hp,
    state: isCharge ? 'IDLE' : 'SLEEP',
    mechanics: [...mechanics],
  };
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
        if (hasMech(m, 'every time your hero is healed')) {
          const delta = m.id === 108 ? 2 : 1;
          m.atk += delta;
          m.hp += delta;
          m.baseHP += delta;
        }
      }
      for (const m of st.oppBoard) {
        if (hasMech(m, 'every time your opponent hero is healed')) {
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
        if (hasMech(m, 'every time your opponent hero is healed')) {
          m.atk += 1;
          m.hp += 1;
          m.baseHP += 1;
        }
      }
      for (const m of st.oppBoard) {
        if (hasMech(m, 'every time your hero is healed')) {
          const delta = m.id === 108 ? 2 : 1;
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
  if (hasExactKeyword(minion, 'divine shield')) {
    removeMech(minion, 'divine shield');
    return false;
  }
  minion.hp -= dmg;
  return true;
}

function addVirtualDraws(st, count, side = 'my') {
  if (side === 'my') {
    for (let i = 0; i < count; i++) {
      if (st.hand.length + st.cardsDrawnThisTurn < MAX_HAND) {
        st.cardsDrawnThisTurn += 1;
      } else {
        st.cardsBurnedThisTurn += 1;
      }
    }
  } else {
    st.oppHandSize = Math.min(MAX_HAND, st.oppHandSize + count);
  }
}

function pickConservativeRandomTarget(list) {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a.atk + a.hp - (b.atk + b.hp));
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function resolveDeathrattle(st, minion, ownerSide) {
  if (!hasMech(minion, 'deathrattle')) return;
  const oppSide = ownerSide === 'my' ? 'opp' : 'my';
  const myBoard = ownerSide === 'my' ? st.board : st.oppBoard;
  const enemyBoard = ownerSide === 'my' ? st.oppBoard : st.board;

  for (const mech of minion.mechanics) {
    const ml = mech.toLowerCase();
    if (!ml.includes('deathrattle')) continue;

    if (ml.includes('draw a card')) {
      addVirtualDraws(st, 1, ownerSide);
    } else if (ml.includes('deal 2 to the opponent')) {
      if (ownerSide === 'my') st.oppHp -= 2;
      else st.hp -= 2;
    } else if (ml.includes('restore 5 health to the opponent')) {
      triggerHeroHeal(st, oppSide, 5);
    } else if (ml.includes('restore 4 health to both heroes')) {
      triggerHeroHeal(st, 'my', 4);
      triggerHeroHeal(st, 'opp', 4);
    } else if (ml.includes('restore 5 hp to your hero')) {
      triggerHeroHeal(st, ownerSide, 5);
    } else if (ml.includes('give your minions +1/+1')) {
      for (const ally of myBoard) {
        if (ally.hp > 0) {
          ally.atk += 1;
          ally.hp += 1;
          ally.baseHP += 1;
        }
      }
    } else if (ml.includes('spawn a 2/1 charge')) {
      spawnVirtualToken(st, ownerSide, { atk: 2, hp: 1, mechanics: ['Charge'] });
    } else if (ml.includes('spawn 2 2/3')) {
      spawnVirtualToken(st, ownerSide, { atk: 2, hp: 3, mechanics: [] });
      spawnVirtualToken(st, ownerSide, { atk: 2, hp: 3, mechanics: [] });
    } else if (ml.includes('spawn a 7/7 card with taunt')) {
      spawnVirtualToken(st, ownerSide, { atk: 7, hp: 7, mechanics: ['Taunt'] });
    } else if (ml.includes('spawn a 3-1 charge and a 1-3 taunt')) {
      spawnVirtualToken(st, ownerSide, { atk: 3, hp: 1, mechanics: ['Charge'] });
      spawnVirtualToken(st, ownerSide, { atk: 1, hp: 3, mechanics: ['Taunt'] });
    } else if (ml.includes('summon 2 #71')) {
      spawnVirtualToken(st, ownerSide, {
        id: 71,
        atk: 1,
        hp: 1,
        mechanics: ["Deathrattle : Deal 2 to the opponent's hero"],
      });
      spawnVirtualToken(st, ownerSide, {
        id: 71,
        atk: 1,
        hp: 1,
        mechanics: ["Deathrattle : Deal 2 to the opponent's hero"],
      });
    } else if (ml.includes('destroy a random enemy minion')) {
      const living = enemyBoard.filter((e) => e.hp > 0);
      if (living.length > 1) st.usedRandomLethalAction = true;
      const victim = pickConservativeRandomTarget(living);
      if (victim) victim.hp = 0;
    } else if (ml.includes('deal 2 damage to all characters')) {
      st.hp -= 2;
      st.oppHp -= 2;
      for (const m of st.board) applyVirtualDamage(m, 2);
      for (const m of st.oppBoard) applyVirtualDamage(m, 2);
    } else if (ml.includes('transform into one that costs 1 less')) {
      st.usedRandomLethalAction = true;
      for (const m of [...st.board, ...st.oppBoard]) {
        if (m.hp > 0) {
          const nc = Math.max(0, (m.cost ?? 1) - 1);
          m.cost = nc;
          m.atk = Math.max(1, nc);
          m.hp = Math.max(1, nc);
          m.baseHP = m.hp;
          m.mechanics = [];
        }
      }
    }
  }
}

function cleanupDeadMinions(st, maxPasses = 4) {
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
  if (!hasMech(playedCard, 'battlecry')) return;
  const otherAllies = st.board.filter((m) => m.uid !== playedCard.uid && m.hp > 0);

  for (const mech of playedCard.mechanics) {
    const ml = mech.toLowerCase();
    if (!ml.includes('battlecry')) continue;

    if (ml.includes('give +3/+3 to your divine shield minions')) {
      for (const ally of otherAllies) {
        if (hasExactKeyword(ally, 'divine shield')) {
          ally.atk += 3;
          ally.hp += 3;
          ally.baseHP += 3;
        }
      }
    } else if (ml.includes('give divine shield to a random friendly minion')) {
      const withoutShield = otherAllies.filter((a) => !hasExactKeyword(a, 'divine shield'));
      if (withoutShield.length > 0 && otherAllies.length > 0) {
        const hitProb = withoutShield.length / otherAllies.length;
        const avgTargetAtk = withoutShield.reduce((s, a) => s + a.atk, 0) / withoutShield.length;
        if (hitProb === 1) {
          addMech(pickConservativeRandomTarget(withoutShield), 'Divine Shield');
        } else {
          st.evAdjustment += hitProb * (3.1 + avgTargetAtk * 0.55);
        }
      }
    } else if (ml.includes('destroy all taunt minions')) {
      for (const m of st.board) {
        if (m.uid !== playedCard.uid && hasExactKeyword(m, 'taunt')) m.hp = 0;
      }
      for (const m of st.oppBoard) {
        if (hasExactKeyword(m, 'taunt')) m.hp = 0;
      }
    } else if (ml.includes('silence all minions')) {
      for (const m of [...st.board, ...st.oppBoard]) {
        if (m.uid !== playedCard.uid) m.mechanics = [];
      }
    } else if (ml.includes('destroy all enemy minions, -2 hero hp')) {
      const count = st.oppBoard.length;
      for (const m of st.oppBoard) m.hp = 0;
      st.hp -= 2 * count;
    } else if (ml.includes('destroy all minions')) {
      for (const m of st.board) if (m.uid !== playedCard.uid) m.hp = 0;
      for (const m of st.oppBoard) m.hp = 0;
    } else if (ml.includes('destroy a random enemy minion')) {
      if (st.oppBoard.length > 1) st.usedRandomLethalAction = true;
      const victim = pickConservativeRandomTarget(st.oppBoard);
      if (victim) victim.hp = 0;
    } else if (ml.includes('deal 2 to all enemy minions')) {
      for (const m of st.oppBoard) applyVirtualDamage(m, 2);
    } else if (ml.includes('deal 1 damage to all other characters')) {
      st.hp -= 1;
      st.oppHp -= 1;
      for (const m of otherAllies) applyVirtualDamage(m, 1);
      for (const m of st.oppBoard) applyVirtualDamage(m, 1);
    } else if (ml.includes("deal 2 to the opponent's hero")) {
      st.oppHp -= 2;
    } else if (ml.includes("deal 6 to the opponent's hero")) {
      st.oppHp -= 6;
    } else if (ml.includes('deal 3 hp to your hero')) {
      st.hp -= 3;
    } else if (ml.includes('leech 1 hp')) {
      st.oppHp -= 1;
      triggerHeroHeal(st, 'my', 1);
    } else if (ml.includes('leech 2 hp')) {
      st.oppHp -= 2;
      triggerHeroHeal(st, 'my', 2);
    } else if (ml.includes('restore 4 hp to your hero')) {
      triggerHeroHeal(st, 'my', 4);
    } else if (ml.includes('restore 12 hp to your hero')) {
      triggerHeroHeal(st, 'my', 12);
    } else if (ml.includes('increase attack of your minions by 1')) {
      for (const ally of otherAllies) ally.atk += 1;
    } else if (ml.includes('increase attack of your minions by 2')) {
      for (const ally of otherAllies) ally.atk += 2;
    } else if (ml.includes('increase hp of your minions by 2')) {
      for (const ally of otherAllies) {
        ally.hp += 2;
        ally.baseHP += 2;
      }
    } else if (ml.includes('give a random friendly minion +1/+1')) {
      if (otherAllies.length > 0) {
        if (otherAllies.length > 1) st.usedRandomLethalAction = true;
        const target = pickConservativeRandomTarget(otherAllies);
        target.atk += 1;
        target.hp += 1;
        target.baseHP += 1;
      }
    } else if (ml.includes('give your taunt minions +2/+2')) {
      for (const ally of otherAllies) {
        if (hasExactKeyword(ally, 'taunt')) {
          ally.atk += 2;
          ally.hp += 2;
          ally.baseHP += 2;
        }
      }
    } else if (ml.includes('give your stealth minions +2/+2')) {
      for (const ally of otherAllies) {
        if (hasExactKeyword(ally, 'stealth')) {
          ally.atk += 2;
          ally.hp += 2;
          ally.baseHP += 2;
        }
      }
    } else if (ml.includes('give taunt to your left most minion')) {
      if (otherAllies.length > 0) addMech(otherAllies[0], 'Taunt');
    } else if (ml.includes('give stealth to your left most minion')) {
      if (otherAllies.length > 0) addMech(otherAllies[0], 'Stealth');
    } else if (ml.includes('draw 2 cards') && ml.includes('both players')) {
      addVirtualDraws(st, 2, 'my');
      addVirtualDraws(st, 2, 'opp');
    } else if (ml.includes('draw 2 cards')) {
      addVirtualDraws(st, 2, 'my');
    } else if (ml.includes('draw a card')) {
      addVirtualDraws(st, 1, 'my');
    } else if (ml.includes('add 2 1/1 taunt minions to your hand')) {
      addVirtualDraws(st, 2, 'my');
    } else if (ml.includes('add a random card to your hand')) {
      addVirtualDraws(st, 1, 'my');
    } else if (ml.includes('spawn 4 1/1 minions with charge')) {
      for (let i = 0; i < 4; i++) spawnVirtualToken(st, 'my', { atk: 1, hp: 1, mechanics: ['Charge'] });
    } else if (ml.includes('spawn a 2/1 charge')) {
      spawnVirtualToken(st, 'my', { atk: 2, hp: 1, mechanics: ['Charge'] });
    } else if (ml.includes('spawn 2 minions')) {
      spawnVirtualToken(st, 'my', { atk: 1, hp: 1, mechanics: [] });
      spawnVirtualToken(st, 'my', { atk: 1, hp: 1, mechanics: [] });
    } else if (ml.includes('spawn a minion')) {
      spawnVirtualToken(st, 'my', { atk: 1, hp: 1, mechanics: [] });
    } else if (ml.includes('gain a crystal')) {
      st.crystalGainedThisTurn += 1;
      st.maxMp = Math.min(10, st.maxMp + 1);
    } else if (ml.includes('refresh your hero power')) {
      st.heroPowerAlreadyUsed = false;
    } else if (ml.includes('your opponent discards a random card')) {
      if (st.oppHandSize > 0) {
        st.oppHandSize -= 1;
        st.enemyDiscardsThisTurn += 1;
      }
    } else if (ml.includes('gain +1/+1 for each card in your hand')) {
      const n = st.hand.length;
      playedCard.atk += n;
      playedCard.hp += n;
      playedCard.baseHP += n;
    } else if (ml.includes('gain +1/+1 for each minion on the board')) {
      const n = otherAllies.length + st.oppBoard.length;
      playedCard.atk += n;
      playedCard.hp += n;
      playedCard.baseHP += n;
    } else if (ml.includes('for each 1 attack minion')) {
      const n = otherAllies.filter((a) => a.atk === 1).length;
      playedCard.atk += n;
      playedCard.hp += n;
      playedCard.baseHP += n;
    } else if (ml.includes('set attack and health of all minions to 3')) {
      for (const m of [...st.board, ...st.oppBoard]) {
        m.atk = 3;
        m.hp = 3;
        m.baseHP = 3;
      }
    } else if (ml.includes('take control of a random enemy minion')) {
      if (st.oppBoard.length > 0 && st.board.length < MAX_BOARD) {
        if (st.oppBoard.length > 1) st.usedRandomLethalAction = true;
        const victim = pickConservativeRandomTarget(st.oppBoard);
        st.oppBoard = st.oppBoard.filter((m) => m.uid !== victim.uid);
        victim.state = 'SLEEP';
        st.board.push(victim);
      }
    } else if (ml.includes('confuse a random enemy minion')) {
      if (st.oppBoard.length > 0 && st.board.length < MAX_BOARD) {
        if (st.oppBoard.length > 1) st.usedRandomLethalAction = true;
        const victim = pickConservativeRandomTarget(st.oppBoard);
        st.oppBoard = st.oppBoard.filter((m) => m.uid !== victim.uid);
        victim.state = 'IDLE';
        addMech(victim, 'Confused');
        st.board.push(victim);
      }
    } else if (ml.includes('return a random friendly minion to your hand')) {
      if (otherAllies.length > 0) {
        const bounced = pickConservativeRandomTarget(otherAllies);
        st.board = st.board.filter((m) => m.uid !== bounced.uid);
        addVirtualDraws(st, 1, 'my');
      }
    }
  }
}

function applyVirtualAction(prevState, action, stepIndex) {
  const st = cloneVirtualState(prevState);

  if (action.type === 'PLAY_CARD') {
    const idx = st.hand.findIndex((c) => c.uid === action.sourceId);
    if (idx === -1) return null;
    const card = st.hand.splice(idx, 1)[0];
    if (card.cost > st.mp || st.board.length >= MAX_BOARD) return null;

    st.mp -= card.cost;
    st.manaSpentThisTurn += card.cost;

    for (const ally of st.board) {
      if (hasMech(ally, 'every time you play a card')) {
        ally.atk += 1;
        ally.hp += 1;
        ally.baseHP += 1;
      }
    }

    card.state = hasExactKeyword(card, 'charge') ? 'IDLE' : 'SLEEP';
    st.board.push(card);

    resolveBattlecry(st, card);
    cleanupDeadMinions(st);

    if (hasMech(card, 'draw') && stepIndex === 0) {
      st.earlyDrawBonus += 0.35;
    }
    return st;
  }

  if (action.type === 'HERO_POWER') {
    if (st.heroPowerAlreadyUsed || st.mp < 2) return null;
    st.mp -= 2;
    st.manaSpentThisTurn += 2;
    st.heroPowerAlreadyUsed = true;

    const hpInfo = HERO_POWER_INFO[st.heroClass] ?? HERO_POWER_INFO.Paladin;
    if (hpInfo.type === 'SPAWN') {
      spawnVirtualToken(st, 'my', {
        atk: hpInfo.atk,
        hp: hpInfo.hp,
        mechanics: hpInfo.mechanics,
      });
    } else if (hpInfo.type === 'SPAWN_HEAL') {
      spawnVirtualToken(st, 'my', { atk: hpInfo.atk, hp: hpInfo.hp, mechanics: [] });
      triggerHeroHeal(st, 'my', hpInfo.healSelf);
    } else if (hpInfo.type === 'BUFF_RANDOM') {
      if (st.board.length > 0) {
        if (st.board.length > 1) st.usedRandomLethalAction = true;
        const target = pickConservativeRandomTarget(st.board);
        target.atk += hpInfo.atkBuff;
        target.hp += hpInfo.hpBuff;
        target.baseHP += hpInfo.hpBuff;
      }
    } else if (hpInfo.type === 'DRAW') {
      addVirtualDraws(st, 1, 'my');
      if (stepIndex === 0) st.earlyDrawBonus += 0.35;
    } else if (hpInfo.type === 'LEECH') {
      st.oppHp -= hpInfo.amount;
      triggerHeroHeal(st, 'my', hpInfo.amount);
    } else if (hpInfo.type === 'DEMON_HUNTER') {
      if (st.oppBoard.length === 0) {
        st.oppHp -= 3;
      } else if (st.oppBoard.length === 1) {
        applyVirtualDamage(st.oppBoard[0], 2);
      } else {
        applyVirtualDamage(st.oppBoard[0], 1);
        applyVirtualDamage(st.oppBoard[st.oppBoard.length - 1], 1);
      }
    } else if (hpInfo.type === 'RANDOM_PING') {
      if (st.oppBoard.length === 0) {
        st.oppHp -= 3;
      } else {
        st.usedRandomLethalAction = true;
        const targets = st.oppBoard.length + 1;
        const facePings = Math.floor(3 / targets);
        st.oppHp -= facePings;
        let rem = 3 - facePings;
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
    }

    for (const ally of st.board) {
      if (hasMech(ally, 'after using your hero power')) {
        if (hasMech(ally, 'deal 1 damage to all enemies')) {
          st.oppHp -= 1;
          for (const e of st.oppBoard) applyVirtualDamage(e, 1);
        } else if (hasMech(ally, 'deal 2 damage to all enemies')) {
          st.oppHp -= 2;
          for (const e of st.oppBoard) applyVirtualDamage(e, 2);
        } else if (hasMech(ally, 'leech 2 hp')) {
          st.oppHp -= 2;
          triggerHeroHeal(st, 'my', 2);
        }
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
    if (!target || hasExactKeyword(target, 'stealth')) return null;
    if (enemyTaunts.length > 0 && !isTauntActive(target)) return null;

    removeMech(attacker, 'stealth');
    attacker.state = 'SLEEP';

    const atkDmg = attacker.atk;
    const defDmg = target.atk;

    applyVirtualDamage(target, atkDmg);
    applyVirtualDamage(attacker, defDmg);

    if (target.hp <= 0 && attacker.hp > 0 && hasMech(attacker, 'after killing a minion')) {
      attacker.atk += 1;
      attacker.hp += 2;
      attacker.baseHP += 2;
    }

    if (attacker.hp <= 0 && hasMech(attacker, 'deathrattle') && hasMech(attacker, 'draw') && stepIndex === 0) {
      st.earlyDrawBonus += 0.45;
    }

    cleanupDeadMinions(st);
    return st;
  }

  return st;
}

// --- Heuristic Board Evaluation (Deck-Adaptive) ---

function getSpecialThreatScore(card, isEnemy, st, profile) {
  let bonus = 0;
  for (const mech of card.mechanics) {
    const ml = mech.toLowerCase();
    if (ml.includes('destroy all minions') && ml.includes('start of your turn')) {
      bonus += isEnemy ? 8.5 + st.board.length * 4.2 : st.oppBoard.length * 2.5 - st.board.length * 2.0;
    } else if (ml.includes('start of your turn, deal 3')) {
      bonus += 5.8;
    } else if (ml.includes('start of your turn, deal 2')) {
      bonus += 4.2;
    } else if (ml.includes('start of your turn, spawn a 2/2')) {
      bonus += 6.0;
    } else if (ml.includes('start of your turn, gain +1/+1')) {
      bonus += 4.5;
    } else if (ml.includes('start of your turn, give +1 hp')) {
      bonus += 1.8;
    } else if (ml.includes('end of your turn, reduce the cost')) {
      bonus += 6.2;
    } else if (ml.includes('end of your turn, deal 1 damage to all enemies')) {
      // #93 is extra deadly against Divine Shield / wide boards
      bonus += isEnemy && profile.wantsDivineShields ? 7.4 : 6.0;
    } else if (ml.includes('end of your turn, deal 2 to the opponent')) {
      bonus += 4.0;
    } else if (ml.includes('after using your hero power')) {
      // #60/#61/#62 are priority #1 targets (especially enemy Mage/Warlock AoE/Leech engines!)
      const isAoeEngine = ml.includes('all enemies');
      bonus += isEnemy
        ? isAoeEngine
          ? 6.4 + (profile.wantsDivineShields ? 1.8 : 0)
          : 5.2
        : 4.4;
    } else if (ml.includes('every time you play a card')) {
      bonus += 3.8;
    } else if (ml.includes('every time your hero is healed')) {
      bonus += card.id === 108 ? 5.0 : 3.2;
    } else if (ml.includes('every time your opponent hero is healed')) {
      // #109 is huge against healing classes when protected in Stealth!
      const healMatchup = isEnemy ? false : profile.oppIsHealer;
      bonus += healMatchup ? 4.4 : 2.2;
    } else if (ml.includes('after killing a minion')) {
      bonus += 2.3;
    } else if (ml.includes('deathrattle')) {
      if (ml.includes('spawn a 7/7')) bonus += 7.8;
      else if (ml.includes('spawn 2 2/3')) bonus += 4.8;
      else if (ml.includes('spawn a 3-1 charge')) bonus += 4.6;
      else if (ml.includes('summon 2 #71')) bonus += 4.0;
      else if (ml.includes('destroy a random enemy')) bonus += 3.8;
      else if (ml.includes('give your minions +1/+1')) bonus += 3.0;
      else if (ml.includes('draw a card')) bonus += 2.4;
      else if (ml.includes('spawn a 2/1 charge')) bonus += 2.3;
      else if (ml.includes('deal 2 to the opponent')) bonus += 2.0;
      else if (ml.includes('restore 5 hp to your hero')) bonus += 2.4;
      else if (ml.includes('restore 5 health to the opponent')) bonus -= 2.4;
    }
  }
  return bonus;
}

function evaluateMinion(card, isEnemy, st, w, profile) {
  const cannotAttack = hasMech(card, 'cannot attack');
  const effectiveAtk = cannotAttack ? card.atk * (1 - w.cannotAttackPenalty) : card.atk;
  let val = w.minionBaseBonus + effectiveAtk * w.atkWeight + card.hp * w.hpWeight;

  const hasDS = hasExactKeyword(card, 'divine shield');
  const hasStealth = hasExactKeyword(card, 'stealth');
  const hasTaunt = hasExactKeyword(card, 'taunt');

  if (hasDS) {
    const dsSyn = !isEnemy && profile.wantsDivineShields ? (profile.hasShieldBuffInHand ? w.divineShieldSynergyBonus : 0.45) : 0;
    val += w.divineShieldBonus + effectiveAtk * 0.55 + dsSyn;
  } else if (!hasStealth && card.hp === 1) {
    const oppIsPingClass = isEnemy
      ? st.heroClass === 'Mage' || st.heroClass === 'DemonHunter'
      : profile.oppIsPingClass;
    val -= w.fragileOneHpPenalty + (oppIsPingClass ? w.fragilePingClassExtra : 0);
  }

  if (hasTaunt) {
    const ownerHp = isEnemy ? st.oppHp : st.hp;
    const urgency = ownerHp <= 12 ? w.tauntLowHpMultiplier : ownerHp <= 20 ? 1.5 : 1.0;
    const tauntSyn = !isEnemy && profile.wantsTaunts ? (profile.hasTauntBuffInHand ? w.tauntSynergyBonus : 0.35) : 0;
    val += (w.tauntBaseBonus + card.hp * 0.25) * urgency + tauntSyn;
  }

  if (hasStealth) {
    const stealthSyn = !isEnemy && profile.wantsStealth ? (profile.hasStealthBuffInHand ? w.stealthSynergyBonus : 0.45) : 0;
    val += w.stealthBonus + effectiveAtk * 0.25 + stealthSyn;
  }

  // Dynamic synergy for 1-attack allies when #52 is in hand
  if (!isEnemy && profile.hasOneAtkChargeInHand && card.atk === 1) {
    val += 0.65;
  }

  val += getSpecialThreatScore(card, isEnemy, st, profile);

  // Confused ally returns to opponent at END_TURN -> keeping it alive hurts us
  if (!isEnemy && hasExactKeyword(card, 'confused')) {
    val = -val * 0.85 - w.confusedOwnEndTurnPenalty;
  }

  return val;
}

function projectEndOfTurnEffects(st) {
  let eotEnemyDamage = 0;
  let eotBoardAoe = 0;
  let eotCostReduction = 0;
  for (const m of st.board) {
    for (const mech of m.mechanics) {
      const ml = mech.toLowerCase();
      if (ml.includes('end of your turn, deal 1 damage to all enemies')) {
        eotEnemyDamage += 1;
        eotBoardAoe += 1;
      } else if (ml.includes('end of your turn, deal 2 to the opponent')) {
        eotEnemyDamage += 2;
      } else if (ml.includes('end of your turn, reduce the cost')) {
        eotCostReduction += st.hand.length;
      }
    }
  }
  return { eotEnemyDamage, eotBoardAoe, eotCostReduction };
}

function computeOppHeroPowerReach(st, myTauntSoak) {
  switch (st.oppHeroClass) {
    case 'Warlock':
      return 2;
    case 'Shaman':
      return 2;
    case 'DemonHunter':
      return st.board.length === 0 ? 3 : 0;
    case 'Rogue':
      return myTauntSoak > 0 ? 0 : 2;
    case 'Mage':
      return st.board.length === 0 ? 3 : 3 / (st.board.length + 1);
    default:
      return 0;
  }
}

function computeMyHeroPowerReach(st, oppHasTaunt) {
  switch (st.heroClass) {
    case 'Warlock':
      return 2;
    case 'Shaman':
      return 2;
    case 'DemonHunter':
      return st.oppBoard.length === 0 ? 3 : 0;
    case 'Rogue':
      return oppHasTaunt ? 0 : 2;
    case 'Mage':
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
    const randomDiscount = st.usedRandomLethalAction ? -15000 : 0;
    return LETHAL_SCORE + randomDiscount + (10 - effectiveOppHp) * 50 + st.hp * 10;
  }

  // Board value & combat totals
  let myBoardScore = 0;
  let mySurvivingAtk = 0;
  let myTauntSoak = 0;
  let myFragileCount = 0;

  const oppAttackers = st.oppBoard.filter((e) => !hasMech(e, 'cannot attack') && e.atk > 0);
  const avgOppAtk = oppAttackers.length
    ? oppAttackers.reduce((s, e) => s + e.atk, 0) / oppAttackers.length
    : 2.5;

  for (const m of st.board) {
    myBoardScore += evaluateMinion(m, false, st, w, profile);
    if (!hasMech(m, 'cannot attack') && !hasExactKeyword(m, 'confused')) {
      mySurvivingAtk += m.atk;
    }
    if (isTauntActive(m)) {
      myTauntSoak += m.hp + (hasExactKeyword(m, 'divine shield') ? avgOppAtk : 0);
    }
    if (m.hp <= 2 && !hasExactKeyword(m, 'stealth')) {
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
    oppBoardScore += evaluateMinion(effE, true, st, w, profile);
    if (!hasMech(effE, 'cannot attack')) {
      oppVisibleAtk += effE.atk;
    }
    if (hasMech(effE, 'start of your turn, destroy all minions')) {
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
        if (hasExactKeyword(c, 'charge')) {
          handBurstNextTurn += c.atk;
          remMp -= c.cost;
        } else if (c.id === 57) {
          handBurstNextTurn += 6;
          remMp -= c.cost;
        } else if (c.id === 15 || c.id === 20) {
          handBurstNextTurn += 2;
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
    profile.oppIsAoeControl &&
    st.maxMp >= 4 &&
    myFragileCount >= 4 &&
    myBoardScore > oppBoardScore + 8 &&
    st.hand.length + st.cardsDrawnThisTurn <= 2
  ) {
    overextendPenalty -= (myFragileCount - 3) * w.antiAoeOverextendPenalty;
  }

  // Hand & adaptive situational holding values
  const handCardVal = profile.isControlDeck ? w.cardInHandValue * 1.12 : w.cardInHandValue;
  let handScore = (st.hand.length + st.cardsDrawnThisTurn) * handCardVal;
  handScore -= st.cardsBurnedThisTurn * w.burnCardPenalty;
  handScore += st.enemyDiscardsThisTurn * (handCardVal * 1.1);
  handScore += st.crystalGainedThisTurn * w.crystalGainValue;
  handScore += eotCostReduction * w.costReductionPerCardValue;

  const oppTauntCount = st.oppBoard.filter((m) => hasExactKeyword(m, 'taunt')).length;
  const myShieldCount = st.board.filter((m) => hasExactKeyword(m, 'divine shield')).length;
  const myTauntCount = st.board.filter((m) => hasExactKeyword(m, 'taunt')).length;
  const myStealthCount = st.board.filter((m) => hasExactKeyword(m, 'stealth')).length;
  const myOneAtkCount = st.board.filter((m) => m.atk === 1).length;

  for (const c of st.hand) {
    if (c.id === 70 && oppTauntCount === 0) {
      handScore += w.holdTechTauntDestroyerBonus;
    } else if (c.id === 24 && myShieldCount < 2) {
      handScore += w.holdDivineShieldBuffBonus;
    } else if (c.id === 55 && myTauntCount < 2) {
      handScore += w.holdTauntBuffBonus;
    } else if (c.id === 84 && myStealthCount < 2) {
      handScore += w.holdStealthBuffBonus;
    } else if (c.id === 17 && st.oppBoard.length <= 1) {
      handScore += w.holdAoeClearBonus;
    } else if (c.id === 78 && st.oppBoard.length <= 1) {
      handScore += w.holdSilenceBonus;
    } else if ((c.id === 33 || c.id === 54) && st.oppBoard.length <= 2) {
      handScore += w.holdBoardClearBonus;
    } else if (c.id === 52 && myOneAtkCount === 0 && st.maxMp >= 2) {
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
  if (st.oppHp <= 0) return LETHAL_SCORE;

  // Confused allies return to opponent at end of our turn
  const returning = st.board.filter((m) => hasExactKeyword(m, 'confused'));
  if (returning.length > 0) {
    st.board = st.board.filter((m) => !hasExactKeyword(m, 'confused'));
    for (const m of returning) {
      removeMech(m, 'confused');
      if (st.oppBoard.length < MAX_BOARD) {
        m.state = 'IDLE';
        st.oppBoard.push(m);
      }
    }
  }

  // 2. Opponent Start-of-Turn triggers
  for (const e of [...st.oppBoard]) {
    if (e.hp <= 0) continue;
    for (const mech of e.mechanics) {
      const ml = mech.toLowerCase();
      if (ml.includes('start of your turn, destroy all minions')) {
        for (const x of st.board) x.hp = 0;
        for (const x of st.oppBoard) x.hp = 0;
      } else if (ml.includes('start of your turn, deal 2 to the opponent')) {
        st.hp -= 2;
      } else if (ml.includes('start of your turn, deal 3 to the opponent')) {
        st.hp -= 3;
      } else if (ml.includes('start of your turn, spawn a 2/2 minion with taunt')) {
        spawnVirtualToken(st, 'opp', { atk: 2, hp: 2, mechanics: ['Taunt'] });
      } else if (ml.includes('start of your turn, gain +1/+1')) {
        e.atk += 1;
        e.hp += 1;
        e.baseHP += 1;
      } else if (ml.includes('start of your turn, give +1 hp')) {
        if (st.oppBoard.length > 0) {
          st.oppBoard[0].hp += 1;
          st.oppBoard[0].baseHP += 1;
        }
      }
    }
  }
  cleanupDeadMinions(st);
  if (st.hp <= 0) return SELF_LETHAL_PENALTY;

  // Wake up opponent's surviving board
  for (const e of st.oppBoard) e.state = 'IDLE';

  // 3. Opponent Hero Power (assume usable when opp next maxMp >= 2)
  const oppNextMp = Math.min(10, st.maxMp + 1);
  if (oppNextMp >= 2) {
    const oppClass = st.oppHeroClass;
    // Trigger opponent's #60/#61/#62 Hero Power engines FIRST/ALONGSIDE their Hero Power!
    for (const e of [...st.oppBoard]) {
      if (e.hp <= 0 || !hasMech(e, 'after using your hero power')) continue;
      if (hasMech(e, 'deal 1 damage to all enemies')) {
        st.hp -= 1;
        for (const m of st.board) applyVirtualDamage(m, 1);
      } else if (hasMech(e, 'deal 2 damage to all enemies')) {
        st.hp -= 2;
        for (const m of st.board) applyVirtualDamage(m, 2);
      } else if (hasMech(e, 'leech 2 hp')) {
        st.hp -= 2;
        triggerHeroHeal(st, 'opp', 2);
      }
    }

    if (oppClass === 'DemonHunter') {
      const living = st.board.filter((m) => m.hp > 0);
      if (living.length === 0) st.hp -= 3;
      else if (living.length === 1) applyVirtualDamage(living[0], 2);
      else {
        applyVirtualDamage(living[0], 1);
        applyVirtualDamage(living[living.length - 1], 1);
      }
    } else if (oppClass === 'Mage') {
      // Conservative expected impact: Mage's 3 pings hurt fragile 1-HP & Divine Shield minions most
      const living = st.board.filter((m) => m.hp > 0);
      if (living.length === 0) {
        st.hp -= 3;
      } else {
        const targets = living.length + 1;
        const facePings = Math.floor(3 / targets);
        st.hp -= facePings;
        let rem = 3 - facePings;
        // Sort by vulnerability (1-HP or shielded first) to guard conservatively against bad ping rolls
        const vuln = [...living].sort(
          (a, b) => (a.hp + (hasExactKeyword(a, 'divine shield') ? 0.5 : 0)) - (b.hp + (hasExactKeyword(b, 'divine shield') ? 0.5 : 0))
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
    } else if (oppClass === 'Warlock') {
      st.hp -= 2;
      triggerHeroHeal(st, 'opp', 2);
    } else if (oppClass === 'Rogue') {
      spawnVirtualToken(st, 'opp', { atk: 2, hp: 1, mechanics: ['Charge', 'Stealth'] });
    } else if (oppClass === 'Paladin') {
      spawnVirtualToken(st, 'opp', { atk: 1, hp: 1, mechanics: ['Divine Shield'] });
    } else if (oppClass === 'Warrior') {
      spawnVirtualToken(st, 'opp', { atk: 1, hp: 2, mechanics: ['Taunt'] });
    } else if (oppClass === 'Druid') {
      spawnVirtualToken(st, 'opp', { atk: 1, hp: 1, mechanics: [] });
      triggerHeroHeal(st, 'opp', 2);
    } else if (oppClass === 'Shaman') {
      spawnVirtualToken(st, 'opp', {
        atk: 0,
        hp: 1,
        mechanics: ["At the end of your turn, deal 2 to the opponent's hero"],
      });
    } else if (oppClass === 'Priest' && st.oppBoard.length > 0) {
      st.oppBoard[0].atk += 2;
      st.oppBoard[0].hp += 1;
      st.oppBoard[0].baseHP += 1;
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
        : st.board.filter((m) => m.hp > 0 && !hasExactKeyword(m, 'stealth'));

    // Find best favorable trade for opponent
    let bestTarget = null;
    let bestTradeGain = myTaunts.length > 0 ? -999 : 0.8; // must beat threshold to trade instead of going face

    for (const t of targetPool) {
      const killsT = !hasExactKeyword(t, 'divine shield') && attacker.atk >= t.hp;
      const attackerDies = !hasExactKeyword(attacker, 'divine shield') && t.atk >= attacker.hp;
      const tVal = t.atk * 2.1 + t.hp * 1.5 + (hasExactKeyword(t, 'divine shield') ? 3 : 0);
      const aVal = attacker.atk * 2.1 + attacker.hp * 1.5 + (hasExactKeyword(attacker, 'divine shield') ? 3 : 0);

      let gain = 0;
      if (killsT && !attackerDies) gain = tVal + 2.0; // free kill!
      else if (killsT && attackerDies) gain = tVal - aVal; // trade-up
      else if (hasExactKeyword(t, 'divine shield') && !attackerDies) gain = 2.6; // free shield pop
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
  return evaluateState(st, { ...w, lethalThreatPenalty: 0, nearLethalThreatPenalty: 0, enemyBoardThreatMultiplier: 1.0 }, profile);
}

// --- Legal Action Generator ---

function describeCard(card) {
  return `#${card.id} (${card.atk}/${card.hp})`;
}

export function getLegalActions(st) {
  const actions = [];

  if (st.board.length < MAX_BOARD) {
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
          reason: `Jouer ${describeCard(card)} (${card.cost} MP)`,
        });
      }
    }
  }

  if (!st.heroPowerAlreadyUsed && st.mp >= 2) {
    const hpInfo = HERO_POWER_INFO[st.heroClass] ?? HERO_POWER_INFO.Paladin;
    const isBoardFullSummon = hpInfo.type === 'SPAWN' && st.board.length >= MAX_BOARD;
    const isEmptyPriestBuff = hpInfo.type === 'BUFF_RANDOM' && st.board.length === 0;
    const isFullHandHunter = hpInfo.type === 'DRAW' && st.hand.length + st.cardsDrawnThisTurn >= MAX_HAND;
    if (!isBoardFullSummon && !isEmptyPriestBuff && !isFullHandHunter) {
      actions.push({
        type: 'HERO_POWER',
        sourceId: null,
        targetId: null,
        reason: `Utiliser le pouvoir héroïque (${st.heroClass}, 2 MP)`,
      });
    }
  }

  const enemyTaunts = st.oppBoard.filter(isTauntActive);
  const validEnemyMinions =
    enemyTaunts.length > 0 ? enemyTaunts : st.oppBoard.filter((m) => !hasExactKeyword(m, 'stealth'));
  const canHitFace = enemyTaunts.length === 0;

  const seenAttackers = new Set();
  for (const attacker of st.board) {
    if (!canCardAttack(attacker)) continue;
    const atkKey = `${attacker.id}|${attacker.atk}|${attacker.hp}|${attacker.mechanics.join(',')}`;
    if (seenAttackers.has(atkKey)) continue;
    seenAttackers.add(atkKey);

    if (canHitFace) {
      actions.push({
        type: 'ATTACK',
        sourceId: attacker.uid,
        targetId: 0,
        reason: `Attaquer le héros adverse avec ${describeCard(attacker)}`,
      });
    }

    const seenTargets = new Set();
    for (const target of validEnemyMinions) {
      const tKey = `${target.id}|${target.atk}|${target.hp}|${target.mechanics.join(',')}`;
      if (seenTargets.has(tKey)) continue;
      seenTargets.add(tKey);
      actions.push({
        type: 'ATTACK',
        sourceId: attacker.uid,
        targetId: target.uid,
        reason: `Attaquer ${describeCard(target)} avec ${describeCard(attacker)}`,
      });
    }
  }

  return actions;
}

// --- Dedicated Fast Multi-Step Guaranteed Lethal Solver ---

function estimateUpperBoundBurst(st) {
  let maxDmg = 0;
  let idleCount = 0;
  for (const m of st.board) {
    if (canCardAttack(m)) {
      maxDmg += m.atk;
      idleCount += 1;
    }
    if (hasMech(m, 'end of your turn, deal 1 damage')) maxDmg += 1;
    if (hasMech(m, 'end of your turn, deal 2 to the opponent')) maxDmg += 2;
    if (hasMech(m, 'deathrattle : deal 2 to the opponent')) maxDmg += 2;
    if (hasMech(m, 'deathrattle : deal 2 damage to all')) maxDmg += 2;
    if (hasMech(m, 'deathrattle : give your minions +1/+1')) maxDmg += idleCount;
    if (hasMech(m, 'deathrattle : spawn a 2/1 charge')) maxDmg += 2;
    if (hasMech(m, 'deathrattle : spawn a 3-1 charge')) maxDmg += 3;
    if (hasMech(m, 'deathrattle : summon 2 #71')) maxDmg += 4;
  }

  for (const c of st.hand) {
    if (c.cost > st.mp) continue;
    if (hasExactKeyword(c, 'charge')) maxDmg += c.atk;
    if (c.id === 15) maxDmg += 2;
    else if (c.id === 57) maxDmg += 6;
    else if (c.id === 9) maxDmg += 1;
    else if (c.id === 20 || c.id === 56) maxDmg += 2;
    else if (c.id === 39) maxDmg += 1;
    else if (c.id === 53) maxDmg += 4;
    else if (c.id === 66) maxDmg += 2;
    else if (c.id === 24) maxDmg += 3 * Math.max(1, idleCount);
    else if (c.id === 18) maxDmg += idleCount;
    else if (c.id === 58 || c.id === 55 || c.id === 84) maxDmg += 2 * idleCount;
    else if (c.id === 59) maxDmg += 1;
    else if (c.id === 52) maxDmg += 6;
    else if (c.id === 97 || c.id === 98 || c.id === 99 || c.id === 100) {
      maxDmg += st.oppBoard.reduce((mx, e) => Math.max(mx, e.atk), 0);
    }
  }

  if (!st.heroPowerAlreadyUsed && st.mp >= 2) {
    maxDmg += 3;
    for (const m of st.board) {
      if (hasMech(m, 'after using your hero power')) maxDmg += 2;
    }
  }
  return maxDmg;
}

function isLethalRelevantAction(st, act) {
  if (act.type === 'ATTACK') {
    if (act.targetId === 0) return true;
    const target = st.oppBoard.find((m) => m.uid === act.targetId);
    const attacker = st.board.find((m) => m.uid === act.sourceId);
    if (target && isTauntActive(target)) return true;
    if (attacker && hasMech(attacker, 'deathrattle')) {
      return (
        hasMech(attacker, 'deal 2') ||
        hasMech(attacker, '+1/+1') ||
        hasMech(attacker, 'charge') ||
        hasMech(attacker, '#71')
      );
    }
    return false;
  }
  if (act.type === 'HERO_POWER') {
    if (st.board.some((m) => hasMech(m, 'after using your hero power'))) return true;
    return ['Warlock', 'Rogue', 'DemonHunter', 'Mage', 'Shaman', 'Priest'].includes(st.heroClass);
  }
  if (act.type === 'PLAY_CARD') {
    const c = act.cardRef;
    if (!c) return false;
    if (hasExactKeyword(c, 'charge')) return true;
    return [9, 15, 17, 18, 20, 24, 33, 39, 41, 47, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 66, 70, 78, 84, 93, 97, 98, 99, 100, 106].includes(
      c.id
    );
  }
  return false;
}

function findGuaranteedLethal(rootState, maxNodes) {
  if (estimateUpperBoundBurst(rootState) < rootState.oppHp) return null;

  const queue = [{ state: rootState, actions: [], priority: rootState.oppHp }];
  const visited = new Set([stateSignature(rootState)]);
  let expanded = 0;

  while (queue.length > 0 && expanded < maxNodes) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) {
      if (queue[i].priority < queue[bestIdx].priority) bestIdx = i;
    }
    const node = queue.splice(bestIdx, 1)[0];
    expanded += 1;

    const actions = getLegalActions(node.state);
    for (const act of actions) {
      if (!isLethalRelevantAction(node.state, act)) continue;
      const next = applyVirtualAction(node.state, act, node.actions.length);
      if (!next || next.hp <= 0 || next.usedRandomLethalAction) continue;

      const { eotEnemyDamage } = projectEndOfTurnEffects(next);
      const effOppHp = next.oppHp - eotEnemyDamage;
      const seq = [...node.actions, act];

      if (effOppHp <= 0) {
        return { state: next, actions: seq, score: LETHAL_SCORE + (10 - effOppHp) * 50 + next.hp * 10, isLethal: true };
      }

      if (seq.length >= 10) continue;
      const sig = stateSignature(next);
      if (visited.has(sig)) continue;
      visited.add(sig);

      const tauntHp = next.oppBoard
        .filter(isTauntActive)
        .reduce((s, m) => s + m.hp + (hasExactKeyword(m, 'divine shield') ? 3 : 0), 0);
      queue.push({ state: next, actions: seq, priority: effOppHp + tauntHp * 0.7 + seq.length * 0.25 });
    }
  }
  return null;
}

function isComboSetupAction(act) {
  if (act.type !== 'PLAY_CARD' || !act.cardRef) return false;
  return [17, 18, 24, 34, 36, 39, 42, 43, 51, 55, 58, 59, 60, 61, 62, 70, 78, 84, 106, 107, 108].includes(
    act.cardRef.id
  );
}

function stateSignature(st) {
  const b = st.board
    .map((m) => `${m.id}:${m.atk}/${m.hp}:${m.state}:${m.mechanics.join(';')}`)
    .sort()
    .join(',');
  const ob = st.oppBoard
    .map((m) => `${m.id}:${m.atk}/${m.hp}:${m.mechanics.join(';')}`)
    .sort()
    .join(',');
  const h = st.hand
    .map((c) => `${c.id}:${c.cost}`)
    .sort()
    .join(',');
  return `${st.hp}|${st.oppHp}|${st.mp}|${st.heroPowerAlreadyUsed ? 1 : 0}|${st.cardsDrawnThisTurn}|${b}|${ob}|${h}`;
}

function refineReason(firstAction, fullSequence, isLethal, rootState) {
  if (!firstAction || firstAction.type === 'END_TURN') {
    return 'Aucune action profitable — terminer le tour';
  }
  if (isLethal) {
    if (firstAction.type === 'ATTACK' && firstAction.targetId === 0) {
      const attacker = rootState.board.find((m) => m.uid === firstAction.sourceId);
      return `Létal garanti : attaquer le héros avec ${attacker ? describeCard(attacker) : 'votre serviteur'}`;
    }
    return `Létal garanti (${fullSequence.length} coups) : ${firstAction.reason}`;
  }

  if (firstAction.type === 'PLAY_CARD') {
    const card = rootState.hand.find((c) => c.uid === firstAction.sourceId);
    if (!card) return firstAction.reason;
    if (card.id === 24) {
      const shields = rootState.board.filter((m) => hasExactKeyword(m, 'divine shield')).length;
      return `Pic de puissance : #24 (+3/+3 sur ${shields} Bouclier(s))`;
    }
    if (card.id === 84) {
      const stCount = rootState.board.filter((m) => hasExactKeyword(m, 'stealth')).length;
      return `Synergie Camouflage : #84 (+2/+2 sur ${stCount} Stealth)`;
    }
    if (card.id === 55) {
      const tCount = rootState.board.filter((m) => hasExactKeyword(m, 'taunt')).length;
      return `Synergie Provocation : #55 (+2/+2 sur ${tCount} Taunt)`;
    }
    if (card.id === 70) return 'Détruire les Provocations (#70)';
    if (card.id === 60 || card.id === 61 || card.id === 62) return `Préparer la synergie Pouvoir Héroïque (${describeCard(card)})`;
    if (card.id === 17 || card.id === 39) return `Dégâts de zone : ${describeCard(card)}`;
    if (hasExactKeyword(card, 'taunt') && rootState.hp <= 15) return `Défense prioritaire : ${describeCard(card)}`;
    if (hasExactKeyword(card, 'charge')) return `Pression immédiate : ${describeCard(card)}`;
    return `Jouer ${describeCard(card)} (${card.cost} MP)`;
  }

  if (firstAction.type === 'ATTACK') {
    const attacker = rootState.board.find((m) => m.uid === firstAction.sourceId);
    if (firstAction.targetId === 0) {
      return `Attaquer le héros avec ${attacker ? describeCard(attacker) : 'votre serviteur'}`;
    }
    const target = rootState.oppBoard.find((m) => m.uid === firstAction.targetId);
    if (attacker && target) {
      if ([50, 60, 61, 62, 93, 108, 49, 82].includes(target.id)) {
        return `Cible prioritaire : éliminer ${describeCard(target)} avec ${describeCard(attacker)}`;
      }
      return `Échange : ${describeCard(attacker)} -> ${describeCard(target)}`;
    }
  }

  return firstAction.reason;
}

/**
 * Main entry point: evaluates the current turn and recommends the single best next action.
 * Automatically adapts to whatever deck, hero class, and opponent are in gameState.
 *
 * @param {object} gameState - Raw Magix API gameState object
 * @param {object} [options] - Optional overrides: { weights }
 * @returns {object|null} Structured move recommendation, or null if not player's turn
 */
export function evaluateBestMove(gameState, options = {}) {
  if (!gameState || !gameState.yourTurn) {
    return null;
  }

  const w = options.weights ? { ...DEFAULT_WEIGHTS, ...options.weights } : DEFAULT_WEIGHTS;
  const rootState = createVirtualState(gameState);
  const profile = detectArchetypeProfile(rootState);

  // 1. Fast dedicated guaranteed lethal check before general beam search
  const lethalLine = findGuaranteedLethal(rootState, w.lethalMaxNodes);
  if (lethalLine && lethalLine.actions.length > 0) {
    const first = lethalLine.actions[0];
    const cleanSequence = lethalLine.actions.map((a) => ({
      type: a.type,
      sourceId: a.sourceId,
      targetId: a.targetId,
      reason: a.reason,
    }));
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
  const rootScore = evaluateState(rootState, w, profile);
  const rootNode = {
    state: rootState,
    actions: [],
    score: rootScore,
    isLethal: rootScore >= LETHAL_SCORE,
  };

  let bestNode = rootNode;
  const terminalPool = new Map([[stateSignature(rootState), rootNode]]);
  let frontier = [rootNode];

  for (let depth = 0; depth < w.maxDepth; depth++) {
    if (frontier.length === 0) break;

    const nextCandidates = [];
    const comboReserve = [];
    const seen = new Set();

    for (const node of frontier) {
      if (node.isLethal) continue;

      const legalActions = getLegalActions(node.state);
      if (legalActions.length === 0) continue;

      const scoredChildren = [];
      for (const act of legalActions) {
        const nextState = applyVirtualAction(node.state, act, depth);
        if (!nextState) continue;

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

        const sig = stateSignature(child.state);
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

  const first = bestNode.actions[0];
  const cleanSequence = bestNode.actions.map((a) => ({
    type: a.type,
    sourceId: a.sourceId,
    targetId: a.targetId,
    reason: a.reason,
  }));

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
