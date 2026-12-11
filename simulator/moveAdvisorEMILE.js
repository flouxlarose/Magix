import {
  HERO_POWER_COST,
  MAX_BOARD_SIZE,
  MAX_HAND_SIZE,
  canMinionAttack,
  extractCardEffects,
  getCardShortName,
  getHeroPowerSpec,
  getTalentSpec,
  resolveCombat,
} from "./card-mechanics.js";

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Analyse le deck observé du joueur (main + plateau + cartes vues depuis le début de la partie)
 * pour détecter sa stratégie, sa courbe de mana et ses synergies Magix actives.
 */
export function analyzeDeckContext(gameState, seenDeckCards = []) {
  const uniqueMap = new Map();
  const addCard = (card) => {
    if (!card) return;
    const key = card.uid ?? `${card.id}-${card.cost}-${card.atk}-${card.hp}`;
    if (!uniqueMap.has(key)) uniqueMap.set(key, card);
  };

  for (const c of seenDeckCards) addCard(c);
  for (const c of gameState?.hand ?? []) addCard(c);
  for (const c of gameState?.board ?? []) addCard(c);

  const cards = Array.from(uniqueMap.values());
  const observedCount = cards.length;
  const remaining = Math.max(0, Number(gameState?.remainingCardsCount) || 0);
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

  for (const card of cards) {
    const cost = Math.max(0, Number(card.cost) || 0);
    const atk = Math.max(0, Number(card.atk) || 0);
    const hp = Math.max(0, Number(card.hp ?? card.baseHP) || 0);
    const fx = extractCardEffects(card);

    totalCost += cost;
    if (fx.flags.hasTaunt) tauntCount += 1;
    if (fx.flags.hasDivineShield) divineShieldCount += 1;
    if (fx.flags.hasCharge) chargeCount += 1;
    if (fx.flags.hasStealth) stealthCount += 1;
    if (fx.flags.hasDeathrattle) deathrattleCount += 1;
    if (fx.triggersOnOwnHeroHeal || fx.triggersOnOppHeroHeal || fx.hasHeal) healSynergyCount += 1;
    if (fx.triggersOnHeroPower || fx.refreshesHeroPower) heroPowerSynergyCount += 1;

    if (cost <= 2) aggroPoints += 1.2;
    if (atk > hp && atk >= 3) aggroPoints += 1;
    if (fx.flags.hasCharge || fx.battlecryFaceDamage >= 2) aggroPoints += 2.2;
    if (fx.flags.hasStealth) aggroPoints += 1.5;

    if (cost >= 5) controlPoints += 1.4;
    if (fx.flags.hasTaunt) controlPoints += 2;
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
    if (fx.flags.hasDivineShield) {
      tempoPoints += 1.4;
      synergyPoints += 0.9;
    }
    if (fx.flags.hasDeathrattle) {
      synergyPoints += 0.9;
      controlPoints += 0.8;
    }
    if (cost >= 2 && cost <= 4) tempoPoints += 1;
  }

  const heroTraits = getHeroPowerSpec(gameState?.heroClass);
  if (heroTraits.style === "aggro") aggroPoints += 2.2;
  if (heroTraits.style === "control") controlPoints += 2.2;
  if (heroTraits.style === "synergy") synergyPoints += 2.2;
  if (heroTraits.style === "tempo") tempoPoints += 2;

  const avgCost = observedCount > 0 ? Number((totalCost / observedCount).toFixed(1)) : 3.0;

  let archetypeKey = "tempo";
  let archetype = "Tempo / Équilibré";
  const maxStyle = Math.max(aggroPoints, controlPoints, synergyPoints, tempoPoints);
  if (maxStyle === aggroPoints && aggroPoints >= tempoPoints + 1) {
    archetypeKey = "aggro";
    archetype = "Aggro / Assaut";
  } else if (maxStyle === controlPoints && controlPoints >= tempoPoints + 1) {
    archetypeKey = "control";
    archetype = "Contrôle / Défense";
  } else if (maxStyle === synergyPoints && synergyPoints >= tempoPoints + 1) {
    archetypeKey = "synergy";
    archetype = "Synergie / Plateau";
  }

  const synergies = [];
  if (divineShieldCount >= 2) synergies.push("Bouclier divin");
  if (tauntCount >= 2) synergies.push("Mur de Provocation");
  if (chargeCount + stealthCount >= 2) synergies.push("Pression / Burst");
  if (heroPowerSynergyCount >= 1) synergies.push("Synergie Pouvoir");
  if (healSynergyCount >= 2) synergies.push("Synergie Soin");
  if (deathrattleCount >= 2) synergies.push("Valeur Râle d'agonie");

  return {
    archetypeKey,
    archetype,
    heroTraits,
    avgCost,
    observedCount,
    deckKnowledgePct,
    synergies: synergies.slice(0, 2),
  };
}

/**
 * Calcule la valeur tactique d'une créature sur le plateau selon les règles exactes de Magix.
 */
function computeMinionThreat(card, owner, situation) {
  const atk = Math.max(0, Number(card.atk) || 0);
  const hp = Math.max(0, Number(card.hp) || 0);
  const fx = extractCardEffects(card);

  // Une créature Cannot attack (#81) ne menace pas directement le héros sans Taunt
  const effectiveAtk = fx.flags.cannotAttack ? atk * 0.35 : atk;
  let value = effectiveAtk * 1.3 + hp * 0.95;

  if (fx.flags.hasDivineShield) {
    // Divine Shield absorbe le premier coup : énorme valeur de survie et d'échange
    value += 2.6 + effectiveAtk * 0.45;
  }

  if (fx.flags.hasTaunt) {
    const tauntWeight =
      owner === "player"
        ? situation.playerInDanger
          ? 4.4
          : 2.3
        : situation.canThreatenLethal
          ? 4.0
          : 2.3;
    value += tauntWeight;
  }

  if (fx.flags.hasStealth) value += 1.6;
  if (fx.startOfTurnBoardWipe) {
    // #50 : menace critique si on a un plateau à protéger !
    value += owner === "opponent" && situation.playerBoard.length >= 2 ? 7.5 : 2.5;
  } else if (fx.startOfTurnFaceDamage > 0) {
    value += 2.2 + fx.startOfTurnFaceDamage * 0.9;
  } else if (fx.startOfTurnSpawnTaunt) {
    value += 4.6;
  } else if (fx.endOfTurnEnemyAoeDmg > 0) {
    value += 4.2;
  } else if (fx.reducesHandCost) {
    value += 4.4;
  } else if (fx.isRecurring || fx.triggersOnHeroPower || fx.triggersOnOwnHeroHeal || fx.triggersOnCardPlay) {
    value += 3.4;
  }

  if (fx.gainsOnKill) value += 1.4;

  if (fx.flags.hasDeathrattle) {
    if (fx.healsOpponentOnDeath > 0 && fx.healsOwnOnDeath === 0) {
      // #74, #75, #76 : soigne l'adversaire à sa mort -> moins pénalisant à tuer si c'est une carte ennemie
      value += owner === "player" ? -1.4 : 1.2;
    } else if (fx.deathrattleSpawnPower > 0) {
      // #64, #72, #94, #66, #105 : collant sur le plateau (attention à ne pas craquer gratuitement chez l'adversaire)
      value += owner === "player" ? 1.5 + fx.deathrattleSpawnPower * 0.25 : 0.4;
    } else if (fx.deathrattleDestroyRandomEnemy) {
      value += owner === "player" ? 2.6 : 0.3;
    } else if (fx.deathrattleAllCharDmg > 0) {
      value += owner === "player" ? 1.2 : 0.8;
    } else {
      value += owner === "player" ? 1.8 : 0.5;
    }
  }

  // Règle Magix : Confused = créature volée à l'adversaire pour 1 tour (ne pas la pénaliser en valeur offensive)
  if (owner === "opponent" && !fx.flags.cannotAttack && situation.playerHp <= 12) {
    value += atk * 0.45;
  }
  if (owner === "player" && !fx.flags.cannotAttack && situation.oppHp <= 12) {
    value += atk * 0.35;
  }

  return Math.max(0.5, value);
}

function getCachedThreat(card, owner, sit) {
  const map = owner === "player" ? sit.playerThreatByUid : sit.oppThreatByUid;
  const uid = card?.uid;
  if (uid !== undefined && map?.has(uid)) {
    return map.get(uid);
  }
  const value = computeMinionThreat(card, owner, sit);
  if (uid !== undefined && map) {
    map.set(uid, value);
  }
  return value;
}

/**
 * Calcule le meilleur usage du mana restant avec le reste de la main (+ Pouvoir du héros).
 */
function computeBestFollowUpManaSpend(remainingCards, remainingMp, canHeroPower, freeBoardSlots) {
  const mp = Math.max(0, Math.floor(remainingMp));
  if (mp <= 0) return { spent: 0, cardsPlayed: 0 };

  const maxSlots = Math.max(0, Math.min(freeBoardSlots, MAX_HAND_SIZE));
  let bestSpent = canHeroPower && mp >= 2 ? 2 : 0;
  let bestCards = 0;
  if (maxSlots === 0) return { spent: bestSpent, cardsPlayed: bestCards };

  const usable = remainingCards.filter((c) => (Number(c.cost) || 0) <= mp);
  const limit = Math.min(usable.length, MAX_HAND_SIZE);
  if (limit === 0) return { spent: bestSpent, cardsPlayed: bestCards };

  // Bitmask DP: reachable[m] tracks which card counts (0..maxSlots) can sum to mana `m`.
  const validMask = (1 << (maxSlots + 1)) - 1;
  const reachable = new Int32Array(mp + 1);
  reachable[0] = 1;

  for (let i = 0; i < limit; i += 1) {
    const cost = Math.max(0, Math.floor(Number(usable[i].cost) || 0));
    if (cost > mp) continue;
    for (let m = mp; m >= cost; m -= 1) {
      const prev = reachable[m - cost];
      if (prev !== 0) {
        reachable[m] |= (prev << 1) & validMask;
      }
    }
  }

  for (let m = 0; m <= mp; m += 1) {
    const mask = reachable[m];
    if (mask === 0) continue;
    const withPower = canHeroPower && mp - m >= 2 ? m + 2 : m;
    const maxCards = 31 - Math.clz32(mask);
    if (withPower > bestSpent || (withPower === bestSpent && maxCards > bestCards)) {
      bestSpent = withPower;
      bestCards = maxCards;
    }
  }

  return { spent: bestSpent, cardsPlayed: bestCards };
}

/**
 * Calcule les stats effectives d'une carte à la pose (ex. #42, #43, #52).
 */
function getEffectivePlayStats(card, fx, sit) {
  let atk = Math.max(0, Number(card.atk) || 0);
  let hp = Math.max(0, Number(card.hp ?? card.baseHP) || 0);

  if (fx.scalesWithHand) {
    const otherCards = Math.max(0, sit.hand.length - 1);
    atk += otherCards;
    hp += otherCards;
  }
  if (fx.scalesWithBoard) {
    const totalBoard = sit.playerBoard.length + sit.oppBoard.length;
    atk += totalBoard;
    hp += totalBoard;
  }
  if (fx.scalesWith1Atk) {
    const oneAtkCount = sit.playerBoard.filter((c) => (Number(c.atk) || 0) === 1).length;
    atk += oneAtkCount;
    hp += oneAtkCount;
  }

  return { atk, hp };
}

/**
 * Calcule le dégât garanti de Hero Power dans un état donné (règles exactes Magix §3).
 */
function computeGuaranteedHeroPowerFace(hpSpec, boardHeroPowerFaceBonus, oppBoardLen, oppTauntsCleared, playerBoardLen, readyAttackersLen, freeSlots) {
  // Si le Hero Power invoque et que le plateau est plein, ne pas supposer de spawn garanti
  const canSpawn = !hpSpec.spawns || freeSlots > 0;
  let dmg = 0;
  let slotsNeeded = 0;

  if (canSpawn) {
    dmg += boardHeroPowerFaceBonus;
    dmg += hpSpec.faceDamage; // Warlock: +2
    if (oppBoardLen === 0) {
      dmg += hpSpec.emptyBoardHeroDmg; // DemonHunter: +3
      dmg += hpSpec.randomEnemyDamage; // Mage: +3 (garanti si aucun serviteur adverse)
    }
    if (hpSpec.spawnEotHeroDmg > 0 && freeSlots > 0) {
      dmg += hpSpec.spawnEotHeroDmg; // Shaman: +2 EOT (passe Taunt)
      slotsNeeded = 1;
    }
    if (oppTauntsCleared && hpSpec.spawnCharge && freeSlots > 0) {
      dmg += hpSpec.spawnAtk; // Rogue: +2 Charge
      slotsNeeded = 1;
    }
    if (oppTauntsCleared && hpSpec.buffsRandomAllyAtk > 0 && playerBoardLen === 1 && readyAttackersLen === 1) {
      dmg += hpSpec.buffsRandomAllyAtk; // Priest: +2 garanti si 1 seul allié prêt
    }
  }

  return { dmg, slotsNeeded };
}

/**
 * Résout exactement le burst maximal depuis la main + Pouvoir du héros (sans double comptage de mana ni bug glouton).
 */
function solveBestBurstPlan({
  hand,
  playerBoard,
  oppBoard,
  mp,
  freeBoardSlots,
  oppTauntsCleared,
  readyAttackers,
  canUseHeroPower,
  heroPowerAlreadyUsed,
  hpSpec,
  boardHeroPowerFaceBonus,
  playerHp,
  excludeCardUid = null,
}) {
  const readyCount = readyAttackers.length;
  let readyDSCount = 0;
  let readyTauntCount = 0;
  let readyStealthCount = 0;
  if (oppTauntsCleared && readyCount > 0) {
    for (let i = 0; i < readyCount; i += 1) {
      const rfx = extractCardEffects(readyAttackers[i]);
      if (rfx.flags.hasDivineShield) readyDSCount += 1;
      if (rfx.flags.hasTaunt) readyTauntCount += 1;
      if (rfx.flags.hasStealth) readyStealthCount += 1;
    }
  }

  // Compter les #68 à 1 PV sur le plateau (qui mourraient sous #39 et infligeraient 2 dégâts supplémentaires)
  let oneHp68Count = 0;
  for (let i = 0; i < oppBoard.length; i += 1) {
    const c = oppBoard[i];
    const cfx = extractCardEffects(c);
    if (cfx.deathrattleAllCharDmg > 0 && !cfx.flags.hasDivineShield && (Number(c.hp) || 0) <= 1) {
      oneHp68Count += 1;
    }
  }
  for (let i = 0; i < playerBoard.length; i += 1) {
    const c = playerBoard[i];
    const cfx = extractCardEffects(c);
    if (cfx.deathrattleAllCharDmg > 0 && !cfx.flags.hasDivineShield && (Number(c.hp) || 0) <= 1) {
      oneHp68Count += 1;
    }
  }

  const sitProxy = { hand, playerBoard, oppBoard };
  const candidates = [];
  for (let i = 0; i < hand.length; i += 1) {
    const c = hand[i];
    if (excludeCardUid !== null && c.uid === excludeCardUid) continue;
    const cost = Math.max(0, Number(c.cost) || 0);
    if (cost > mp || freeBoardSlots <= 0) continue;

    const fx = extractCardEffects(c);
    const extra68Dmg = fx.hasAoeDamage && fx.selfHeroDamage > 0 ? oneHp68Count * 2 : 0;
    const selfDmg = fx.selfHeroDamage + fx.selfDamagePerEnemyKilled * oppBoard.length + extra68Dmg;
    if (selfDmg >= playerHp) continue;

    let baseFace = fx.battlecryFaceDamage + fx.endOfTurnEnemyAoeDmg;
    let isBuffCard = false;
    if (oppTauntsCleared) {
      if (fx.flags.hasCharge) {
        const eff = getEffectivePlayStats(c, fx, sitProxy);
        baseFace += eff.atk;
      }
      if (fx.buffAllAtkAmount > 0 && readyCount > 0) {
        baseFace += readyCount * fx.buffAllAtkAmount;
        isBuffCard = true;
      }
      if (fx.buffDivineShields && readyDSCount > 0) {
        baseFace += readyDSCount * 3;
        isBuffCard = true;
      }
      if (fx.buffTaunts && readyTauntCount > 0) {
        baseFace += readyTauntCount * 2;
        isBuffCard = true;
      }
      if (fx.buffStealths && readyStealthCount > 0) {
        baseFace += readyStealthCount * 2;
        isBuffCard = true;
      }
      if (fx.buffRandomFriendly && readyCount > 0 && readyCount === playerBoard.length) {
        baseFace += 1;
        isBuffCard = true;
      }
    }

    const spawnChargeCount = oppTauntsCleared && fx.battlecrySpawnChargeAtk > 0 ? fx.battlecrySpawnCount : 0;
    const spawnChargeAtk = oppTauntsCleared ? fx.battlecrySpawnChargeAtk : 0;
    const hpTriggerFace = fx.heroPowerAoeDmg + fx.heroPowerLeech;
    const refreshesHp = fx.refreshesHeroPower;

    if (
      baseFace > 0 ||
      spawnChargeCount * spawnChargeAtk > 0 ||
      hpTriggerFace > 0 ||
      refreshesHp
    ) {
      candidates.push({
        uid: c.uid,
        cost,
        baseFace,
        spawnChargeCount,
        spawnChargeAtk,
        hpTriggerFace,
        refreshesHp,
        isBuffCard,
        selfDmg,
      });
    }
  }

  let bestDmg = 0;
  let bestMask = 0;
  let bestUsesHp = false;
  let bestHasHpTriggerCard = false;
  let bestHasBuffCard = false;
  let bestNeedsHpBeforeRefresh = false;

  const evalBranch = (budgetMp, budgetSlots, hpBaseDmg, hpUsesCount, allowHpTriggers, needsHpFirst) => {
    const n = candidates.length;
    const dfs = (idx, mpLeft, slotsLeft, dmg, selfDmg, mask, usedHpTrig, usedBuff, usedRefresh) => {
      if (
        dmg > bestDmg ||
        (dmg === bestDmg && !hpUsesCount && bestUsesHp)
      ) {
        bestDmg = dmg;
        bestMask = mask;
        bestUsesHp = hpUsesCount > 0;
        bestHasHpTriggerCard = usedHpTrig;
        bestHasBuffCard = usedBuff;
        bestNeedsHpBeforeRefresh = needsHpFirst && usedRefresh;
      }
      if (idx >= n || slotsLeft <= 0) return;

      const cand = candidates[idx];
      // Option 1: include candidate
      if (cand.cost <= mpLeft && selfDmg + cand.selfDmg < playerHp) {
        if (!cand.refreshesHp || usedRefresh === false) {
          const spawnable =
            cand.spawnChargeCount > 0
              ? Math.min(cand.spawnChargeCount, Math.max(0, slotsLeft - 1))
              : 0;
          const trigBonus = allowHpTriggers ? cand.hpTriggerFace * hpUsesCount : 0;
          const addDmg = cand.baseFace + spawnable * cand.spawnChargeAtk + trigBonus;
          const isRefreshBranchCard = cand.refreshesHp && (needsHpFirst || heroPowerAlreadyUsed);
          if (addDmg > 0 || isRefreshBranchCard) {
            dfs(
              idx + 1,
              mpLeft - cand.cost,
              slotsLeft - 1 - spawnable,
              dmg + addDmg,
              selfDmg + cand.selfDmg,
              mask | (1 << idx),
              usedHpTrig || (allowHpTriggers && cand.hpTriggerFace > 0),
              usedBuff || cand.isBuffCard,
              usedRefresh || cand.refreshesHp
            );
          }
        }
      }
      // Option 2: skip candidate
      dfs(idx + 1, mpLeft, slotsLeft, dmg, selfDmg, mask, usedHpTrig, usedBuff, usedRefresh);
    };

    dfs(0, budgetMp, budgetSlots, hpBaseDmg, 0, 0, false, false, false);
  };

  // Branche 1 : sans Pouvoir du héros
  evalBranch(mp, freeBoardSlots, 0, 0, false, false);

  // Branche 2 : avec 1 Pouvoir du héros (réserve exactement 2 MP + slot si invocation)
  if (canUseHeroPower && mp >= HERO_POWER_COST) {
    const hpRes = computeGuaranteedHeroPowerFace(
      hpSpec,
      boardHeroPowerFaceBonus,
      oppBoard.length,
      oppTauntsCleared,
      playerBoard.length,
      readyCount,
      freeBoardSlots
    );
    if (!hpSpec.spawns || freeBoardSlots >= hpRes.slotsNeeded) {
      evalBranch(
        mp - HERO_POWER_COST,
        freeBoardSlots - hpRes.slotsNeeded,
        hpRes.dmg,
        1,
        true,
        false
      );
    }
  }

  // Branche 3 : avec #106 (Refresh Hero Power) pour activer le Pouvoir du héros (ou 2× si disponible)
  const refreshCandIdx = candidates.findIndex((c) => c.refreshesHp);
  if (refreshCandIdx !== -1 && freeBoardSlots >= 1) {
    const refCand = candidates[refreshCandIdx];
    if (heroPowerAlreadyUsed && mp >= refCand.cost + HERO_POWER_COST) {
      const hpRes = computeGuaranteedHeroPowerFace(
        hpSpec,
        boardHeroPowerFaceBonus,
        oppBoard.length,
        oppTauntsCleared,
        playerBoard.length,
        readyCount,
        freeBoardSlots - 1
      );
      if (hpRes.dmg > 0 && (!hpSpec.spawns || freeBoardSlots - 1 >= hpRes.slotsNeeded)) {
        const total = hpRes.dmg;
        if (total > bestDmg) {
          bestDmg = total;
          bestMask = 1 << refreshCandIdx;
          bestUsesHp = true;
          bestHasHpTriggerCard = false;
          bestHasBuffCard = false;
          bestNeedsHpBeforeRefresh = false;
        }
      }
    } else if (!heroPowerAlreadyUsed && mp >= refCand.cost + HERO_POWER_COST * 2) {
      const hpRes1 = computeGuaranteedHeroPowerFace(
        hpSpec,
        boardHeroPowerFaceBonus,
        oppBoard.length,
        oppTauntsCleared,
        playerBoard.length,
        readyCount,
        freeBoardSlots
      );
      const slotsAfterFirst = freeBoardSlots - hpRes1.slotsNeeded - 1;
      if (slotsAfterFirst >= 0) {
        const hpRes2 = computeGuaranteedHeroPowerFace(
          hpSpec,
          boardHeroPowerFaceBonus,
          oppBoard.length,
          oppTauntsCleared,
          playerBoard.length,
          readyCount,
          slotsAfterFirst
        );
        const total = hpRes1.dmg + hpRes2.dmg;
        if (total > bestDmg) {
          bestDmg = total;
          bestMask = 1 << refreshCandIdx;
          bestUsesHp = true;
          bestHasHpTriggerCard = false;
          bestHasBuffCard = false;
          bestNeedsHpBeforeRefresh = true;
        }
      }
    }
  }

  const cardUids = new Set();
  for (let i = 0; i < candidates.length; i += 1) {
    if (bestMask & (1 << i)) {
      cardUids.add(candidates[i].uid);
    }
  }

  return {
    maxDmg: bestDmg,
    cardUids,
    usesHeroPower: bestUsesHp,
    hasHpTriggerCard: bestHasHpTriggerCard,
    hasBuffCard: bestHasBuffCard,
    needsHpBeforeRefresh: bestNeedsHpBeforeRefresh,
  };
}

/**
 * Résout exactement si un létal à travers les Provocations est garanti, et renvoie
 * les paires précises (attackerUid -> tauntUid) valides pour le premier coup.
 */
function solveLethalThroughTaunts({
  readyAttackers,
  oppTaunts,
  oppHp,
  playerHp,
  postClearBurstDmg,
  boardEotFaceDmg,
}) {
  const n = readyAttackers.length;
  const m = oppTaunts.length;
  if (n === 0 || m === 0 || oppHp <= 0) {
    return { isLethal: false, firstMoves: new Set() };
  }

  const attackers = readyAttackers.map((c) => {
    const fx = extractCardEffects(c);
    return {
      uid: c.uid,
      atk: Math.max(0, Number(c.atk) || 0),
      hp: Math.max(0, Number(c.hp) || 0),
      hasDS: fx.flags.hasDivineShield,
      healsOpp: fx.healsOpponentOnDeath,
      drAllDmg: fx.deathrattleAllCharDmg,
      drOppDmg: fx.deathrattleOppHeroDmg,
      drSpawnChargeAtk: fx.deathrattleSpawnChargeAtk,
    };
  });

  const taunts = oppTaunts.map((t) => {
    const fx = extractCardEffects(t);
    return {
      uid: t.uid,
      atk: Math.max(0, Number(t.atk) || 0),
      hp: Math.max(0, Number(t.hp) || 0),
      hasDS: fx.flags.hasDivineShield,
      drAllDmg: fx.deathrattleAllCharDmg,
    };
  });

  // Borne rapide pour court-circuiter immédiatement les états impossibles
  let totalPotentialAtk = postClearBurstDmg + boardEotFaceDmg;
  let totalTauntHp = 0;
  let tauntShields = 0;
  for (let i = 0; i < n; i += 1) {
    totalPotentialAtk += attackers[i].atk + attackers[i].drOppDmg + attackers[i].drAllDmg + attackers[i].drSpawnChargeAtk;
  }
  for (let j = 0; j < m; j += 1) {
    totalTauntHp += taunts[j].hp;
    if (taunts[j].hasDS) tauntShields += 1;
    totalPotentialAtk += taunts[j].drAllDmg;
  }
  if (n <= tauntShields || totalPotentialAtk < oppHp + totalTauntHp) {
    return { isLethal: false, firstMoves: new Set() };
  }

  const firstMoves = new Set();

  // Tester chaque Taunt comme cible de départ pour identifier toutes les premières attaques gagnantes
  for (let firstTIdx = 0; firstTIdx < m; firstTIdx += 1) {
    const orderedTaunts = [taunts[firstTIdx]];
    for (let j = 0; j < m; j += 1) {
      if (j !== firstTIdx) orderedTaunts.push(taunts[j]);
    }

    const memo = new Map();

    const search = (usedMask, tIdx, tHp, tShield, oppHpNeed, myHpLeft) => {
      if (myHpLeft <= 0) return false;
      if (tIdx >= m) {
        let unusedAtk = 0;
        for (let i = 0; i < n; i += 1) {
          if (!(usedMask & (1 << i))) unusedAtk += attackers[i].atk;
        }
        return unusedAtk + postClearBurstDmg + boardEotFaceDmg >= oppHpNeed;
      }

      const memoKey = `${usedMask}|${tIdx}|${tHp}|${tShield ? 1 : 0}|${oppHpNeed}|${myHpLeft}`;
      const cached = memo.get(memoKey);
      if (cached !== undefined) return cached;

      const t = orderedTaunts[tIdx];
      let won = false;
      for (let i = 0; i < n; i += 1) {
        if (usedMask & (1 << i)) continue;
        const a = attackers[i];
        const popsShield = tShield && a.atk > 0;
        const nextTHp = popsShield ? tHp : tHp - a.atk;
        const tauntDies = !popsShield && nextTHp <= 0;
        const attackerDies = !(a.hasDS && t.atk > 0) && t.atk >= a.hp;

        const selfDrDmg = (attackerDies ? a.drAllDmg : 0) + (tauntDies ? t.drAllDmg : 0);
        if (selfDrDmg >= myHpLeft) continue;

        let nextOppHpNeed = oppHpNeed;
        if (attackerDies) {
          nextOppHpNeed += a.healsOpp;
          nextOppHpNeed -= a.drOppDmg + a.drAllDmg + a.drSpawnChargeAtk;
        }
        if (tauntDies) {
          nextOppHpNeed -= t.drAllDmg;
        }

        const nextMask = usedMask | (1 << i);
        const ok = tauntDies
          ? search(
              nextMask,
              tIdx + 1,
              tIdx + 1 < m ? orderedTaunts[tIdx + 1].hp : 0,
              tIdx + 1 < m ? orderedTaunts[tIdx + 1].hasDS : false,
              nextOppHpNeed,
              myHpLeft - selfDrDmg
            )
          : search(nextMask, tIdx, nextTHp, false, nextOppHpNeed, myHpLeft - selfDrDmg);

        if (ok) {
          won = true;
          if (usedMask === 0) {
            firstMoves.add(`${a.uid}:${t.uid}`);
          } else {
            break;
          }
        }
      }

      memo.set(memoKey, won);
      return won;
    };

    search(0, 0, orderedTaunts[0].hp, orderedTaunts[0].hasDS, oppHp, playerHp);
  }

  return { isLethal: firstMoves.size > 0, firstMoves };
}

/**
 * Évalue les conditions de létal exactes (règles Magix : Charge, Battlecry, #53/#56, #70/#78/#54,
 * Hero Powers exacts, Deathrattles #66/#68/#71/#94, EOT #93) ainsi que la menace adverse.
 */
function analyzeLethalAndDanger(gameState, deckContext) {
  const playerBoard = gameState.board ?? [];
  const oppBoard = gameState.opponent?.board ?? [];
  const hand = gameState.hand ?? [];
  const mp = Number(gameState.mp) || 0;
  const maxMp = Math.max(1, Number(gameState.maxMp) || mp || 1);
  const playerHp = Number(gameState.hp) || 0;
  const playerMaxHp = Number(gameState.maxHp) || 30;
  const oppHp = Number(gameState.opponent?.hp) || 0;
  const freeBoardSlots = Math.max(0, MAX_BOARD_SIZE - playerBoard.length);
  const heroPowerAlreadyUsed = Boolean(gameState.heroPowerAlreadyUsed);
  const canUseHeroPower = Boolean(!heroPowerAlreadyUsed && mp >= HERO_POWER_COST);
  const hpSpec = deckContext.heroTraits ?? getHeroPowerSpec(gameState.heroClass);
  const talentSpec = getTalentSpec(gameState.initialTalent);

  // Règle Magix §2 / §6.1 : strictement state === "IDLE", atk > 0, et pas Cannot attack (#81)
  const readyAttackers = playerBoard.filter((c) => canMinionAttack(c, extractCardEffects(c)));

  const oppTaunts = oppBoard.filter((c) => {
    const fx = extractCardEffects(c);
    return fx.flags.hasTaunt && !fx.flags.hasStealth;
  });
  const playerTaunts = playerBoard.filter((c) => {
    const fx = extractCardEffects(c);
    return fx.flags.hasTaunt && !fx.flags.hasStealth;
  });

  const readyTotalAtk = readyAttackers.reduce((sum, c) => sum + (Number(c.atk) || 0), 0);

  // Dégâts EOT déjà en jeu (#93)
  const boardEotFaceDmg = playerBoard.reduce((sum, c) => sum + extractCardEffects(c).endOfTurnEnemyAoeDmg, 0);

  // Dégâts directs garantis via déclencheurs Hero Power déjà en jeu (#60, #61, #62)
  const boardHeroPowerTriggers = playerBoard.filter((c) => extractCardEffects(c).triggersOnHeroPower);
  const boardHeroPowerFaceBonus = canUseHeroPower
    ? boardHeroPowerTriggers.reduce((sum, c) => {
        const fx = extractCardEffects(c);
        return sum + fx.heroPowerAoeDmg + fx.heroPowerLeech;
      }, 0)
    : 0;

  // Dégâts directs garantis du Pouvoir du héros seul (+ triggers plateau)
  const hpDirectInfo = canUseHeroPower
    ? computeGuaranteedHeroPowerFace(
        hpSpec,
        boardHeroPowerFaceBonus,
        oppBoard.length,
        oppTaunts.length === 0,
        playerBoard.length,
        readyAttackers.length,
        freeBoardSlots
      )
    : { dmg: 0, slotsNeeded: 0 };
  const heroPowerSoloFaceDmg = hpDirectInfo.dmg;

  // Plan de burst exact (main + Hero Power sans double-comptage de mana)
  const burstPlan = solveBestBurstPlan({
    hand,
    playerBoard,
    oppBoard,
    mp,
    freeBoardSlots,
    oppTauntsCleared: oppTaunts.length === 0,
    readyAttackers,
    canUseHeroPower,
    heroPowerAlreadyUsed,
    hpSpec,
    boardHeroPowerFaceBonus,
    playerHp,
  });

  const handBurstDmg = burstPlan.maxDmg;
  const burstCardsForLethal = burstPlan.cardUids;
  const heroPowerNeededForLethal = burstPlan.usesHeroPower;

  // Vérifie si #70, #78, #54 ou un vol déterministe (#47/#97-#100 si 1 seul serviteur adverse = Taunt) ouvre un létal !
  const tauntBypassCardsForLethal = new Set();
  if (oppTaunts.length > 0 && oppHp > 0 && freeBoardSlots > 0) {
    const enemy68Count = oppBoard.filter((c) => extractCardEffects(c).deathrattleAllCharDmg > 0).length;
    const ownTaunt68Count = playerBoard.filter((c) => {
      const fx = extractCardEffects(c);
      return fx.flags.hasTaunt && fx.deathrattleAllCharDmg > 0;
    }).length;
    const oppTaunt68Count = oppBoard.filter((c) => {
      const fx = extractCardEffects(c);
      return fx.flags.hasTaunt && fx.deathrattleAllCharDmg > 0;
    }).length;

    for (const c of hand) {
      const fx = extractCardEffects(c);
      const cost = Math.max(0, Number(c.cost) || 0);
      if (cost > mp) continue;

      if (fx.destroysAllTaunts) {
        // #70 détruit AUSSI vos propres créatures Taunt !
        const self68Dmg = (ownTaunt68Count + oppTaunt68Count) * 2;
        if (self68Dmg >= playerHp) continue;
        const survivingReady = readyAttackers.filter((a) => !extractCardEffects(a).flags.hasTaunt);
        const survivingAtk = survivingReady.reduce((sum, a) => sum + (Number(a.atk) || 0), 0);
        const destroyedOwnCount = playerBoard.filter((a) => extractCardEffects(a).flags.hasTaunt).length;
        const followBurst = solveBestBurstPlan({
          hand,
          playerBoard: playerBoard.filter((a) => !extractCardEffects(a).flags.hasTaunt),
          oppBoard: oppBoard.filter((e) => !extractCardEffects(e).flags.hasTaunt),
          mp: mp - cost,
          freeBoardSlots: Math.min(MAX_BOARD_SIZE, freeBoardSlots - 1 + destroyedOwnCount),
          oppTauntsCleared: true,
          readyAttackers: survivingReady,
          canUseHeroPower,
          heroPowerAlreadyUsed,
          hpSpec,
          boardHeroPowerFaceBonus,
          playerHp: playerHp - self68Dmg,
          excludeCardUid: c.uid,
        });
        const bonus68Face = (ownTaunt68Count + oppTaunt68Count) * 2;
        if (survivingAtk + followBurst.maxDmg + boardEotFaceDmg + bonus68Face >= oppHp) {
          tauntBypassCardsForLethal.add(c.uid);
        }
      } else if (fx.silencesAll) {
        const followBurst = solveBestBurstPlan({
          hand,
          playerBoard,
          oppBoard,
          mp: mp - cost,
          freeBoardSlots: freeBoardSlots - 1,
          oppTauntsCleared: true,
          readyAttackers,
          canUseHeroPower,
          heroPowerAlreadyUsed,
          hpSpec,
          boardHeroPowerFaceBonus: 0, // #78 silence aussi vos #60/#61/#62 !
          playerHp,
          excludeCardUid: c.uid,
        });
        if (readyTotalAtk + followBurst.maxDmg >= oppHp) {
          tauntBypassCardsForLethal.add(c.uid);
        }
      } else if (fx.destroysAllEnemyMinions) {
        // #54 : -2 HP par ennemi détruit + éventuels #68 ennemis
        const selfDmg = fx.selfDamagePerEnemyKilled * oppBoard.length + enemy68Count * 2;
        if (selfDmg >= playerHp) continue;
        const followBurst = solveBestBurstPlan({
          hand,
          playerBoard,
          oppBoard: [],
          mp: mp - cost,
          freeBoardSlots: freeBoardSlots - 1,
          oppTauntsCleared: true,
          readyAttackers,
          canUseHeroPower,
          heroPowerAlreadyUsed,
          hpSpec,
          boardHeroPowerFaceBonus,
          playerHp: playerHp - selfDmg,
          excludeCardUid: c.uid,
        });
        if (readyTotalAtk + followBurst.maxDmg + boardEotFaceDmg + enemy68Count * 2 >= oppHp) {
          tauntBypassCardsForLethal.add(c.uid);
        }
      } else if (
        (fx.takesControlRandomEnemy || fx.confusesRandomEnemy) &&
        oppBoard.length === 1 &&
        oppTaunts.length === 1 &&
        freeBoardSlots >= 2
      ) {
        // Vol déterministe de l'unique Provocation adverse !
        const followBurst = solveBestBurstPlan({
          hand,
          playerBoard,
          oppBoard: [],
          mp: mp - cost,
          freeBoardSlots: freeBoardSlots - 2,
          oppTauntsCleared: true,
          readyAttackers,
          canUseHeroPower,
          heroPowerAlreadyUsed,
          hpSpec,
          boardHeroPowerFaceBonus,
          playerHp,
          excludeCardUid: c.uid,
        });
        if (readyTotalAtk + followBurst.maxDmg + boardEotFaceDmg >= oppHp) {
          tauntBypassCardsForLethal.add(c.uid);
        }
      }
    }
  }

  const boardOnlyLethal = oppTaunts.length === 0 && readyTotalAtk + boardEotFaceDmg >= oppHp && oppHp > 0;
  const handComboLethal =
    !boardOnlyLethal &&
    oppHp > 0 &&
    ((oppTaunts.length === 0 && readyTotalAtk + boardEotFaceDmg + handBurstDmg >= oppHp) ||
      (oppTaunts.length > 0 && boardEotFaceDmg + handBurstDmg >= oppHp));
  const tauntBypassLethal = tauntBypassCardsForLethal.size > 0;

  // Létal exact à travers des Taunts (résout les multi-hits, Divine Shield, #68, #71, #66, #94, #74-#77)
  let lethalThroughTaunt = false;
  let lethalTauntFirstMoves = new Set();
  if (oppTaunts.length > 0 && !handComboLethal && !tauntBypassLethal && oppHp > 0) {
    const postClearBurst = solveBestBurstPlan({
      hand,
      playerBoard,
      oppBoard: oppBoard.filter((c) => !extractCardEffects(c).flags.hasTaunt),
      mp,
      freeBoardSlots,
      oppTauntsCleared: true,
      readyAttackers: [],
      canUseHeroPower,
      heroPowerAlreadyUsed,
      hpSpec,
      boardHeroPowerFaceBonus,
      playerHp,
    });
    const tauntPlan = solveLethalThroughTaunts({
      readyAttackers,
      oppTaunts,
      oppHp,
      playerHp,
      postClearBurstDmg: postClearBurst.maxDmg,
      boardEotFaceDmg,
    });
    lethalThroughTaunt = tauntPlan.isLethal;
    lethalTauntFirstMoves = tauntPlan.firstMoves;
  }

  // Létal par sacrifice Deathrattle (#71 +2 face vs 1 atk, ou tuer un #68 ennemi) sans Taunt
  const lethalSacrificeMoves = new Set();
  if (oppTaunts.length === 0 && !boardOnlyLethal && !handComboLethal && oppHp > 0) {
    const targetableEnemies = oppBoard.filter((e) => !extractCardEffects(e).flags.hasStealth);
    for (const a of readyAttackers) {
      const aFx = extractCardEffects(a);
      const aAtk = Math.max(0, Number(a.atk) || 0);
      for (const e of targetableEnemies) {
        const eFx = extractCardEffects(e);
        const combat = resolveCombat(a, e, aFx, eFx);
        const selfDrDmg = (combat.attackerDies ? aFx.deathrattleAllCharDmg : 0) + (combat.targetDies ? eFx.deathrattleAllCharDmg : 0);
        if (selfDrDmg >= playerHp) continue;

        let extraFace = -aAtk; // cet attaquant ne tape pas le héros
        if (combat.attackerDies) {
          extraFace += aFx.deathrattleOppHeroDmg + aFx.deathrattleAllCharDmg + aFx.deathrattleSpawnChargeAtk - aFx.healsOpponentOnDeath;
        }
        if (combat.targetDies) {
          extraFace += eFx.deathrattleAllCharDmg;
        }
        if (extraFace > 0 && readyTotalAtk + extraFace + boardEotFaceDmg + handBurstDmg >= oppHp) {
          lethalSacrificeMoves.add(`${a.uid}:${e.uid}`);
        }
      }
    }
  }
  const sacrificeLethal = lethalSacrificeMoves.size > 0;

  const hasLethal =
    boardOnlyLethal || handComboLethal || tauntBypassLethal || lethalThroughTaunt || sacrificeLethal;

  // Menace adverse au prochain tour (exclut Cannot attack chez l'adversaire !)
  const enemyBoardAtk = oppBoard.reduce((sum, c) => {
    const fx = extractCardEffects(c);
    return fx.flags.cannotAttack ? sum : sum + Math.max(0, Number(c.atk) || 0);
  }, 0);
  const playerTauntEffectiveHp = playerTaunts.reduce((sum, c) => {
    const fx = extractCardEffects(c);
    return sum + Math.max(0, Number(c.hp) || 0) + (fx.flags.hasDivineShield ? 3 : 0);
  }, 0);
  const enemyThreatensLethal =
    enemyBoardAtk >= playerHp &&
    (playerTaunts.length === 0 || enemyBoardAtk >= playerHp + playerTauntEffectiveHp);
  const playerInDanger =
    enemyThreatensLethal ||
    (playerHp <= 12 && enemyBoardAtk >= playerHp * 0.6) ||
    (playerHp <= 8 && oppBoard.length > 0);

  // Cartes de synergie d'ordre en main — filtrées uniquement si elles buffent réellement au moins un attaquant prêt !
  let readyHasDS = false;
  let readyHasTaunt = false;
  let readyHasStealth = false;
  let readyHasUnshielded = false;
  for (let i = 0; i < readyAttackers.length; i += 1) {
    const rfx = extractCardEffects(readyAttackers[i]);
    if (rfx.flags.hasDivineShield) readyHasDS = true;
    else readyHasUnshielded = true;
    if (rfx.flags.hasTaunt) readyHasTaunt = true;
    if (rfx.flags.hasStealth) readyHasStealth = true;
  }

  const affordableAttackBuffs = hand.filter((c) => {
    if ((Number(c.cost) || 0) > mp || freeBoardSlots <= 0 || readyAttackers.length === 0) return false;
    const fx = extractCardEffects(c);
    return Boolean(
      fx.buffAllAtkAmount > 0 ||
        (fx.buffDivineShields && readyHasDS) ||
        (fx.buffTaunts && readyHasTaunt) ||
        (fx.buffStealths && readyHasStealth) ||
        fx.buffRandomFriendly
    );
  });

  // Buffs utiles uniquement avant un trade (inclut #34 +2 HP et #19 uniquement si un allié sans bouclier existe et aucun bouclier à recycler)
  const affordableTradeBuffs = hand.filter((c) => {
    if ((Number(c.cost) || 0) > mp || freeBoardSlots <= 0 || readyAttackers.length === 0) return false;
    const fx = extractCardEffects(c);
    return Boolean(
      fx.buffAllAtkAmount > 0 ||
        fx.buffAllHpAmount > 0 ||
        (fx.buffDivineShields && readyHasDS) ||
        (fx.buffTaunts && readyHasTaunt) ||
        (fx.buffStealths && readyHasStealth) ||
        fx.buffRandomFriendly ||
        (fx.giveDivineShieldFriendly && readyHasUnshielded && !readyHasDS)
    );
  });

  const affordableAoeOrDamage = hand.filter((c) => {
    const fx = extractCardEffects(c);
    return (
      (Number(c.cost) || 0) <= mp &&
      freeBoardSlots > 0 &&
      (fx.hasAoeDamage || (fx.destroysAllTaunts && oppTaunts.length > 0))
    );
  });
  const affordableHeroPowerTriggers = hand.filter((c) => {
    const fx = extractCardEffects(c);
    return (Number(c.cost) || 0) + HERO_POWER_COST <= mp && freeBoardSlots > 0 && fx.triggersOnHeroPower && !heroPowerAlreadyUsed;
  });

  // Synergies de soin déjà présentes sur le plateau (#51, #107, #108, #109)
  const ownHealSynergyAllies = playerBoard.filter((c) => extractCardEffects(c).triggersOnOwnHeroHeal);
  const oppHealSynergyAllies = playerBoard.filter((c) => extractCardEffects(c).triggersOnOppHeroHeal);
  const cardPlaySynergyAllies = playerBoard.filter((c) => extractCardEffects(c).triggersOnCardPlay);

  // Hoist des vérifications invariantes utilisées dans scoreAttackMove
  const criticalEnemy = oppBoard.find((e) => {
    const efx = extractCardEffects(e);
    return !efx.flags.hasStealth && (efx.startOfTurnBoardWipe || efx.isRecurring || (!efx.flags.cannotAttack && (Number(e.atk) || 0) >= 4));
  }) ?? null;
  const criticalEnemyIsWipe = Boolean(criticalEnemy && extractCardEffects(criticalEnemy).startOfTurnBoardWipe);

  const maxTurnManaPlan = computeBestFollowUpManaSpend(hand, mp, canUseHeroPower, freeBoardSlots);
  const phase = maxMp <= 3 ? "early" : maxMp <= 6 ? "mid" : "late";

  const sit = {
    playerBoard,
    oppBoard,
    hand,
    mp,
    maxMp,
    phase,
    playerHp,
    playerMaxHp,
    oppHp,
    oppHandSize: gameState.opponent?.handSize ?? 0,
    freeBoardSlots,
    canUseHeroPower,
    heroPowerAlreadyUsed,
    hpSpec,
    talentSpec,
    readyAttackers,
    oppTaunts,
    playerTaunts,
    readyTotalAtk,
    boardEotFaceDmg,
    boardHeroPowerTriggers,
    boardHeroPowerFaceBonus,
    heroPowerSoloFaceDmg,
    handBurstDmg,
    burstCardsForLethal,
    heroPowerNeededForLethal,
    burstHasHpTriggerCard: burstPlan.hasHpTriggerCard,
    burstHasBuffCard: burstPlan.hasBuffCard,
    burstNeedsHpBeforeRefresh: burstPlan.needsHpBeforeRefresh,
    tauntBypassCardsForLethal,
    boardOnlyLethal,
    handComboLethal,
    tauntBypassLethal,
    lethalThroughTaunt,
    lethalTauntFirstMoves,
    lethalSacrificeMoves,
    sacrificeLethal,
    hasLethal,
    canThreatenLethal: hasLethal || readyTotalAtk >= oppHp * 0.7,
    enemyBoardAtk,
    enemyThreatensLethal,
    playerInDanger,
    affordableBoardBuffs: affordableAttackBuffs,
    affordableTradeBuffs,
    affordableAoeOrDamage,
    affordableHeroPowerTriggers,
    ownHealSynergyAllies,
    oppHealSynergyAllies,
    cardPlaySynergyAllies,
    criticalEnemy,
    criticalEnemyIsWipe,
    maxTurnManaSpend: maxTurnManaPlan.spent,
    heroTraits: hpSpec,
  };

  sit.playerThreatByUid = new Map();
  sit.oppThreatByUid = new Map();
  sit.playerBoardValue = playerBoard.reduce((s, c) => s + getCachedThreat(c, "player", sit), 0);
  sit.oppBoardValue = oppBoard.reduce((s, c) => s + getCachedThreat(c, "opponent", sit), 0);

  return sit;
}

/**
 * Évalue une action PLAY(card) selon les règles et les 112 cartes exactes de Magix.
 */
const NOOP_REASONS = {
  length: 1,
  push() {},
  unshift() {},
  set 0(_) {},
};

function scorePlayMove(card, sit, deckContext, includeReasons = false) {
  const cost = Math.max(0, Number(card.cost) || 0);
  const fx = extractCardEffects(card);
  const effStats = getEffectivePlayStats(card, fx, sit);
  const atk = effStats.atk;
  const hp = effStats.hp;
  const name = includeReasons ? getCardShortName(card) : "";
  const reasons = includeReasons ? [] : NOOP_REASONS;

  // --- GARDE-FOU CRITIQUE : Auto-dégâts fatals (#39, #44, #45, #54) + #68 déclenché par AoE/wipe ---
  let triggered68Dmg = 0;
  if (fx.destroysAllMinions) {
    for (let i = 0; i < sit.oppBoard.length; i += 1) {
      triggered68Dmg += extractCardEffects(sit.oppBoard[i]).deathrattleAllCharDmg;
    }
    for (let i = 0; i < sit.playerBoard.length; i += 1) {
      triggered68Dmg += extractCardEffects(sit.playerBoard[i]).deathrattleAllCharDmg;
    }
  } else if (fx.destroysAllEnemyMinions) {
    for (let i = 0; i < sit.oppBoard.length; i += 1) {
      triggered68Dmg += extractCardEffects(sit.oppBoard[i]).deathrattleAllCharDmg;
    }
  } else if (fx.destroysAllTaunts) {
    for (let i = 0; i < sit.oppBoard.length; i += 1) {
      const efx = extractCardEffects(sit.oppBoard[i]);
      if (efx.flags.hasTaunt) triggered68Dmg += efx.deathrattleAllCharDmg;
    }
    for (let i = 0; i < sit.playerBoard.length; i += 1) {
      const pfx = extractCardEffects(sit.playerBoard[i]);
      if (pfx.flags.hasTaunt) triggered68Dmg += pfx.deathrattleAllCharDmg;
    }
  } else if (fx.hasAoeDamage) {
    for (let i = 0; i < sit.oppBoard.length; i += 1) {
      const e = sit.oppBoard[i];
      const efx = extractCardEffects(e);
      if (efx.deathrattleAllCharDmg > 0 && !efx.flags.hasDivineShield && (Number(e.hp) || 0) <= fx.aoeDamageAmount) {
        triggered68Dmg += efx.deathrattleAllCharDmg;
      }
    }
    if (fx.selfHeroDamage > 0) {
      for (let i = 0; i < sit.playerBoard.length; i += 1) {
        const p = sit.playerBoard[i];
        const pfx = extractCardEffects(p);
        if (pfx.deathrattleAllCharDmg > 0 && !pfx.flags.hasDivineShield && (Number(p.hp) || 0) <= fx.aoeDamageAmount) {
          triggered68Dmg += pfx.deathrattleAllCharDmg;
        }
      }
    }
  }

  const totalSelfDmg = fx.selfHeroDamage + fx.selfDamagePerEnemyKilled * sit.oppBoard.length + triggered68Dmg;
  if (totalSelfDmg > 0 && totalSelfDmg >= sit.playerHp) {
    return {
      key: `PLAY:${card.uid}`,
      type: "PLAY",
      cardUid: card.uid,
      label: includeReasons ? `Poser ${name} (${cost} MP)` : "",
      shortAction: includeReasons ? `poser ${name}` : "",
      score: -100,
      reason: includeReasons
        ? `Danger fatal : son Battlecry vous infligerait ${totalSelfDmg} dégâts (vos PV : ${sit.playerHp}) !`
        : "",
      isLethalMove: false,
      hasRandomness: false,
    };
  }

  // Valeur de base des statistiques effectives + mots-clés
  const effectiveAtkForValue = fx.flags.cannotAttack ? atk * 0.35 : atk;
  const statPower = effectiveAtkForValue * 1.25 + hp * 1.0 + (fx.flags.hasDivineShield ? 2.6 : 0);
  const expectedStats = cost * 2.0 + 1.4;
  const efficiencyBonus = clamp((statPower - expectedStats) * 0.9, -2.5, 5.5);

  let score = 4.5 + cost * 1.4 + efficiencyBonus;

  // 1. Létal via #70 / #78 / #54 / vol Taunt ou Burst/Charge/Buff/Trigger Hero Power
  const isLethalOpener = sit.tauntBypassCardsForLethal.has(card.uid);
  const isLethalBurst = sit.handComboLethal && sit.burstCardsForLethal.has(card.uid);
  const isLethalPrePlayPriority =
    isLethalBurst &&
    ((fx.triggersOnHeroPower && sit.heroPowerNeededForLethal) ||
      (sit.burstHasBuffCard && (fx.buffAllAtkAmount > 0 || fx.buffDivineShields || fx.buffTaunts || fx.buffStealths || fx.buffRandomFriendly)));

  if (isLethalOpener) {
    score += 105;
    reasons.push("Neutralise la Provocation adverse et ouvre un létal garanti dès ce tour !");
  } else if (isLethalPrePlayPriority) {
    score += 100;
    reasons.push("À poser en priorité pour débloquer le létal garanti dès ce tour !");
  } else if (isLethalBurst) {
    // Si #106 nécessite d'abord le Pouvoir du héros, laisser HERO_POWER passer avant
    score += fx.refreshesHeroPower && sit.burstNeedsHpBeforeRefresh ? 70 : 88;
    reasons.push("Complète un létal garanti dès ce tour !");
  } else if (sit.boardOnlyLethal && !fx.hasFriendlyBoardBuff && !fx.flags.hasCharge && fx.battlecryFaceDamage === 0) {
    score -= 18;
    reasons.push("Vous avez déjà le létal sur le plateau sans dépenser de mana.");
  }

  // 2. Auto-dégâts non fatals mais dangereux (#39, #44, #45, #54) & dégâts face directs (#9, #15, #20, #39, #57)
  if (totalSelfDmg > 0) {
    if (sit.playerHp - totalSelfDmg <= 5) {
      score -= 8.5;
      reasons.push(`Risqué : vous coûterait ${totalSelfDmg} PV alors que votre vie est déjà basse.`);
    } else {
      score -= totalSelfDmg * 0.7;
    }
  }

  if (fx.battlecryFaceDamage > 0 && !isLethalBurst) {
    const faceMult = sit.oppHp <= 12 ? 1.35 : 0.85;
    score += fx.battlecryFaceDamage * faceMult;
    if (fx.battlecryFaceDamage >= 2 && reasons.length === 0) {
      reasons.push(`Inflige ${fx.battlecryFaceDamage} dégâts directs au héros adverse.`);
    }
  }

  // 3. Survie & Provocation face à une menace létale adverse (+ talent ShieldProtection)
  if (fx.flags.hasTaunt) {
    const shieldBonus = fx.flags.hasDivineShield ? 4.5 : 0;
    if (sit.enemyThreatensLethal) {
      score += 22 + hp * 1.1 + shieldBonus;
      reasons.push("Bloque une menace létale adverse dès ce tour.");
    } else if (sit.playerInDanger) {
      score += 10 + hp * 0.6 + shieldBonus;
      reasons.push("Protège efficacement vos points de vie.");
    } else if (sit.playerBoard.some((ally) => (Number(ally.atk) || 0) >= 3 && (Number(ally.hp) || 0) <= 3)) {
      score += 4.5 + shieldBonus * 0.5;
      reasons.push("Protège vos créatures offensives fragiles sur le plateau.");
    } else {
      score += 2.2 + shieldBonus * 0.4;
    }

    if (sit.talentSpec.healOnPlayTaunt > 0) {
      const missingHp = Math.max(0, sit.playerMaxHp - sit.playerHp);
      const effTalentHeal = Math.min(missingHp, sit.talentSpec.healOnPlayTaunt);
      score += effTalentHeal * 0.8 + sit.ownHealSynergyAllies.length * 3.0;
    }
  }

  // 4. Board wipes (#33, #50, #54) & effets de contrôle de masse (#17, #35, #39, #41, #47, #70, #78, #97-#100)
  if (fx.destroysAllMinions || fx.startOfTurnBoardWipe) {
    const boardDiff = sit.oppBoardValue - sit.playerBoardValue;
    // #50 (0/7) déclenche au tour suivant : moins fiable si l'adversaire a déjà >= 7 d'attaque pour le tuer !
    const doomsayerFragilePenalty = fx.startOfTurnBoardWipe && sit.enemyBoardAtk >= 7 ? 5.5 : 0;
    if (boardDiff >= 5) {
      score += 10 + boardDiff * 1.1 - doomsayerFragilePenalty;
      reasons.push("Nettoie un plateau adverse très menaçant alors que vous êtes en retard.");
    } else if (boardDiff <= -3) {
      score -= 14 + Math.abs(boardDiff);
      reasons.push("Vous dominez déjà le plateau : détruire toutes les créatures vous pénaliserait.");
    } else if (sit.oppBoard.length === 0) {
      score -= 12;
      reasons.push("Terrain adverse vide : gardez ce nettoyeur de plateau pour une vraie menace.");
    } else if (doomsayerFragilePenalty > 0) {
      score -= doomsayerFragilePenalty;
    }
  }

  if (fx.destroysAllEnemyMinions) {
    if (sit.oppBoard.length >= 2) {
      score += 8 + sit.oppBoardValue * 0.95;
      reasons.push(`Élimine ${sit.oppBoard.length} menaces adverses d'un coup.`);
    } else if (sit.oppBoard.length === 0) {
      score -= 14;
      reasons.push("Aucune créature adverse à détruire.");
    }
  }

  if (fx.destroysAllTaunts && !isLethalOpener) {
    // #70 détruit TOUTES les créatures Taunt, y compris les vôtres !
    const oppAllTaunts = sit.oppBoard.filter((c) => extractCardEffects(c).flags.hasTaunt);
    const ownAllTaunts = sit.playerBoard.filter((c) => extractCardEffects(c).flags.hasTaunt);
    const oppTauntVal = oppAllTaunts.reduce((s, c) => s + getCachedThreat(c, "opponent", sit), 0);
    const ownTauntVal = ownAllTaunts.reduce((s, c) => s + getCachedThreat(c, "player", sit), 0);
    if (oppAllTaunts.length > 0) {
      const netVal = oppTauntVal - ownTauntVal;
      score += netVal >= 0 ? 5 + netVal * 1.1 : netVal * 1.3 - 4;
      reasons.push(
        netVal >= 0
          ? `Détruit instantanément ${oppAllTaunts.length} carte(s) Provocation adverse(s).`
          : "Attention : détruirait davantage vos propres Provocations que celles de l'adversaire."
      );
    } else {
      score -= 7 + ownTauntVal * 1.1;
      reasons.push("L'adversaire n'a aucune Provocation : gardez cette carte en réponse.");
    }
  }

  if (fx.destroysRandomEnemy || fx.takesControlRandomEnemy || fx.confusesRandomEnemy) {
    const needsStealSlot = fx.takesControlRandomEnemy || fx.confusesRandomEnemy;
    if (sit.oppBoard.length === 0) {
      score -= 12;
      reasons.push("Plateau adverse vide : l'effet de ce Battlecry serait totalement gaspillé.");
    } else if (needsStealSlot && sit.freeBoardSlots < 2) {
      score -= 11;
      reasons.push(`Pas assez de place sur le plateau (max ${MAX_BOARD_SIZE}) pour voler une créature adverse.`);
    } else {
      const avgEnemyVal = sit.oppBoardValue / sit.oppBoard.length;
      const mult = fx.takesControlRandomEnemy ? 1.6 : fx.confusesRandomEnemy ? 1.25 : 1.05;
      score += avgEnemyVal * mult;
      reasons.push(
        fx.takesControlRandomEnemy
          ? "Vole définitivement une créature adverse et renverse immédiatement le rapport de force."
          : fx.confusesRandomEnemy
            ? "Vole temporairement une créature adverse pour 1 tour (idéal pour échanger ou contourner Taunt)."
            : "Élimine une menace adverse dès son arrivée en jeu."
      );
    }
  }

  if (fx.hasAoeDamage) {
    const enemyKills = sit.oppBoard.filter((c) => {
      const cfx = extractCardEffects(c);
      return !cfx.flags.hasDivineShield && (Number(c.hp) || 0) <= fx.aoeDamageAmount;
    }).length;
    const enemyShieldsPopped = sit.oppBoard.filter((c) => extractCardEffects(c).flags.hasDivineShield).length;
    let ownFriendlyLoss = 0;
    let ownShieldsPopped = 0;
    if (fx.selfHeroDamage > 0) {
      for (let i = 0; i < sit.playerBoard.length; i += 1) {
        const p = sit.playerBoard[i];
        const pfx = extractCardEffects(p);
        if (pfx.flags.hasDivineShield) ownShieldsPopped += 1;
        else if ((Number(p.hp) || 0) <= fx.aoeDamageAmount) ownFriendlyLoss += 1;
      }
    }

    if (sit.oppBoard.length === 0) {
      score -= 6.5;
      reasons.push("Ligne adverse vide : conserver cet effet de zone est plus rentable.");
    } else {
      score +=
        enemyKills * 4.5 +
        enemyShieldsPopped * 2.8 +
        sit.oppBoard.length * 1.4 -
        ownFriendlyLoss * 2.8 -
        ownShieldsPopped * 2.2;
      if (enemyKills > 0 || enemyShieldsPopped > 0) {
        reasons.push(
          enemyShieldsPopped > 0
            ? `Brise ${enemyShieldsPopped} Bouclier(s) divin(s) et affaiblit toute la ligne adverse.`
            : `Élimine ${enemyKills} créature(s) adverse(s) avec son effet de zone.`
        );
      }
    }
  }

  if (fx.setsAllStatsTo3) {
    const oppDelta = sit.oppBoard.reduce((s, c) => s + ((Number(c.atk) || 0) + (Number(c.hp) || 0) - 6), 0);
    const ownDelta = sit.playerBoard.reduce((s, c) => s + (6 - ((Number(c.atk) || 0) + (Number(c.hp) || 0))), 0);
    const swing = oppDelta + ownDelta;
    score += swing * 0.7;
    if (swing >= 4) reasons.push("Réduit nettement les grosses créatures adverses à 3/3.");
    else if (swing <= -4) reasons.push("Affaiblirait davantage vos propres créatures que celles de l'adversaire.");
  }

  if (fx.silencesAll && !isLethalOpener) {
    // #78 silence TOUS les serviteurs : calculer le bilan net (effets adverses neutralisés - vos propres effets perdus)
    let oppBenefit = 0;
    for (let i = 0; i < sit.oppBoard.length; i += 1) {
      const efx = extractCardEffects(sit.oppBoard[i]);
      if (efx.flags.cannotAttack) oppBenefit -= 2.5;
      else if (efx.healsOpponentOnDeath > 0 && efx.healsOwnOnDeath === 0) oppBenefit -= 1.0;
      else if ((sit.oppBoard[i].mechanics?.length ?? 0) > 0) {
        oppBenefit += efx.startOfTurnBoardWipe ? 5.0 : efx.isRecurring || efx.flags.hasDivineShield || efx.flags.hasTaunt ? 3.0 : 2.2;
      }
    }
    let ownLoss = 0;
    for (let i = 0; i < sit.playerBoard.length; i += 1) {
      const pfx = extractCardEffects(sit.playerBoard[i]);
      if (pfx.flags.cannotAttack) oppBenefit += 3.5; // débloque votre 3/8 #81 !
      else if (pfx.healsOpponentOnDeath > 0 && pfx.healsOwnOnDeath === 0) oppBenefit += 1.5;
      else if ((sit.playerBoard[i].mechanics?.length ?? 0) > 0) {
        ownLoss += pfx.isRecurring || pfx.flags.hasDivineShield || pfx.flags.hasTaunt ? 2.8 : 1.8;
      }
    }
    const netSilence = oppBenefit - ownLoss;
    if (netSilence > 0.5) {
      score += netSilence;
      reasons.push("Neutralise favorablement les effets spéciaux sur le plateau.");
    } else {
      score += netSilence - 4.5;
      reasons.push("Silence défavorable ou inutile compte tenu de vos propres effets en jeu.");
    }
  }

  // 5. Buffs tribaux & synergies de plateau exactes (#18, #19, #24, #34, #55, #58, #59, #80, #84, #102)
  if (fx.buffDivineShields) {
    const dsAllies = sit.playerBoard.filter((c) => extractCardEffects(c).flags.hasDivineShield).length;
    if (dsAllies >= 1) {
      score += dsAllies * 5.2;
      reasons.push(`Synergie massive : +3/+3 sur ${dsAllies} allié(s) avec Bouclier divin.`);
    } else {
      score -= 6.5;
      reasons.push("Aucun autre allié Bouclier divin sur le plateau pour rentabiliser ce +3/+3.");
    }
  } else if (fx.buffTaunts) {
    const tauntAllies = sit.playerBoard.filter((c) => extractCardEffects(c).flags.hasTaunt).length;
    if (tauntAllies === 0) {
      score -= 6.5;
      reasons.push("Aucun allié Provocation sur le plateau : son bonus +2/+2 serait gaspillé.");
    } else {
      score += tauntAllies * 4.4;
      reasons.push(`Renforce ${tauntAllies} allié(s) Provocation (+2/+2).`);
    }
  } else if (fx.buffStealths) {
    const stealthAllies = sit.playerBoard.filter((c) => extractCardEffects(c).flags.hasStealth).length;
    if (stealthAllies === 0) {
      score -= 6.5;
      reasons.push("Aucun allié Camouflé sur le plateau : son bonus +2/+2 serait gaspillé.");
    } else {
      score += stealthAllies * 4.4;
      reasons.push(`Renforce ${stealthAllies} allié(s) Camouflé(s) (+2/+2).`);
    }
  } else if (fx.giveDivineShieldFriendly) {
    // #19 : cible 1 allié aléatoire — attaquer d'abord si un allié prêt a déjà un Bouclier divin à recycler (§4/§6.4) !
    const unshieldedAllies = sit.playerBoard.filter((c) => !extractCardEffects(c).flags.hasDivineShield).length;
    const readyShieldedAllies = sit.readyAttackers.filter((c) => extractCardEffects(c).flags.hasDivineShield).length;
    if (sit.playerBoard.length === 0) {
      score -= 6.5;
      reasons.push("Votre plateau est vide : le Bouclier divin serait gaspillé.");
    } else if (unshieldedAllies === 0) {
      score -= readyShieldedAllies > 0 ? 7.5 : 5.5;
      reasons.push("Tous vos alliés ont déjà un Bouclier divin : attaquez d'abord pour le recycler !");
    } else {
      // S'il existe un allié avec DS qui peut attaquer, léger malus si risque de tomber sur lui
      const hitChance = unshieldedAllies / sit.playerBoard.length;
      score += 4.8 * hitChance - (readyShieldedAllies > 0 ? 2.5 : 0);
      reasons.push("Confère un Bouclier divin à un allié pour sécuriser un échange.");
    }
  } else if (fx.buffRandomFriendly) {
    // #59 : +1/+1 sur 1 SEUL allié aléatoire (pas tout le plateau)
    if (sit.playerBoard.length === 0) {
      score -= 5.0;
      reasons.push("Votre plateau est vide : le +1/+1 serait gaspillé.");
    } else {
      score += 3.2 + (sit.readyAttackers.length > 0 ? 1.4 : 0);
      reasons.push("Renforce un allié (+1/+1) pour améliorer vos échanges.");
    }
  } else if (fx.buffAllAtkAmount > 0 || fx.buffAllHpAmount > 0) {
    const allyCount = sit.playerBoard.length;
    if (allyCount === 0) {
      score -= 6.5;
      reasons.push("Votre plateau est vide : son bonus d'alliés serait gaspillé.");
    } else {
      const readyCount = sit.readyAttackers.length;
      const powerMult = fx.buffAllAtkAmount >= 2 ? 3.5 : fx.buffAllAtkAmount > 0 ? 2.6 : 2.3;
      score += allyCount * powerMult + (fx.buffAllAtkAmount > 0 ? readyCount * 1.8 : readyCount * 0.8);
      if (readyCount > 0) {
        reasons.push(`Renforce ${allyCount} allié(s) avant vos attaques.`);
      } else {
        reasons.push(`Belle synergie de plateau avec vos ${allyCount} allié(s).`);
      }
    }
  }

  if (fx.giveTauntLeftmost) {
    if (sit.playerBoard.length === 0) {
      score -= 3.0;
    } else {
      const leftmost = sit.playerBoard[0];
      const lmFx = extractCardEffects(leftmost);
      if (lmFx.flags.cannotAttack && !lmFx.flags.hasTaunt) {
        score += 6.5;
        reasons.push("Excellente synergie : donne Provocation à votre 3/8 « Cannot attack » !");
      } else if (!lmFx.flags.hasTaunt && !lmFx.flags.hasStealth && (Number(leftmost.hp) || 0) >= 4) {
        score += 3.2 + (sit.enemyThreatensLethal ? 8.0 : 0);
        reasons.push("Transforme votre créature la plus à gauche en solide mur de défense.");
      } else if (lmFx.flags.hasTaunt || lmFx.flags.hasStealth) {
        score -= 2.0;
      }
    }
  }

  if (fx.giveStealthLeftmost) {
    // #102 : Give stealth to your left most minion
    if (sit.playerBoard.length === 0) {
      score -= 4.5;
    } else {
      const leftmost = sit.playerBoard[0];
      const lmFx = extractCardEffects(leftmost);
      if (lmFx.flags.hasTaunt) {
        // Donner Stealth à un Taunt désactive sa Provocation !
        score -= sit.playerInDanger ? 6.5 : 3.0;
        reasons.push("Attention : camoufler votre Provocation désactiverait sa protection.");
      } else if (lmFx.flags.hasStealth) {
        score -= 3.5;
      } else if (lmFx.isRecurring || lmFx.triggersOnHeroPower || lmFx.triggersOnCardPlay) {
        score += 5.5;
        reasons.push("Protège votre moteur passif le plus à gauche grâce à Camouflage.");
      } else if ((Number(leftmost.atk) || 0) >= 4) {
        score += 3.2;
      }
    }
  }

  // 6. Synergies Pouvoir du héros (#60, #61, #62, #106)
  if (fx.triggersOnHeroPower && !sit.heroPowerAlreadyUsed && sit.mp >= cost + HERO_POWER_COST) {
    score += 5.5 + sit.oppBoard.length * fx.heroPowerAoeDmg * 1.4 + fx.heroPowerLeech * 1.6;
    reasons.push("À poser avant votre Pouvoir du héros pour déclencher immédiatement son effet !");
  }
  if (fx.refreshesHeroPower) {
    if (sit.heroPowerAlreadyUsed) {
      score += 4.5;
      reasons.push("Réinitialise votre Pouvoir du héros déjà utilisé ce tour-ci.");
    } else if (sit.mp >= cost + HERO_POWER_COST) {
      score -= 2.5;
      reasons.push("Utilisez d'abord votre Pouvoir du héros avant de poser cette carte pour le rafraîchir.");
    }
  }

  // 7. Soins & synergie #51 / #107 / #108
  if (fx.battlecryHealOwnHero > 0) {
    const missingHp = Math.max(0, sit.playerMaxHp - sit.playerHp);
    const healTriggers = sit.ownHealSynergyAllies.length;
    if (missingHp === 0 && healTriggers === 0) {
      score -= 2.6;
      reasons.push("Vos PV sont déjà au maximum : le soin serait gaspillé.");
    } else {
      const effectiveHeal = Math.min(missingHp, fx.battlecryHealOwnHero);
      score += effectiveHeal * 0.7 + healTriggers * 4.0 + (sit.playerInDanger ? effectiveHeal * 0.8 : 0);
      if (healTriggers > 0) {
        reasons.push(`Soigne votre héros et active ${healTriggers} synergie(s) de soin sur le plateau !`);
      } else if (effectiveHeal >= 4) {
        reasons.push(`Restaure ${effectiveHeal} PV précieux à votre héros.`);
      }
    }
  }

  // 8. Limite stricte de 8 cartes en main (pioche / ajout en main + #104 pioche adverse)
  if (fx.cardsAddedToHand > 0) {
    const handAfterPlay = sit.hand.length - 1;
    const overflow = Math.max(0, handAfterPlay + fx.cardsAddedToHand - MAX_HAND_SIZE);
    if (overflow > 0) {
      score -= overflow * 4.5;
      reasons.push(`Attention : limite de ${MAX_HAND_SIZE} cartes en main dépassée (${overflow} carte(s) perdue(s)).`);
    } else if (sit.hand.length <= 3) {
      score += 4.8 + fx.cardsAddedToHand * 1.5;
      reasons.push("Recharge votre main pour garder des options aux prochains tours.");
    } else {
      score += 2.0 + fx.cardsAddedToHand;
    }
  }
  if (fx.opponentDraws > 0) {
    // #104 : Both players draw 2 cards (attention à ne pas recharger la main adverse, sauf pour le meuler à 7-8 cartes !)
    const oppOverflow = Math.max(0, sit.oppHandSize + fx.opponentDraws - MAX_HAND_SIZE);
    const oppCardsGained = fx.opponentDraws - oppOverflow;
    score += oppOverflow * 2.5 - oppCardsGained * 1.5;
  }

  // 9. Effets récurrents (#36, #37, #38, #49, #51, #82, #85, #92, #93, #107, #108), Deathrattles, Défausse, Ramp, Invocations
  if (fx.startOfTurnFaceDamage > 0) {
    score += fx.startOfTurnFaceDamage * 2.1 + (sit.oppHp <= 12 ? 1.5 : 0);
  }
  if (fx.startOfTurnSpawnTaunt) {
    score += 5.4;
  }
  if (fx.startOfTurnSelfBuff) {
    score += sit.phase === "early" ? 4.4 : 2.8;
  }
  if (fx.startOfTurnAllyHpBuff) {
    score += 1.6 + Math.min(3, sit.playerBoard.length) * 0.8;
  }
  if (fx.endOfTurnEnemyAoeDmg > 0) {
    let eotKills = 0;
    let eotShields = 0;
    for (let i = 0; i < sit.oppBoard.length; i += 1) {
      const e = sit.oppBoard[i];
      const efx = extractCardEffects(e);
      if (efx.flags.hasDivineShield) eotShields += 1;
      else if ((Number(e.hp) || 0) <= fx.endOfTurnEnemyAoeDmg) eotKills += 1;
    }
    score += 2.8 + sit.oppBoard.length * 1.3 + eotKills * 3.0 + eotShields * 2.0;
  }

  if (fx.triggersOnCardPlay) {
    // #36 : inciter à la poser AVANT d'autres cartes jouables ce tour-ci
    const followPlayableCount = sit.hand.filter(
      (c) => c.uid !== card.uid && (Number(c.cost) || 0) <= sit.mp - cost
    ).length;
    score += 2.2 + followPlayableCount * 2.1;
  }

  if (fx.triggersOnOwnHeroHeal) {
    // #51, #107, #108 : inciter à poser AVANT un soin en main ou un Hero Power soigneur
    const canHealAfter =
      (sit.canUseHeroPower &&
        sit.mp >= cost + HERO_POWER_COST &&
        (sit.hpSpec.healsOwnHero > 0 || sit.talentSpec.healOnHeroPower > 0)) ||
      sit.hand.some(
        (c) => c.uid !== card.uid && (Number(c.cost) || 0) <= sit.mp - cost && extractCardEffects(c).battlecryHealOwnHero > 0
      );
    score += 1.5 + (canHealAfter ? 3.2 * fx.ownHeroHealGain : 0);
  }

  if (fx.gainsOnKill) {
    // #40 (2/3 Charge, +1/+2 après kill) : gros bonus si un ennemi <= 2 PV est tuable immédiatement !
    const hasImmediateKill = sit.oppBoard.some((e) => {
      const efx = extractCardEffects(e);
      return !efx.flags.hasStealth && !efx.flags.hasDivineShield && (Number(e.hp) || 0) <= atk && (Number(e.atk) || 0) < hp;
    });
    score += hasImmediateKill ? 4.2 : 1.4;
  }

  // Valeur intrinsèque des Râles d'agonie positifs à la pose (#63, #64, #65, #66, #67, #69, #71, #72, #94, #105)
  if (fx.deathrattleSpawnPower > 0) {
    score += fx.deathrattleSpawnPower * 0.5;
  }
  if (fx.deathrattleDestroyRandomEnemy) {
    score += 3.5;
  }
  if (fx.deathrattleBuffAllies > 0) {
    score += 1.2 + sit.playerBoard.length * 1.1;
  }
  if (fx.deathrattleOppHeroDmg > 0) {
    score += fx.deathrattleOppHeroDmg * (sit.oppHp <= 12 ? 1.4 : 0.9);
  }
  if (fx.deathrattleDraw > 0) {
    score += 2.0;
  }
  if (fx.healsOwnOnDeath > 0 && fx.healsOpponentOnDeath === 0) {
    score += sit.playerInDanger ? 3.2 : 1.6;
  }

  if (fx.discardsOpponent) {
    if (sit.oppHandSize === 0) {
      score -= 5.0;
      reasons.push("La main adverse est vide : l'effet de défausse est perdu.");
    } else {
      score += 4.5;
      reasons.push("Prive l'adversaire d'une ressource en main.");
    }
  }

  if (fx.gainsCrystal) {
    score += sit.maxMp <= 6 ? 5.2 : sit.maxMp >= 10 ? -2.0 : 2.0;
    if (sit.maxMp <= 6 && reasons.length === 0) {
      reasons.push("Accélère votre courbe de mana pour les prochains tours.");
    }
  }

  if (fx.reducesHandCost) {
    score += Math.max(0, sit.hand.length - 1) * 1.3;
    if (sit.hand.length >= 4 && reasons.length === 0) {
      reasons.push(`Réduit le coût de vos ${sit.hand.length - 1} autre(s) carte(s) en main en fin de tour.`);
    }
  }

  if (fx.battlecrySpawnCount > 0) {
    const actualSpawns = Math.min(fx.battlecrySpawnCount, Math.max(0, sit.freeBoardSlots - 1));
    const wastedSpawns = fx.battlecrySpawnCount - actualSpawns;
    score += actualSpawns * (fx.battlecrySpawnChargeAtk > 0 ? 2.6 : 2.0) - wastedSpawns * 2.2;
    if (wastedSpawns > 0 && reasons.length === 0) {
      reasons.push(`Manque de place sur le board (max ${MAX_BOARD_SIZE}) : ${wastedSpawns} invocation(s) perdue(s).`);
    }
  }

  if (fx.scalesWithHand || fx.scalesWithBoard || fx.scalesWith1Atk) {
    if (atk >= cost + 1) {
      score += 3.5;
      if (reasons.length === 0) {
        reasons.push(`Arrive avec d'excellentes stats (${atk}/${hp}) grâce à la situation actuelle.`);
      }
    } else if (atk <= 2) {
      score -= 4.5;
      if (reasons.length === 0) {
        reasons.push(`Statistiques actuelles faibles (${atk}/${hp}) : plus rentable avec davantage de synergies.`);
      }
    }
  }

  if (fx.returnsFriendlyToHand) {
    // #101 : Return a random friendly minion to your hand
    if (sit.playerBoard.length === 0) {
      score += 0.5;
    } else {
      const avgOwnVal = sit.playerBoardValue / sit.playerBoard.length;
      const bounceOverflow = sit.hand.length >= MAX_HAND_SIZE;
      score -= avgOwnVal * 0.45 + (bounceOverflow ? 4.5 : 0);
    }
  }

  if (fx.flags.cannotAttack && !sit.hand.some((c) => extractCardEffects(c).giveTauntLeftmost || extractCardEffects(c).silencesAll)) {
    score -= 2.8;
    if (reasons.length === 0) {
      reasons.push("Ne peut pas attaquer seule : utile surtout avec un don de Provocation ou un Silence.");
    }
  }

  // Synergie #36 (Every time you play a card, gain +1/+1) déjà sur le plateau
  if (sit.cardPlaySynergyAllies.length > 0) {
    score += sit.cardPlaySynergyAllies.length * 1.4;
  }

  const healStopsLethal =
    fx.battlecryHealOwnHero > 0 &&
    Math.min(sit.playerMaxHp, sit.playerHp + fx.battlecryHealOwnHero) > sit.enemyBoardAtk;
  const stopsLethal = Boolean(
    fx.flags.hasTaunt ||
      healStopsLethal ||
      fx.destroysAllMinions ||
      fx.destroysAllEnemyMinions ||
      fx.destroysRandomEnemy ||
      (fx.takesControlRandomEnemy && sit.oppBoard.length > 0 && sit.freeBoardSlots >= 2) ||
      (fx.confusesRandomEnemy && sit.oppBoard.length > 0 && sit.freeBoardSlots >= 2) ||
      fx.setsAllStatsTo3 ||
      (fx.giveTauntLeftmost && sit.playerBoard.length > 0) ||
      fx.hasAoeDamage ||
      fx.flags.hasCharge ||
      fx.battlecrySpawnChargeAtk > 0
  );
  if (sit.enemyThreatensLethal && !sit.hasLethal && !stopsLethal) {
    score -= 11;
    reasons.unshift("Ne répond pas à la menace létale adverse sur le plateau.");
  }

  // 10. Courbe de mana restante (en tenant compte de #106 Refresh Hero Power)
  const remainingMp = sit.mp - cost;
  const otherHand = sit.hand.filter((c) => c.uid !== card.uid);
  const canFollowUpHp = sit.canUseHeroPower || fx.refreshesHeroPower;
  const followUp = computeBestFollowUpManaSpend(
    otherHand,
    remainingMp,
    canFollowUpHp,
    Math.max(0, sit.freeBoardSlots - 1)
  );
  const totalManaUsed = cost + followUp.spent;

  if (sit.mp > 0 && totalManaUsed === sit.mp) {
    score += 3.6;
    if (followUp.cardsPlayed > 0 && reasons.length === 0) {
      reasons.push(`Courbe parfaite (${totalManaUsed}/${sit.mp} MP) en combo avec votre main.`);
    } else if (reasons.length === 0) {
      reasons.push(`Utilise parfaitement tout votre mana (${sit.mp}/${sit.mp} MP).`);
    }
  } else if (sit.maxTurnManaSpend > totalManaUsed) {
    const wastedGap = sit.maxTurnManaSpend - totalManaUsed;
    score -= wastedGap * 1.1;
  }

  // 11. Vulnérabilité au tour suivant (hors Divine Shield / Stealth / Charge / Taunt / Deathrattle ; inclut ennemis Divine Shield !)
  if (!fx.flags.hasCharge && !fx.flags.hasStealth && !fx.flags.hasTaunt && !fx.flags.hasDeathrattle && !fx.flags.hasDivineShield && hp > 0) {
    const freeKillers = sit.oppBoard.filter((e) => {
      const efx = extractCardEffects(e);
      if (efx.flags.cannotAttack) return false;
      return (Number(e.atk) || 0) >= hp && (efx.flags.hasDivineShield || (Number(e.hp) || 0) > atk);
    });
    if (freeKillers.length > 0 && cost >= 3) {
      score -= 2.8;
      if (reasons.length === 0) {
        reasons.push("Vulnérable : une créature adverse peut l'éliminer gratuitement au prochain tour.");
      }
    }
  }

  // 12. Adaptation à la stratégie du deck
  if (deckContext.archetypeKey === "aggro") {
    if (atk >= cost + 1 || fx.flags.hasCharge || fx.flags.hasStealth || fx.battlecryFaceDamage > 0) score += 1.5;
  } else if (deckContext.archetypeKey === "control") {
    if (fx.flags.hasTaunt || fx.hasHeal || fx.hasDraw || fx.hasAoeDamage || fx.destroysAllMinions) score += 1.7;
  } else if (deckContext.archetypeKey === "synergy") {
    if (fx.hasFriendlyBoardBuff || fx.hasSummon || fx.flags.hasDivineShield || fx.triggersOnHeroPower) score += 1.7;
  }

  if (reasons.length === 0) {
    if (fx.flags.hasDivineShield) {
      reasons.push("Bouclier divin : garantit un échange très rentable grâce au premier coup absorbé.");
    } else if (fx.flags.hasCharge) {
      reasons.push("Impact immédiat sur le plateau grâce à Charge.");
    } else if (fx.flags.hasStealth) {
      reasons.push("Menace camouflée difficile à contrer pour l'adversaire.");
    } else {
      reasons.push("Développe votre présence sur le terrain avec un bon rapport coût/stats.");
    }
  }

  return {
    key: `PLAY:${card.uid}`,
    type: "PLAY",
    cardUid: card.uid,
    label: includeReasons ? `Poser ${name} (${cost} MP)` : "",
    shortAction: includeReasons ? `poser ${name}` : "",
    score,
    reason: includeReasons ? reasons[0] : "",
    isLethalMove: isLethalOpener || isLethalBurst,
    hasRandomness: Boolean(
      fx.destroysRandomEnemy ||
        fx.takesControlRandomEnemy ||
        fx.confusesRandomEnemy ||
        fx.discardsOpponent ||
        (fx.buffRandomFriendly && sit.playerBoard.length > 1) ||
        (fx.giveDivineShieldFriendly && sit.playerBoard.length > 1) ||
        (fx.returnsFriendlyToHand && sit.playerBoard.length > 1)
    ),
  };
}

/**
 * Évalue une attaque précise ATTACK(attacker, targetCard | HERO) avec gestion exacte de Divine Shield.
 */
function scoreAttackMove(attacker, target, sit, deckContext, includeReasons = false) {
  const atk = Math.max(0, Number(attacker.atk) || 0);
  const attackerFx = extractCardEffects(attacker);
  const attackerName = includeReasons ? getCardShortName(attacker) : "";
  const attackerValue = getCachedThreat(attacker, "player", sit);
  const reasons = includeReasons ? [] : NOOP_REASONS;

  const hasAtkBuffBeforeFace = sit.affordableBoardBuffs.length > 0 && !sit.boardOnlyLethal;
  const hasBuffBeforeTrade = sit.affordableTradeBuffs.length > 0 && !sit.boardOnlyLethal;
  const hasAoeBeforeTrade = sit.affordableAoeOrDamage.length > 0 && target !== "HERO" && !sit.boardOnlyLethal;

  // --- CAS A : ATTAQUE SUR LE HÉROS ADVERSE ---
  if (target === "HERO") {
    const isInstantLethal = atk >= sit.oppHp && sit.oppHp > 0;
    let score = 5.5 + atk * 1.45;

    if (isInstantLethal) {
      score = 130 + atk;
      reasons.push("Coup fatal : termine la partie immédiatement !");
    } else if (sit.boardOnlyLethal) {
      score = 105 + atk;
      reasons.push("Fait partie du létal garanti sur le plateau ce tour-ci.");
    } else if (sit.handComboLethal) {
      // Si un buff en main est requis pour le létal, le laisser passer avant l'attaque !
      score = (sit.burstHasBuffCard ? 78 : 88) + atk;
      reasons.push("Prépare le létal garanti ce tour-ci avec vos cartes en main.");
    } else {
      const pressureRatio = sit.oppHp > 0 ? atk / sit.oppHp : 1;
      score += pressureRatio * 8;

      if (deckContext.archetypeKey === "aggro") score += 2.6;
      else if (deckContext.archetypeKey === "control" && sit.oppBoard.length > 0) score -= 2.2;

      if (sit.enemyThreatensLethal) {
        score -= 30;
        reasons.push("Danger : l'adversaire a le létal au prochain tour si vous ignorez son plateau.");
      } else if (sit.playerInDanger && sit.oppBoard.length > 0) {
        score -= 10;
        reasons.push("Risqué : vos PV sont bas et la menace adverse reste intacte.");
      }

      if (sit.criticalEnemy && !sit.enemyThreatensLethal) {
        score -= sit.criticalEnemyIsWipe ? 8 : 3.5;
      }

      if (attackerFx.flags.hasStealth && !sit.hasLethal && sit.oppHp - atk > 8) {
        score -= 1.8;
        if (reasons.length === 0) {
          reasons.push("Révèle votre carte camouflée pour des dégâts non décisifs.");
        }
      }

      // Règle Magix : Confused = créature volée 1 tour -> la rentabiliser avant qu'elle ne retourne chez l'adversaire !
      if (attackerFx.flags.hasConfused) {
        score += 3.5;
      }

      if (reasons.length === 0) {
        if (sit.oppBoard.length === 0) {
          reasons.push(`Inflige ${atk} dégâts directs au héros adverse sur un terrain dégagé.`);
        } else if (sit.oppHp - atk <= 8) {
          reasons.push(`Met le héros adverse sous forte pression (${Math.max(0, sit.oppHp - atk)} PV restants).`);
        } else {
          reasons.push(`Applique ${atk} dégâts directs au héros adverse.`);
        }
      }
    }

    if (hasAtkBuffBeforeFace && !isInstantLethal) score -= 4.2;

    return {
      key: `ATTACK:${attacker.uid}:0`,
      type: "ATTACK",
      attackerUid: attacker.uid,
      targetUid: 0,
      label: includeReasons ? `Attaquer le héros adverse avec ${attackerName}` : "",
      shortAction: includeReasons ? `attaquer le héros adverse avec ${attackerName}` : "",
      score,
      reason: includeReasons ? reasons[0] : "",
      isLethalMove: isInstantLethal || sit.boardOnlyLethal || sit.handComboLethal,
      hasRandomness: false,
    };
  }

  // --- CAS B : ATTAQUE SUR UNE CARTE ADVERSE (résolution combat partagée via resolveCombat) ---
  const targetAtk = Math.max(0, Number(target.atk) || 0);
  const targetHp = Math.max(0, Number(target.hp) || 0);
  const targetFx = extractCardEffects(target);
  const targetName = includeReasons ? getCardShortName(target) : "";
  const targetValue = getCachedThreat(target, "opponent", sit);

  const combat = resolveCombat(attacker, target, attackerFx, targetFx);
  const { popsTargetShield, attackerShieldAbsorbs, targetDies, attackerDies, overkill } = combat;

  // --- GARDE-FOU CRITIQUE : Suicide via Râle d'agonie #68 (Deal 2 damage to all characters) ---
  const totalSelfDrDmg =
    (attackerDies ? attackerFx.deathrattleAllCharDmg : 0) +
    (targetDies ? targetFx.deathrattleAllCharDmg : 0);
  if (totalSelfDrDmg > 0 && totalSelfDrDmg >= sit.playerHp) {
    return {
      key: `ATTACK:${attacker.uid}:${target.uid}`,
      type: "ATTACK",
      attackerUid: attacker.uid,
      targetUid: target.uid,
      label: includeReasons ? `Attaquer ${targetName} avec ${attackerName}` : "",
      shortAction: includeReasons ? `attaquer ${targetName} avec ${attackerName}` : "",
      score: -100,
      reason: includeReasons
        ? `Danger fatal : le Râle d'agonie vous infligerait ${totalSelfDrDmg} dégâts (vos PV : ${sit.playerHp}) !`
        : "",
      isLethalMove: false,
      hasRandomness: false,
    };
  }

  const pairKey = `${attacker.uid}:${target.uid}`;
  const isLethalTauntStep = sit.lethalTauntFirstMoves.has(pairKey);
  const isLethalSacrifice = sit.lethalSacrificeMoves.has(pairKey);

  // Vérifie si cet échange sacrifie un létal garanti sur le héros (boardOnly ou handCombo sans Taunt)
  if (
    !isLethalSacrifice &&
    (sit.boardOnlyLethal || (sit.handComboLethal && sit.oppTaunts.length === 0)) &&
    !targetFx.flags.hasTaunt
  ) {
    const remainingFace =
      sit.readyTotalAtk - atk + sit.boardEotFaceDmg + (sit.handComboLethal ? sit.handBurstDmg : 0);
    if (remainingFace < sit.oppHp) {
      return {
        key: `ATTACK:${attacker.uid}:${target.uid}`,
        type: "ATTACK",
        attackerUid: attacker.uid,
        targetUid: target.uid,
        label: includeReasons ? `Attaquer ${targetName} avec ${attackerName}` : "",
        shortAction: includeReasons ? `attaquer ${targetName} avec ${attackerName}` : "",
        score: -25,
        reason: includeReasons
          ? "Vous ratez une victoire garantie : attaquez directement le héros adverse !"
          : "",
        isLethalMove: false,
        hasRandomness: false,
      };
    }
  }

  let score = 0;

  // Létal exact à travers Taunt (uniquement les paires validées par le solveur exact) ou sacrifice létal (#71/#68)
  if (isLethalTauntStep) {
    score += 92 + (targetDies ? 6 - overkill * 1.5 : popsTargetShield ? 4 - atk * 1.2 : 2 - atk * 0.5);
    reasons.push("Ouvre exactement le passage à travers la Provocation pour gagner ce tour-ci !");
  } else if (isLethalSacrifice) {
    score += 95;
    reasons.push("Déclenche un Râle d'agonie fatal pour terminer la partie ce tour-ci !");
  }

  // Règle Magix : si l'attaquant est Confused (volé 1 tour), sa mort est un GAIN (il ne retourne pas chez l'adversaire !)
  const isStolenTemp = attackerFx.flags.hasConfused;
  const effectiveAttackerCost = isStolenTemp ? -attackerValue * 0.65 : attackerValue;

  // --- SOUS-CAS SPÉCIFIQUE MAGIX : LA CIBLE A UN DIVINE SHIELD ---
  if (popsTargetShield) {
    const smallerShieldPopper = sit.readyAttackers.find(
      (other) => other.uid !== attacker.uid && (Number(other.atk) || 0) < atk - 1
    );
    const canKillAfterPop = sit.readyAttackers.some(
      (other) => other.uid !== attacker.uid && (Number(other.atk) || 0) >= targetHp
    );

    if (smallerShieldPopper && atk >= 4 && !isStolenTemp) {
      score -= 4.5 + atk * 0.7;
      reasons.push(
        `Gaspille ${atk} d'attaque sur un Bouclier divin : brisez-le d'abord avec une plus petite carte.`
      );
    } else if (!attackerDies && (canKillAfterPop || targetFx.flags.hasTaunt || attackerShieldAbsorbs || isStolenTemp)) {
      score += 6.2 + (canKillAfterPop ? 2.8 : 0) - (attackerShieldAbsorbs ? 0 : targetAtk * 0.55) + (isStolenTemp ? 2.5 : 0);
      reasons.push(
        canKillAfterPop
          ? `Brise le Bouclier divin de ${targetName} pour permettre à un autre allié de l'achever.`
          : `Brise proprement le Bouclier divin de ${targetName} sans perdre votre carte.`
      );
    } else if (
      attackerDies &&
      (isStolenTemp || (canKillAfterPop && (targetFx.flags.hasTaunt || sit.enemyThreatensLethal || targetValue > attackerValue * 1.4)))
    ) {
      score += 3.5 + targetValue * 0.45 - effectiveAttackerCost * 0.85;
      reasons.push(`Sacrifie ${attackerName} pour briser le Bouclier divin de ${targetName}.`);
    } else {
      score -= 6.5 + (attackerDies ? effectiveAttackerCost : targetAtk * 0.8);
      reasons.push(`Ne fait que briser le Bouclier divin de ${targetName} en subissant la riposte.`);
    }
  } else {
    // --- COMBAT STANDARD (cible sans Divine Shield) ---
    const cleanerKillerExists =
      targetDies &&
      !isStolenTemp &&
      sit.readyAttackers.some((other) => {
        if (other.uid === attacker.uid) return false;
        const oFx = extractCardEffects(other);
        const oAtk = Number(other.atk) || 0;
        const oHp = Number(other.hp) || 0;
        const otherKills = oAtk >= targetHp;
        const otherSurvives = (oFx.flags.hasDivineShield && targetAtk > 0) || targetAtk < oHp;
        if (!otherKills) return false;
        if (!attackerDies && otherSurvives && oAtk < atk - 1 && !attackerFx.gainsOnKill) return true;
        if (attackerDies && otherSurvives) return true;
        if (attackerDies && !otherSurvives && getCachedThreat(other, "player", sit) + 1.5 < attackerValue) {
          return true;
        }
        return false;
      });

    const singleAllyAlreadyKills = sit.readyAttackers.some(
      (other) => other.uid !== attacker.uid && (Number(other.atk) || 0) >= targetHp
    );
    const remainingTargetHp = Math.max(0, targetHp - atk);
    const canFollowUpKill =
      !targetDies &&
      !singleAllyAlreadyKills &&
      sit.readyAttackers.some(
        (other) => other.uid !== attacker.uid && (Number(other.atk) || 0) >= remainingTargetHp
      );

    if (targetDies && !attackerDies) {
      const lostHpPenalty = attackerShieldAbsorbs ? 0 : targetAtk * 0.7;
      score += 9.5 + targetValue * 1.45 - lostHpPenalty + (isStolenTemp ? 2.0 : 0);
      if (attackerFx.gainsOnKill) {
        score += 4.2;
        reasons.push(`Élimine ${targetName} et déclenche +1/+2 sur votre carte !`);
      } else if (attackerShieldAbsorbs && targetAtk > 0) {
        score += 2.5;
        reasons.push(`Échange parfait : votre Bouclier divin absorbe la riposte et élimine ${targetName}.`);
      } else if (overkill >= 3 && cleanerKillerExists) {
        score -= overkill * 1.1;
        reasons.push("Élimine la cible gratuitement, mais un autre allié gaspillerait moins d'attaque.");
      } else if (reasons.length === 0) {
        reasons.push(`Élimine ${targetName} sans perdre votre carte (échange très rentable).`);
      }
    } else if (targetDies && attackerDies) {
      const diff = targetValue - effectiveAttackerCost;
      score += 4.2 + diff * 1.35;

      if (attackerFx.flags.hasDeathrattle && attackerFx.healsOpponentOnDeath === 0) {
        score += 2.4;
      }

      if (cleanerKillerExists) {
        score -= 4.5;
        reasons.push("Sacrifie votre carte alors qu'un autre allié peut faire un meilleur échange.");
      } else if (isStolenTemp) {
        reasons.push(`Échange 2-pour-1 : sacrifie la créature volée pour éliminer ${targetName} !`);
      } else if (diff >= 1.5 || targetFx.isRecurring || targetFx.startOfTurnBoardWipe || (sit.enemyThreatensLethal && targetAtk >= 3)) {
        if (reasons.length === 0) {
          reasons.push(`Échange favorable : retire une menace supérieure (${targetName}).`);
        }
      } else if (diff <= -2.2) {
        score -= 4.5;
        if (reasons.length === 0) {
          reasons.push(`Échange défavorable : vous perdez une carte plus forte que ${targetName}.`);
        }
      } else if (reasons.length === 0) {
        reasons.push(`Échange équilibré (1 pour 1) pour neutraliser ${targetName}.`);
      }
    } else if (!targetDies && !attackerDies) {
      if (canFollowUpKill && (targetFx.flags.hasTaunt || targetAtk >= 3 || sit.enemyThreatensLethal || targetFx.isRecurring || targetFx.startOfTurnBoardWipe)) {
        score += 5.5 + targetValue * 0.65 - (attackerShieldAbsorbs ? 0 : targetAtk * 0.7);
        if (reasons.length === 0) {
          reasons.push(`Prépare l'élimination combinée de ${targetName} avec un autre allié.`);
        }
      } else {
        score += atk * 0.55 - (attackerShieldAbsorbs ? 0.5 : targetAtk * 1.25) - 2.5 + (isStolenTemp ? 2.5 : 0);
        if (reasons.length === 0) {
          reasons.push(`N'élimine pas ${targetName} et expose votre carte à la riposte.`);
        }
      }
    } else {
      // !targetDies && attackerDies
      if (isStolenTemp) {
        score += 3.5 + atk * 0.8 + attackerValue * 0.45;
        reasons.push(`Élimine la créature volée avant qu'elle ne retourne chez l'adversaire tout en affaiblissant ${targetName}.`);
      } else if (canFollowUpKill && (targetFx.flags.hasTaunt || sit.enemyThreatensLethal || targetFx.startOfTurnBoardWipe || targetValue >= attackerValue * 1.5)) {
        score += 2.5 + targetValue * 0.6 - attackerValue * 0.9;
        if (reasons.length === 0) {
          reasons.push(`Sacrifice utile uniquement si un second allié achève ${targetName} dans la foulée.`);
        }
      } else {
        score -= 10 + attackerValue * 1.2;
        if (reasons.length === 0) {
          reasons.push(
            singleAllyAlreadyKills
              ? `Votre carte périt inutilement alors qu'un autre allié peut éliminer ${targetName}.`
              : `Votre carte périt sans éliminer ${targetName} (perte sèche).`
          );
        }
      }
    }
  }

  // Effets Deathrattle détaillés à la mort de l'attaquant (#63-#77, #94, #105)
  if (attackerDies && !isLethalTauntStep && !isLethalSacrifice) {
    if (attackerFx.healsOpponentOnDeath > 0) {
      if (sit.oppHealSynergyAllies.length > 0) {
        score += sit.oppHealSynergyAllies.length * 3.5;
        reasons.unshift("Active la synergie de soin adverse sur votre plateau !");
      } else if (sit.oppHp <= 12) {
        score -= 4.5;
        reasons.unshift(`Attention : sa mort soignera le héros adverse de +${attackerFx.healsOpponentOnDeath} PV.`);
      }
    }
    if (attackerFx.healsOwnOnDeath > 0) {
      const missingHp = Math.max(0, sit.playerMaxHp - sit.playerHp);
      const effHeal = Math.min(missingHp, attackerFx.healsOwnOnDeath);
      score += effHeal * 0.75 + sit.ownHealSynergyAllies.length * 3.5 + (sit.playerInDanger ? effHeal * 0.7 : 0);
    }
    if (attackerFx.deathrattleSpawnPower > 0) {
      score += attackerFx.deathrattleSpawnPower * 0.35;
    }
    if (attackerFx.deathrattleDestroyRandomEnemy && sit.oppBoard.length > (targetDies ? 1 : 0)) {
      score += 4.2;
    }
    if (attackerFx.deathrattleBuffAllies > 0 && sit.playerBoard.length > 1) {
      score += (sit.playerBoard.length - 1) * 1.8;
    }
    if (attackerFx.deathrattleOppHeroDmg > 0) {
      score += attackerFx.deathrattleOppHeroDmg * (sit.oppHp <= 10 ? 1.5 : 0.9);
    }
    if (attackerFx.deathrattleDraw > 0 && sit.hand.length >= MAX_HAND_SIZE) {
      score -= 2.5;
    }
  }

  // Effets Deathrattle détaillés à la mort de la cible adverse (#64, #65, #67, #68, #72, #94, #105)
  if (targetDies && !isLethalTauntStep && !isLethalSacrifice && !sit.enemyThreatensLethal) {
    if (targetFx.deathrattleSpawnPower > 0) {
      // Ne pas craquer inutilement un #64 (7/7 Taunt) ou #72 (2x 2/3) adverse !
      score -= targetFx.deathrattleSpawnPower * 0.55;
    }
    if (targetFx.deathrattleDestroyRandomEnemy && sit.playerBoard.length > (attackerDies ? 1 : 0)) {
      score -= 4.2;
    }
    if (targetFx.deathrattleBuffAllies > 0 && sit.oppBoard.length > 1) {
      score -= (sit.oppBoard.length - 1) * 1.8;
    }
    if (targetFx.deathrattleOppHeroDmg > 0) {
      // Chez l'adversaire, #71 inflige 2 dégâts à VOTRE héros !
      score -= sit.playerHp <= 6 ? 6.0 : 1.8;
    }
  }

  // Dégâts non fatals de #68 (Deal 2 damage to all characters)
  if (totalSelfDrDmg > 0) {
    if (sit.playerHp - totalSelfDrDmg <= 4) {
      score -= 8.0;
    }
    const ownCasualties = sit.playerBoard.filter((p) => {
      if (p.uid === attacker.uid && attackerDies) return false;
      const pfx = extractCardEffects(p);
      return !pfx.flags.hasDivineShield && (Number(p.hp) || 0) <= totalSelfDrDmg;
    }).length;
    const oppCasualties = sit.oppBoard.filter((e) => {
      if (e.uid === target.uid && targetDies) return false;
      const efx = extractCardEffects(e);
      return !efx.flags.hasDivineShield && (Number(e.hp) || 0) <= totalSelfDrDmg;
    }).length;
    score += oppCasualties * 3.2 - ownCasualties * 3.4;
  }

  // Recyclage de Bouclier divin avant #19 (§4 / §6.4)
  if (
    attackerShieldAbsorbs &&
    targetAtk > 0 &&
    sit.hand.some((c) => (Number(c.cost) || 0) <= sit.mp && sit.freeBoardSlots > 0 && extractCardEffects(c).giveDivineShieldFriendly)
  ) {
    score += 2.6;
  }

  // Urgence survie & menaces critiques (#50 Doomsayer)
  if (sit.enemyThreatensLethal && targetDies) {
    score += 14 + targetAtk * 2.1;
  } else if (sit.playerInDanger && targetDies && targetAtk >= 3) {
    score += 5 + targetAtk * 0.9;
  }

  if (targetFx.startOfTurnBoardWipe && targetDies && sit.playerBoard.length >= 2) {
    score += 12;
    reasons[0] = "Élimine la carte qui détruirait tout votre plateau au prochain tour !";
  } else if (targetFx.isRecurring && targetDies) {
    score += 4.5;
  }

  if (deckContext.archetypeKey === "control" && targetDies && !attackerDies) score += 1.6;
  if (deckContext.archetypeKey === "aggro" && attackerDies && !targetFx.flags.hasTaunt && !sit.playerInDanger && !isStolenTemp) {
    score -= 2.2;
  }

  if (hasBuffBeforeTrade && !isLethalTauntStep && !isLethalSacrifice) score -= 4.2;
  if (hasAoeBeforeTrade && !isLethalTauntStep && !isLethalSacrifice && (attackerDies || !targetDies || popsTargetShield)) {
    score -= 4.5;
    reasons[0] = "Utiliser votre effet de zone avant d'attaquer peut briser les boucliers ou sauver vos PV.";
  }

  if (attackerFx.flags.hasStealth && !targetDies && !popsTargetShield && !isLethalTauntStep) score -= 3.2;

  return {
    key: `ATTACK:${attacker.uid}:${target.uid}`,
    type: "ATTACK",
    attackerUid: attacker.uid,
    targetUid: target.uid,
    label: includeReasons ? `Attaquer ${targetName} avec ${attackerName}` : "",
    shortAction: includeReasons ? `attaquer ${targetName} avec ${attackerName}` : "",
    score,
    reason: includeReasons ? reasons[0] || `Cible ${targetName} avec ${attackerName}.` : "",
    isLethalMove: isLethalTauntStep || isLethalSacrifice,
    hasRandomness: false,
  };
}

/**
 * Évalue l'utilisation du Pouvoir du héros (2 MP) selon les 10 classes exactes Magix (§3),
 * le talent Restorer, et les synergies #60, #61, #62, #106.
 */
function scoreHeroPowerMove(sit, deckContext, includeReasons = false) {
  const hpSpec = sit.hpSpec;
  const remainingMp = sit.mp - HERO_POWER_COST;
  const slotsAfterHp = Math.max(0, sit.freeBoardSlots - (hpSpec.spawns ? 1 : 0));
  const followUp = computeBestFollowUpManaSpend(sit.hand, remainingMp, false, slotsAfterHp);
  const totalManaUsed = HERO_POWER_COST + followUp.spent;
  const reasons = includeReasons ? [] : NOOP_REASONS;

  let score = 4.0;

  // --- 1. Létal exact via Pouvoir du héros (Warlock, DemonHunter, Mage, Rogue, Shaman, #60-#62) ---
  const soloHpLethal = sit.heroPowerSoloFaceDmg + sit.boardEotFaceDmg >= sit.oppHp && sit.oppHp > 0;
  const isComboHpLethal = sit.handComboLethal && sit.heroPowerNeededForLethal;

  if (soloHpLethal) {
    score += 120;
    reasons.push("Coup fatal : votre Pouvoir du héros termine la partie !");
  } else if (isComboHpLethal) {
    if (sit.burstHasHpTriggerCard) {
      // Laisser #60/#61/#62 en main être posé AVANT le Pouvoir du héros !
      score += 78;
    } else if (sit.burstNeedsHpBeforeRefresh) {
      // Utiliser le Pouvoir du héros AVANT #106 !
      score += 102;
    } else {
      score += 90;
    }
    reasons.push("Fait partie du létal garanti ce tour-ci !");
  } else if (sit.boardOnlyLethal) {
    score -= 14;
    reasons.unshift("Vous avez déjà le létal sur le plateau sans utiliser votre pouvoir.");
  }

  // --- 2. Déclencheurs Hero Power déjà sur le plateau (#60, #61, #62) & ordre avec la main ---
  let totalLeechFromBoard = 0;
  if (sit.boardHeroPowerTriggers.length > 0) {
    const totalAoe = sit.boardHeroPowerTriggers.reduce((s, c) => s + extractCardEffects(c).heroPowerAoeDmg, 0);
    totalLeechFromBoard = sit.boardHeroPowerTriggers.reduce((s, c) => s + extractCardEffects(c).heroPowerLeech, 0);
    score +=
      totalAoe * (2.5 + sit.oppBoard.length * 1.8) +
      totalLeechFromBoard * (2.4 + sit.ownHealSynergyAllies.length * 1.8);
    reasons.push("Active vos effets déclenchés sur le plateau pour un fort impact immédiat !");
  }
  if (sit.affordableHeroPowerTriggers.length > 0 && !soloHpLethal) {
    // Même si un déclencheur est déjà sur le plateau, poser un second #60/#61/#62 AVANT est supérieur !
    score -= 4.8;
    reasons.push("Posez d'abord votre carte à synergie « Pouvoir du héros » avant de l'activer.");
  }

  // Synergie #106 (Refresh hero power) en main avec assez de mana : utiliser le pouvoir d'abord !
  const hasRefreshInHand = sit.hand.some(
    (c) => extractCardEffects(c).refreshesHeroPower && (Number(c.cost) || 0) + HERO_POWER_COST <= sit.mp && sit.freeBoardSlots > 0
  );
  if (hasRefreshInHand) {
    score += 4.2;
    if (reasons.length === 0) {
      reasons.push("Utilisez votre pouvoir avant de le réinitialiser avec votre carte en main.");
    }
  }

  // --- 3. Effet exact de chacun des 10 Pouvoirs Héroïques Magix (§3) ---
  const boardFullForSpawn = hpSpec.spawns > 0 && sit.freeBoardSlots === 0;
  if (boardFullForSpawn && sit.boardHeroPowerTriggers.length === 0 && hpSpec.healsOwnHero === 0) {
    score -= 8.5;
    reasons.unshift(`Plateau plein (${MAX_BOARD_SIZE}/${MAX_BOARD_SIZE}) : l'invocation du Pouvoir du héros serait perdue.`);
  } else {
    switch (hpSpec.key) {
      case "warrior": {
        // Spawn a 1/2 taunt minion
        if (sit.enemyThreatensLethal) score += 16;
        else if (sit.playerInDanger) score += 8.5;
        else score += 2.6;
        break;
      }
      case "priest": {
        // Give a random friendly minion +2/+1
        if (sit.playerBoard.length === 0) {
          score -= sit.boardHeroPowerTriggers.length > 0 ? 1.5 : 9.0;
          reasons.unshift("Aucune créature alliée sur le plateau : le buff +2/+1 serait gaspillé.");
        } else {
          score += 3.2 + (sit.readyAttackers.length > 0 ? 2.8 : 0.8);
          if (reasons.length === 0) reasons.push("Renforce un allié (+2/+1) pour améliorer vos échanges ou dégâts.");
        }
        break;
      }
      case "hunter": {
        // Draw 1 card
        if (sit.hand.length >= MAX_HAND_SIZE) {
          score -= 9.0;
          reasons.unshift(`Votre main est pleine (${MAX_HAND_SIZE}/${MAX_HAND_SIZE}) : la carte piochée serait perdue.`);
        } else if (sit.enemyThreatensLethal) {
          score -= 5.0;
        } else if (sit.hand.length <= 3) {
          score += 5.8;
          if (reasons.length === 0) reasons.push("Pioche une carte pour garder des options.");
        } else {
          score += 2.2;
        }
        break;
      }
      case "warlock": {
        // Leech 2 HP from the opponent's hero (2 dégâts face + 2 soin propre héros)
        const missingHp = Math.max(0, sit.playerMaxHp - sit.playerHp);
        const effHeal = Math.min(missingHp, 2);
        score += 2.6 + (sit.oppHp <= 10 ? 3.5 : 1.0) + effHeal * (sit.playerInDanger ? 1.8 : 0.8);
        if (reasons.length === 0) reasons.push("Draine 2 PV au héros adverse et stabilise votre vie.");
        break;
      }
      case "demonhunter": {
        // 1 HP left+right most minions, 2 HP if 1 minion, or 3 HP to hero if no minion
        if (sit.oppBoard.length === 0) {
          score += 3.8 + (sit.oppHp <= 12 ? 3.2 : 0);
          if (reasons.length === 0) reasons.push("Inflige 3 dégâts directs au héros adverse sur un terrain vide.");
        } else if (sit.oppBoard.length === 1) {
          const target = sit.oppBoard[0];
          const tfx = extractCardEffects(target);
          if (tfx.flags.hasDivineShield) score += 4.2;
          else if ((Number(target.hp) || 0) <= 2) score += 6.5 + getCachedThreat(target, "opponent", sit) * 0.5;
          else score += 2.5;
        } else {
          const left = sit.oppBoard[0];
          const right = sit.oppBoard[sit.oppBoard.length - 1];
          let edgeScore = 1.6;
          for (const edge of [left, right]) {
            const efx = extractCardEffects(edge);
            if (efx.flags.hasDivineShield) edgeScore += 3.2;
            else if ((Number(edge.hp) || 0) <= 1) edgeScore += 4.2 + getCachedThreat(edge, "opponent", sit) * 0.35;
            else edgeScore += 0.9;
          }
          score += edgeScore;
        }
        break;
      }
      case "rogue": {
        // Spawn a 2/1 minion with charge and stealth
        const canKillEnemy = sit.oppBoard.some((e) => {
          const efx = extractCardEffects(e);
          return !efx.flags.hasStealth && (efx.flags.hasDivineShield || (Number(e.hp) || 0) <= 2);
        });
        score += 3.2 + (canKillEnemy ? 2.6 : 0) + (sit.oppTaunts.length === 0 && sit.oppHp <= 10 ? 2.8 : 0);
        break;
      }
      case "paladin": {
        // Spawn a 1/1 minion with divine shield
        const has24InHand = sit.hand.some((c) => extractCardEffects(c).buffDivineShields);
        score += 3.4 + (has24InHand ? 2.0 : 0);
        break;
      }
      case "shaman": {
        // Spawn a 0/1 minion that deals 2 HP to opponent's hero at end of turn
        score += 3.2 + (sit.oppHp <= 12 ? 3.0 : 0) + (sit.playerTaunts.length > 0 ? 1.4 : 0);
        break;
      }
      case "druid": {
        // Spawn a 1/1 minion, restore 2 HP to your hero
        const missingHp = Math.max(0, sit.playerMaxHp - sit.playerHp);
        const effHeal = Math.min(missingHp, 2);
        score += (boardFullForSpawn ? 0 : 1.8) + effHeal * (sit.playerInDanger ? 2.0 : 0.9);
        break;
      }
      case "mage": {
        // Randomly deal 3 HP to enemies
        if (sit.oppBoard.length === 0) {
          score += 3.8 + (sit.oppHp <= 12 ? 3.2 : 0);
        } else {
          const lowHpCount = sit.oppBoard.filter((c) => (Number(c.hp) || 0) <= 2 || extractCardEffects(c).flags.hasDivineShield).length;
          score += 2.6 + Math.min(3, lowHpCount) * 1.6;
        }
        break;
      }
      default:
        break;
    }
  }

  // --- 4. Soin total (Warlock / Druid / #61 / Talent Restorer) & synergies #51/#107/#108 ---
  const totalHpOwnHeal = hpSpec.healsOwnHero + sit.talentSpec.healOnHeroPower + totalLeechFromBoard;
  if (totalHpOwnHeal > 0) {
    if (sit.talentSpec.healOnHeroPower > 0) {
      const missingHp = Math.max(0, sit.playerMaxHp - sit.playerHp);
      score += Math.min(missingHp, sit.talentSpec.healOnHeroPower) * (sit.playerInDanger ? 1.5 : 0.7);
    }
    if (sit.ownHealSynergyAllies.length > 0) {
      score += sit.ownHealSynergyAllies.length * 3.4;
    }
  }

  // --- 5. Courbe de mana ---
  const affordableCards = sit.hand.filter((c) => (Number(c.cost) || 0) <= sit.mp && sit.freeBoardSlots > 0);
  if (affordableCards.length === 0 && !boardFullForSpawn && !(hpSpec.key === "priest" && sit.playerBoard.length === 0) && !(hpSpec.key === "hunter" && sit.hand.length >= MAX_HAND_SIZE)) {
    score += 4.5;
    if (reasons.length === 0) {
      reasons.push("Rentabilise votre mana disponible puisqu'aucune carte n'est jouable.");
    }
  } else if (totalManaUsed === sit.mp && followUp.cardsPlayed > 0) {
    score += 2.2;
    if (reasons.length === 0) {
      reasons.push(`S'intègre proprement dans votre courbe (${totalManaUsed}/${sit.mp} MP).`);
    }
  } else if (sit.phase === "early" && affordableCards.some((c) => (Number(c.cost) || 0) === sit.mp) && sit.boardHeroPowerTriggers.length === 0) {
    score -= 3.2;
    if (reasons.length === 0) {
      reasons.push("En début de partie, poser une créature sur courbe apporte plus de tempo.");
    }
  }

  if (reasons.length === 0) {
    reasons.push("Option régulière qui préserve vos cartes en main.");
  }

  const hpHasRandomness =
    (hpSpec.key === "priest" && sit.playerBoard.length > 1) ||
    (hpSpec.key === "mage" && sit.oppBoard.length > 0);

  return {
    key: "HERO_POWER",
    type: "HERO_POWER",
    label: includeReasons ? "Utiliser le Pouvoir du héros (2 MP)" : "",
    shortAction: includeReasons ? "utiliser le Pouvoir du héros" : "",
    score,
    reason: includeReasons ? reasons[0] : "",
    isLethalMove: soloHpLethal || isComboHpLethal,
    hasRandomness: hpHasRandomness,
  };
}

/**
 * Évalue l'action END_TURN en comparant ce qui est abandonné.
 */
function scoreEndTurnMove(sit, bestActiveMove, includeReasons = false) {
  if (!bestActiveMove) {
    return {
      key: "END_TURN",
      type: "END_TURN",
      label: includeReasons ? "Terminer le tour" : "",
      shortAction: includeReasons ? "terminer le tour" : "",
      score: 10,
      reason: includeReasons ? "Plus aucune action disponible ce tour-ci : vous pouvez passer la main." : "",
      isLethalMove: false,
      hasRandomness: false,
    };
  }

  if (sit.hasLethal) {
    return {
      key: "END_TURN",
      type: "END_TURN",
      label: includeReasons ? "Terminer le tour" : "",
      shortAction: includeReasons ? "terminer le tour" : "",
      score: -60,
      reason: includeReasons ? "Attention : vous avez une victoire immédiate disponible ce tour-ci !" : "",
      isLethalMove: false,
      hasRandomness: false,
    };
  }

  if (bestActiveMove.score <= 0.5) {
    return {
      key: "END_TURN",
      type: "END_TURN",
      label: includeReasons ? "Terminer le tour" : "",
      shortAction: includeReasons ? "terminer le tour" : "",
      score: 3.5,
      reason: includeReasons ? "Les actions restantes sont peu rentables ou risquées : garder vos ressources est sage." : "",
      isLethalMove: false,
      hasRandomness: false,
    };
  }

  const penalty = sit.enemyThreatensLethal ? -24 : -2;
  let reason = "";
  if (includeReasons) {
    const leftoverNotes = [];
    if (sit.readyAttackers.length > 0) leftoverNotes.push(`${sit.readyAttackers.length} attaque(s) prête(s)`);
    if (sit.hand.some((c) => (Number(c.cost) || 0) <= sit.mp) && sit.freeBoardSlots > 0) {
      leftoverNotes.push(`${sit.mp} MP exploitable(s)`);
    } else if (sit.canUseHeroPower) {
      leftoverNotes.push("le Pouvoir du héros");
    }
    reason =
      leftoverNotes.length > 0
        ? `Vous laissez passer ${leftoverNotes.join(" et ")} encore disponibles.`
        : "Des actions avantageuses restent disponibles avant de passer le tour.";
  }

  return {
    key: "END_TURN",
    type: "END_TURN",
    label: includeReasons ? "Terminer le tour" : "",
    shortAction: includeReasons ? "terminer le tour" : "",
    score: penalty,
    reason,
    isLethalMove: false,
    hasRandomness: false,
  };
}

function evaluateAllLegalMoves(gameState, sit, deckContext, includeReasons = false) {
  const activeMoves = [];
  const legalPlays = new Set();

  if (sit.freeBoardSlots > 0) {
    for (const card of sit.hand) {
      if ((Number(card.cost) || 0) <= sit.mp) {
        legalPlays.add(card.uid);
        activeMoves.push(scorePlayMove(card, sit, deckContext, includeReasons));
      }
    }
  }

  const validTargets =
    sit.oppTaunts.length > 0
      ? sit.oppTaunts
      : sit.oppBoard.filter((c) => !extractCardEffects(c).flags.hasStealth);

  for (const attacker of sit.readyAttackers) {
    for (const oppCard of validTargets) {
      activeMoves.push(scoreAttackMove(attacker, oppCard, sit, deckContext, includeReasons));
    }
    if (sit.oppTaunts.length === 0) {
      activeMoves.push(scoreAttackMove(attacker, "HERO", sit, deckContext, includeReasons));
    }
  }

  if (sit.canUseHeroPower) {
    activeMoves.push(scoreHeroPowerMove(sit, deckContext, includeReasons));
  }

  activeMoves.sort((a, b) => b.score - a.score);
  const bestActive = activeMoves[0] ?? null;

  const endTurnMove = scoreEndTurnMove(sit, bestActive, includeReasons);
  const allMoves = [...activeMoves, endTurnMove].sort((a, b) => b.score - a.score);

  return { allMoves, bestMove: allMoves[0], legalPlays, validTargets };
}

function toMoveDescriptor(move) {
  if (!move) return null;
  return {
    type: move.type,
    cardUid: move.cardUid ?? null,
    attackerUid: move.attackerUid ?? null,
    targetUid: move.targetUid ?? null,
  };
}

/**
 * Smart Move Hints :
 * Recense toutes les actions légalement disponibles à l'instant T,
 * identifie le meilleur move global ainsi que la meilleure cible légale pour chaque attaquant.
 */
export function getSmartMoveHints(gameState, seenDeckCards = []) {
  const empty = {
    legalPlays: new Set(),
    legalAttackers: new Set(),
    legalTargets: new Set(),
    canUseHeroPower: false,
    canEndTurn: false,
    noActionsLeft: false,
    bestMove: null,
    bestTargetByAttacker: new Map(),
  };

  if (!gameState || !gameState.yourTurn) {
    return empty;
  }

  const deckContext = analyzeDeckContext(gameState, seenDeckCards);
  const sit = analyzeLethalAndDanger(gameState, deckContext);
  const { allMoves, bestMove, legalPlays, validTargets } = evaluateAllLegalMoves(
    gameState,
    sit,
    deckContext,
    false
  );

  const legalAttackers = new Set(sit.readyAttackers.map((c) => c.uid));

  const legalTargets = new Set();
  for (const c of validTargets) {
    legalTargets.add(c.uid);
  }
  if (sit.oppTaunts.length === 0) {
    legalTargets.add(0);
  }

  // allMoves est déjà trié par score décroissant : la première attaque trouvée pour un attaquant est sa meilleure cible
  const bestTargetByAttacker = new Map();
  for (const move of allMoves) {
    if (move.type === "ATTACK" && !bestTargetByAttacker.has(move.attackerUid)) {
      bestTargetByAttacker.set(move.attackerUid, move.targetUid);
    }
  }

  return {
    legalPlays,
    legalAttackers,
    legalTargets,
    canUseHeroPower: sit.canUseHeroPower,
    canEndTurn: true,
    noActionsLeft: legalPlays.size === 0 && legalAttackers.size === 0 && !sit.canUseHeroPower,
    bestMove: toMoveDescriptor(bestMove),
    bestTargetByAttacker,
  };
}
