import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARDS_BY_ID } from './catalog.js';
import { MagixGame } from './gameEngine.js';
import { PLAYER_DECK, OPPONENT_DECKS, AB_VARIANTS } from './decks.js';
import { evaluateBestMove, DEFAULT_WEIGHTS } from '../Magix/frontend/src/engine/moveEvaluator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Slightly tightened beam widths for rapid 1000+ game batch runs while keeping exact same heuristic weights
const SIM_EVAL_OPTIONS = {
  weights: {
    ...DEFAULT_WEIGHTS,
    beamWidth: 10,
    maxDepth: 7,
    maxBranchingPerState: 12,
  },
};

function parseCliArgs() {
  const args = process.argv.slice(2);
  let gamesPerMatchup = 200; // 200 x 6 matchups = 1,200 games by default
  let abGamesPerMatchup = 50; // 50 x 6 = 300 games per A/B variant
  let seed = 202604;
  let runAb = true;

  for (const arg of args) {
    if (arg.startsWith('--games=')) {
      gamesPerMatchup = Math.max(10, Number(arg.split('=')[1]) || 200);
    } else if (arg.startsWith('--ab-games=')) {
      abGamesPerMatchup = Math.max(10, Number(arg.split('=')[1]) || 60);
    } else if (arg.startsWith('--seed=')) {
      seed = Number(arg.split('=')[1]) || seed;
    } else if (arg === '--no-ab') {
      runAb = false;
    } else if (arg === '--ab') {
      runAb = true;
    }
  }
  return { gamesPerMatchup, abGamesPerMatchup, seed, runAb };
}

/**
 * Play a single headless game between deck0 and deck1 using moveEvaluator for both sides.
 */
function playGame(deck0, deck1, seed, evalOptions = SIM_EVAL_OPTIONS) {
  const game = new MagixGame(deck0, deck1, seed);
  let safetyLoops = 0;

  while (game.winner === null && safetyLoops < 200) {
    safetyLoops += 1;
    game.startTurn();
    if (game.winner !== null) break;

    let actionsThisTurn = 0;
    while (game.winner === null && actionsThisTurn < 25) {
      actionsThisTurn += 1;
      const state = game.toGameState(game.activePlayer);
      const rec = evaluateBestMove(state, evalOptions);
      if (!rec || rec.type === 'END_TURN') break;

      let ok = false;
      if (rec.type === 'PLAY_CARD') {
        ok = game.playCard(rec.sourceId);
      } else if (rec.type === 'ATTACK') {
        ok = game.attack(rec.sourceId, rec.targetId);
      } else if (rec.type === 'HERO_POWER') {
        ok = game.useHeroPower();
      }
      if (!ok) break;
    }

    if (game.winner === null) {
      game.endTurn();
    }
  }

  return game;
}

/**
 * Run a full benchmark of a hero deck against all opponent archetypes.
 */
function runDeckEvaluation(heroDeck, opponents, gamesPerMatchup, baseSeed) {
  const summary = {
    deckName: heroDeck.name,
    heroClass: heroDeck.heroClass,
    talent: heroDeck.talent,
    totalGames: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    firstGames: 0,
    firstWins: 0,
    secondGames: 0,
    secondWins: 0,
    totalTurns: 0,
    totalWinTurns: 0,
    totalLossTurns: 0,
    totalDeadTurns: 0,
    totalHighWasteTurns: 0,
    totalFullHandTurns: 0,
    totalEmptyHandTurns: 0,
    totalCardsBurned: 0,
    totalFatigueGames: 0,
    totalHeroPowerUses: 0,
    totalManaAvailable: 0,
    totalManaSpent: 0,
    byTurn: {}, // { turn: { count, available, spent, unused, cardsPlayed, heroPower, handStart, handEnd } }
    cardStats: {}, // { cardId: { gamesDrawn, winsWhenDrawn, gamesPlayed, winsWhenPlayed, totalDraws, totalPlays, playTurnSum, stuckTurnsSum } }
    matchups: [],
  };

  for (let mIdx = 0; mIdx < opponents.length; mIdx++) {
    const oppDeck = opponents[mIdx];
    const mStat = {
      name: oppDeck.name,
      archetype: oppDeck.archetype,
      heroClass: oppDeck.heroClass,
      talent: oppDeck.talent,
      games: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      turnsSum: 0,
    };

    for (let g = 0; g < gamesPerMatchup; g++) {
      const heroGoesFirst = g % 2 === 0;
      const gameSeed = baseSeed + mIdx * 100003 + g * 97 + (heroGoesFirst ? 1 : 2);
      const game = heroGoesFirst
        ? playGame(heroDeck, oppDeck, gameSeed)
        : playGame(oppDeck, heroDeck, gameSeed);

      const heroIdx = heroGoesFirst ? 0 : 1;
      const heroWon = game.winner === heroIdx;
      const isDraw = game.winner === 'DRAW';
      const tel = game.players[heroIdx].telemetry;

      summary.totalGames += 1;
      mStat.games += 1;
      if (heroWon) {
        summary.wins += 1;
        mStat.wins += 1;
        summary.totalWinTurns += tel.turnsPlayed;
      } else if (isDraw) {
        summary.draws += 1;
        mStat.draws += 1;
      } else {
        summary.losses += 1;
        mStat.losses += 1;
        summary.totalLossTurns += tel.turnsPlayed;
      }

      if (heroGoesFirst) {
        summary.firstGames += 1;
        if (heroWon) summary.firstWins += 1;
      } else {
        summary.secondGames += 1;
        if (heroWon) summary.secondWins += 1;
      }

      summary.totalTurns += tel.turnsPlayed;
      mStat.turnsSum += tel.turnsPlayed;
      summary.totalDeadTurns += tel.deadTurns;
      summary.totalHighWasteTurns += tel.highWasteTurns;
      summary.totalFullHandTurns += tel.fullHandTurns;
      summary.totalEmptyHandTurns += tel.emptyHandTurns;
      summary.totalCardsBurned += tel.cardsBurned;
      if (tel.fatigueDamageTaken > 0) summary.totalFatigueGames += 1;
      summary.totalHeroPowerUses += tel.heroPowerUses;

      // Aggregate per-turn mana curve
      for (const [tStr, rec] of Object.entries(tel.manaByTurn)) {
        const t = Math.min(10, Number(tStr));
        if (!summary.byTurn[t]) {
          summary.byTurn[t] = {
            count: 0,
            available: 0,
            spent: 0,
            unused: 0,
            cardsPlayed: 0,
            heroPower: 0,
            handStart: 0,
            handEnd: 0,
          };
        }
        const bucket = summary.byTurn[t];
        bucket.count += 1;
        bucket.available += rec.available;
        bucket.spent += rec.spent;
        bucket.unused += rec.unused;
        bucket.cardsPlayed += rec.cardsPlayed;
        bucket.heroPower += rec.usedHeroPower ? 1 : 0;
        bucket.handStart += rec.handSizeStart;
        bucket.handEnd += rec.handSizeEnd;

        summary.totalManaAvailable += rec.available;
        summary.totalManaSpent += rec.spent;
      }

      // Aggregate per-card stats
      const drawnIds = new Set(Object.keys(tel.cardDraws).map(Number));
      const playedIds = new Set(Object.keys(tel.cardPlays).map(Number));

      for (const cid of drawnIds) {
        if (!summary.cardStats[cid]) {
          summary.cardStats[cid] = {
            gamesDrawn: 0,
            winsWhenDrawn: 0,
            gamesPlayed: 0,
            winsWhenPlayed: 0,
            totalDraws: 0,
            totalPlays: 0,
            playTurnSum: 0,
            stuckTurnsSum: 0,
          };
        }
        const cs = summary.cardStats[cid];
        cs.gamesDrawn += 1;
        if (heroWon) cs.winsWhenDrawn += 1;
        cs.totalDraws += tel.cardDraws[cid] ?? 0;
        cs.stuckTurnsSum += tel.cardTurnsInHand[cid] ?? 0;
        if (playedIds.has(cid)) {
          cs.gamesPlayed += 1;
          if (heroWon) cs.winsWhenPlayed += 1;
          cs.totalPlays += tel.cardPlays[cid] ?? 0;
          cs.playTurnSum += tel.cardTurnSum[cid] ?? 0;
        }
      }
    }

    summary.matchups.push(mStat);
  }

  return summary;
}

function pct(num, den) {
  if (!den) return '0.0%';
  return `${((num / den) * 100).toFixed(1)}%`;
}

function padR(str, len) {
  return String(str).padEnd(len, ' ');
}

function padL(str, len) {
  return String(str).padStart(len, ' ');
}

function formatReport(base, abResults, elapsedMs) {
  const lines = [];
  const hr = '='.repeat(86);
  const sub = '-'.repeat(86);
  const baseWR = (base.wins / base.totalGames) * 100;

  lines.push(hr);
  lines.push(`  MAGIX HEADLESS SIMULATOR — RAPPORT D'ÉVALUATION DU DECK`);
  lines.push(hr);
  lines.push(`Deck analysé : ${base.deckName}`);
  lines.push(`Classe/Talent: ${base.heroClass} / ${base.talent}`);
  lines.push(`Volume       : ${base.totalGames} parties simulées (${base.matchups.length} match-ups) en ${(elapsedMs / 1000).toFixed(2)}s`);
  lines.push('');

  // 1. Global & Matchup Winrates
  lines.push('1. TAUX DE VICTOIRE GLOBAL & PAR MATCH-UP');
  lines.push(sub);
  lines.push(
    `  Winrate Global : ${baseWR.toFixed(1)}% (${base.wins}V - ${base.losses}D - ${base.draws}N)` +
      ` | En 1er : ${pct(base.firstWins, base.firstGames)}` +
      ` | En 2e : ${pct(base.secondWins, base.secondGames)}`
  );
  lines.push(
    `  Durée moyenne  : ${(base.totalTurns / base.totalGames).toFixed(1)} tours` +
      ` (Victoires : ${base.wins ? (base.totalWinTurns / base.wins).toFixed(1) : '-'}t` +
      ` | Défaites : ${base.losses ? (base.totalLossTurns / base.losses).toFixed(1) : '-'}t)`
  );
  lines.push('');
  lines.push(
    `  ${padR('Adversaire / Archétype', 38)} ${padL('Parties', 7)} ${padL('V - D', 10)} ${padL('Winrate', 9)} ${padL('Tours moy.', 11)}`
  );
  lines.push('  ' + '-'.repeat(79));
  for (const m of base.matchups) {
    const wr = ((m.wins / m.games) * 100).toFixed(1) + '%';
    const avgT = (m.turnsSum / m.games).toFixed(1);
    lines.push(
      `  ${padR(`${m.name}`, 38)} ${padL(m.games, 7)} ${padL(`${m.wins}-${m.losses}`, 10)} ${padL(wr, 9)} ${padL(avgT, 11)}`
    );
  }
  lines.push('');

  // 2. Mana Curve & Draw/Hand Health
  const manaUtil = (base.totalManaSpent / base.totalManaAvailable) * 100;
  lines.push('2. COURBE DE MANA RÉELLE, TOURS MORTS & GESTION DE MAIN');
  lines.push(sub);
  lines.push(
    `  Efficacité mana globale : ${manaUtil.toFixed(1)}%` +
      ` | Tours morts (0 carte & 0 HP) : ${pct(base.totalDeadTurns, base.totalTurns)}` +
      ` | Gaspillage >=2 MP : ${pct(base.totalHighWasteTurns, base.totalTurns)}`
  );
  lines.push(
    `  Main pleine (8 cartes)  : ${pct(base.totalFullHandTurns, base.totalTurns)} des tours` +
      ` | Cartes brûlées/partie : ${(base.totalCardsBurned / base.totalGames).toFixed(2)}` +
      ` | Topdeck (<=1 carte) : ${pct(base.totalEmptyHandTurns, base.totalTurns)} des tours`
  );
  lines.push(
    `  Pouvoir Héroïque/partie : ${(base.totalHeroPowerUses / base.totalGames).toFixed(2)} fois` +
      ` | Parties atteignant la fatigue : ${pct(base.totalFatigueGames, base.totalGames)}`
  );
  lines.push('');
  lines.push(
    `  ${padR('Tour', 7)} ${padL('MP disp.', 9)} ${padL('MP dép.', 9)} ${padL('Inutil.', 9)} ${padL('Util.%', 8)} ${padL('Cartes', 8)} ${padL('HP%', 7)} ${padL('Main fin', 9)}`
  );
  lines.push('  ' + '-'.repeat(71));
  for (let t = 1; t <= 10; t++) {
    const b = base.byTurn[t];
    if (!b || b.count === 0) continue;
    const label = t === 10 ? 'T10+' : `T${t}`;
    const av = (b.available / b.count).toFixed(1);
    const sp = (b.spent / b.count).toFixed(1);
    const un = (b.unused / b.count).toFixed(1);
    const ut = `${((b.spent / b.available) * 100).toFixed(0)}%`;
    const cp = (b.cardsPlayed / b.count).toFixed(2);
    const hp = `${((b.heroPower / b.count) * 100).toFixed(0)}%`;
    const he = (b.handEnd / b.count).toFixed(1);
    lines.push(
      `  ${padR(label, 7)} ${padL(av, 9)} ${padL(sp, 9)} ${padL(un, 9)} ${padL(ut, 8)} ${padL(cp, 8)} ${padL(hp, 7)} ${padL(he, 9)}`
    );
  }
  lines.push('');

  // 3. Per-card performance
  lines.push('3. PERFORMANCE PAR CARTE DU DECK (TRIÉE PAR IMPACT SUR LE WINRATE)');
  lines.push(sub);
  lines.push(
    `  ${padR('Carte', 15)} ${padL('Qté', 4)} ${padL('Coût', 5)} ${padL('Jouée%', 8)} ${padL('Tour moy', 9)} ${padL('Blq.Main', 9)} ${padL('WR Pioc.', 9)} ${padL('WR Jouée', 9)} ${padL('Delta WR', 9)}`
  );
  lines.push('  ' + '-'.repeat(82));

  const cardRows = Object.entries(PLAYER_DECK.spec).map(([idStr, qty]) => {
    const cid = Number(idStr);
    const tpl = CARDS_BY_ID[cid];
    const cs = base.cardStats[cid] ?? {
      gamesDrawn: 0,
      winsWhenDrawn: 0,
      gamesPlayed: 0,
      winsWhenPlayed: 0,
      totalDraws: 0,
      totalPlays: 0,
      playTurnSum: 0,
      stuckTurnsSum: 0,
    };
    const playRate = cs.totalDraws ? (cs.totalPlays / cs.totalDraws) * 100 : 0;
    const avgTurn = cs.totalPlays ? cs.playTurnSum / cs.totalPlays : 0;
    const avgStuck = cs.totalDraws ? cs.stuckTurnsSum / cs.totalDraws : 0;
    const drawnWR = cs.gamesDrawn ? (cs.winsWhenDrawn / cs.gamesDrawn) * 100 : 0;
    const playedWR = cs.gamesPlayed ? (cs.winsWhenPlayed / cs.gamesPlayed) * 100 : 0;
    const delta = drawnWR - baseWR;
    return { cid, qty, tpl, playRate, avgTurn, avgStuck, drawnWR, playedWR, delta };
  });

  cardRows.sort((a, b) => b.delta - a.delta);

  for (const r of cardRows) {
    const name = `#${r.cid} (${r.tpl.atk}/${r.tpl.hp})`;
    const deltaStr = `${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}%`;
    lines.push(
      `  ${padR(name, 15)} ${padL(`x${r.qty}`, 4)} ${padL(r.tpl.cost, 5)} ${padL(`${r.playRate.toFixed(0)}%`, 8)} ${padL(r.avgTurn.toFixed(1), 9)} ${padL(`${r.avgStuck.toFixed(1)}t`, 9)} ${padL(`${r.drawnWR.toFixed(1)}%`, 9)} ${padL(`${r.playedWR.toFixed(1)}%`, 9)} ${padL(deltaStr, 9)}`
    );
  }
  lines.push('');

  const topCards = cardRows.slice(0, 3).map((r) => `#${r.cid} (${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}% WR)`).join(', ');
  const weakCards = [...cardRows]
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 3)
    .map((r) => `#${r.cid} (${r.delta >= 0 ? '+' : ''}${r.delta.toFixed(1)}% WR, jouée ${r.playRate.toFixed(0)}%, bloquée ${r.avgStuck.toFixed(1)}t)`)
    .join(' | ');

  lines.push(`  >> Cartes moteurs (Top 3)     : ${topCards}`);
  lines.push(`  >> Cartes sous-optimales/mortes: ${weakCards}`);
  lines.push('');

  // 4. A/B Variant Testing Results
  if (abResults.length > 0) {
    lines.push('4. TESTS A/B DE VARIANTES & RECOMMANDATIONS CHIFFRÉES');
    lines.push(sub);
    lines.push(`  ${padR('Variante testée', 55)} ${padL('Winrate', 9)} ${padL('Delta', 9)} ${padL('Tours', 7)}`);
    lines.push('  ' + '-'.repeat(82));
    lines.push(`  ${padR('Baseline : Deck Actuel (Paladin + ExtraCrystal)', 55)} ${padL(`${baseWR.toFixed(1)}%`, 9)} ${padL(' 0.0%', 9)} ${padL((base.totalTurns / base.totalGames).toFixed(1), 7)}`);

    const sortedAb = [...abResults].sort((a, b) => b.wr - a.wr);
    for (const v of sortedAb) {
      const delta = v.wr - baseWR;
      const dStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
      lines.push(
        `  ${padR(v.name.slice(0, 54), 55)} ${padL(`${v.wr.toFixed(1)}%`, 9)} ${padL(dStr, 9)} ${padL(v.avgTurns.toFixed(1), 7)}`
      );
    }
    lines.push('');

    const bestVariants = sortedAb.filter((v) => v.wr > baseWR + 0.5).slice(0, 3);
    lines.push('5. RECOMMANDATIONS CONCRÈTES POUR LE DECK');
    lines.push(sub);
    if (bestVariants.length > 0) {
      bestVariants.forEach((v, idx) => {
        const delta = v.wr - baseWR;
        lines.push(`  ${idx + 1}. ${v.name} (+${delta.toFixed(1)}% WR -> ${v.wr.toFixed(1)}%)`);
        lines.push(`     -> ${v.description}`);
      });
    } else {
      lines.push('  Le deck actuel surperforme déjà toutes les variantes testées.');
    }
    lines.push('');
  }

  lines.push(hr);
  return lines.join('\n');
}

function main() {
  const { gamesPerMatchup, abGamesPerMatchup, seed, runAb } = parseCliArgs();
  const t0 = Date.now();

  console.log(
    `Lancement de la simulation Magix : ${gamesPerMatchup * OPPONENT_DECKS.length} parties baseline` +
      (runAb ? ` + ${AB_VARIANTS.length} variantes A/B (${abGamesPerMatchup * OPPONENT_DECKS.length} parties/variante)...` : '...')
  );

  const baseline = runDeckEvaluation(PLAYER_DECK, OPPONENT_DECKS, gamesPerMatchup, seed);

  const abResults = [];
  if (runAb) {
    for (let i = 0; i < AB_VARIANTS.length; i++) {
      const variant = AB_VARIANTS[i];
      const res = runDeckEvaluation(variant, OPPONENT_DECKS, abGamesPerMatchup, seed + 500000 + i * 7919);
      abResults.push({
        name: variant.name,
        description: variant.description,
        wr: (res.wins / res.totalGames) * 100,
        avgTurns: res.totalTurns / res.totalGames,
        matchups: res.matchups,
      });
    }
  }

  const elapsedMs = Date.now() - t0;
  const report = formatReport(baseline, abResults, elapsedMs);
  console.log('\n' + report);

  const logPath = path.join(__dirname, 'simulation_report.txt');
  fs.writeFileSync(logPath, report + '\n', 'utf-8');
  console.log(`\nRapport enregistré dans : ${logPath}`);
}

main();
