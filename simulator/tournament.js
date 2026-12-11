import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARDS_BY_ID } from './catalog.js';
import { MagixGame } from './gameEngine.js';
import { buildDeckList, modifyDeckSpec, P19_PALADIN_SPEC, OPPONENT_DECKS } from './decks.js';
import { evaluateBestMove, DEFAULT_WEIGHTS } from '../Magix/frontend/src/engine/moveEvaluator.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SIM_EVAL_OPTIONS = {
  weights: {
    ...DEFAULT_WEIGHTS,
    beamWidth: 10,
    maxDepth: 9,
    maxBranchingPerState: 12,
    counterSimTopK: 8,
  },
};

function makeDeck(name, heroClass, talent, spec, style, summary) {
  return {
    name,
    heroClass,
    talent,
    spec,
    style,
    summary,
    cards: buildDeckList(spec), // strictly enforces 30 cards, max 3 copies, valid IDs
  };
}

// =============================================================================
// STAGE 1: 12 Legal Paladin Variants Optimizing P19 (including vs Mage Restorer!)
// =============================================================================
export const PALADIN_UPGRADES = [
  makeDeck(
    'P19: Ancienne Baseline',
    'Paladin',
    'ExtraCrystal',
    P19_PALADIN_SPEC,
    'Tempo Synergie',
    'Ancienne liste P19 (avant upgrade U06)'
  ),
  makeDeck(
    'U01: P19 Anti-Mage (-2 #24 -> +2 #89 Stealth 6/5)',
    'Paladin',
    'ExtraCrystal',
    modifyDeckSpec(P19_PALADIN_SPEC, { 24: -2, 89: 2 }),
    'Tempo Anti-AoE',
    'Remplace #24 (faible si boucliers cassés) par 2x #89 (6/5 Stealth anti-AoE)'
  ),
  makeDeck(
    'U02: P19 Anti-Heal (-2 #24, -1 #5 -> +3 #109)',
    'Paladin',
    'ExtraCrystal',
    modifyDeckSpec(P19_PALADIN_SPEC, { 24: -2, 5: -1, 109: 3 }),
    'Tempo Anti-Soin',
    'Ajoute 3x #109 (Stealth qui grossit +1/+1 à chaque soin adverse!)'
  ),
  makeDeck(
    'U03: P19 Sticky DR (-2 #24, -2 #5 -> +2 #72, +2 #63)',
    'Paladin',
    'ExtraCrystal',
    modifyDeckSpec(P19_PALADIN_SPEC, { 24: -2, 5: -2, 72: 2, 63: 2 }),
    'Tempo Collant',
    'Remplace #24/#5 par #72 (DR 2x 2/3 punit les AoE) et #63 (pioche)'
  ),
  makeDeck(
    'U04: P19 Stealth-Burst (-2 #24 -> +1 #89, +1 #57)',
    'Paladin',
    'ExtraCrystal',
    modifyDeckSpec(P19_PALADIN_SPEC, { 24: -2, 89: 1, 57: 1 }),
    'Tempo Burst',
    'Remplace #24 par #89 (6/5 Stealth) + 3e #57 (6 dégâts directs)'
  ),
  makeDeck(
    'U05: P19 Anti-Restorer Max (#109 + #89 + #57)',
    'Paladin',
    'ExtraCrystal',
    { 2: 3, 3: 3, 52: 3, 109: 2, 110: 3, 12: 3, 60: 2, 87: 3, 17: 2, 89: 2, 25: 2, 57: 2 },
    'Tempo Anti-Mage',
    'Coupe #5/#24 fragiles aux AoE -> +2 #109 (anti-soin Stealth) +2 #89 (6/5 Stealth)'
  ),
  makeDeck(
    'U06: P19 Big-Bodies (-2 #24, -2 #5 -> +2 #89, +2 #105)',
    'Paladin',
    'ExtraCrystal',
    { 2: 3, 3: 3, 52: 3, 110: 3, 12: 3, 60: 2, 105: 2, 87: 3, 17: 2, 89: 2, 25: 2, 57: 2 },
    'Tempo Stealth-Burn',
    'Ajoute #105 (2/2 Stealth DR 2x #71 = 4 face!) et #89 (6/5 Stealth)'
  ),
  makeDeck(
    'U07: P19 Double-HP Engine (+2 #106, +2 #89 / -2 #24, -2 #5)',
    'Paladin',
    'ExtraCrystal',
    { 2: 3, 3: 3, 52: 3, 110: 3, 12: 3, 60: 2, 106: 2, 87: 3, 17: 2, 89: 2, 25: 2, 57: 2 },
    'Tempo HP-Combo',
    '#106 Refresh Hero Power + #60 (double AoE + 2x 1/1 DS pour #52!) + #89'
  ),
  makeDeck(
    'U08: P19 Draw & Sticky (-2 #24, -1 #17 -> +2 #89, +1 #28)',
    'Paladin',
    'ExtraCrystal',
    { 2: 3, 3: 3, 5: 2, 52: 3, 110: 3, 12: 3, 60: 2, 87: 3, 17: 1, 89: 2, 25: 2, 28: 1, 57: 2 },
    'Midrange Pioche',
    'Ajoute #89 (6/5 Stealth) et #28 (5/5 Draw 2) pour ne jamais s\'essouffler'
  ),
  makeDeck(
    'U09: P19 Discard Disruption (-2 #24, -2 #5 -> +2 #95, +2 #89)',
    'Paladin',
    'ExtraCrystal',
    { 2: 3, 3: 3, 52: 3, 110: 3, 12: 3, 60: 2, 95: 2, 87: 3, 17: 2, 89: 2, 25: 2, 57: 2 },
    'Tempo Disruption',
    'Ajoute #95 (défausse la main du Mage) et #89 (6/5 Stealth)'
  ),
  makeDeck(
    'U10: P19 Ultra-Curve (#90 + #89 + #87, sans #24)',
    'Paladin',
    'ExtraCrystal',
    { 2: 3, 3: 3, 52: 3, 110: 3, 12: 3, 60: 2, 90: 2, 87: 3, 17: 2, 89: 2, 25: 2, 57: 2 },
    'Tempo Stealth-Charge',
    'Remplace #5/#24 par #90 (2/3 Stealth Charge) et #89 (6/5 Stealth)'
  ),
  makeDeck(
    'U11: P19 + #61 Leech + #89 (Sustain & Reach)',
    'Paladin',
    'ExtraCrystal',
    { 2: 3, 3: 3, 52: 3, 110: 3, 12: 3, 60: 2, 61: 2, 87: 3, 17: 2, 89: 2, 25: 2, 57: 2 },
    'Tempo Drain',
    '#60 + #61 sur Pouvoir Héroïque Paladin (AoE 1 + Leech 2) + #89 (6/5 Stealth)'
  ),
];

// =============================================================================
// STAGE 2: 10 Distinct Different-Style Decks (NOT Paladin Tempo!)
// =============================================================================
export const DIFFERENT_STYLE_DECKS = [
  makeDeck(
    'D01: Rogue « Assassin Camouflage & Anti-Soin »',
    'Rogue',
    'ExtraCrystal',
    { 71: 2, 82: 2, 88: 2, 109: 2, 110: 2, 83: 2, 84: 3, 90: 3, 105: 2, 87: 3, 89: 3, 100: 2, 86: 2 },
    'Stealth / Assassin',
    'Créatures Stealth intouchables buffées par #84 (+2/+2) + #109 anti-soin + #86 (7/7) + #100 Confuse'
  ),
  makeDeck(
    'D02: Hunter « Râle d\'Agonie & Pioche Infinie »',
    'Hunter',
    'ExtraCrystal',
    { 2: 2, 3: 2, 110: 3, 12: 3, 105: 2, 66: 2, 87: 3, 17: 2, 89: 2, 72: 2, 94: 2, 42: 2, 57: 3 },
    'Midrange Value / Deathrattle',
    'Pioche infinie via Pouvoir Héroïque + créatures collantes anti-AoE (#72, #94, #105, #66) + #42 géant'
  ),
  makeDeck(
    'D03: Warlock « Drain-Contrôle & Pouvoir Héroïque »',
    'Warlock',
    'Restorer',
    { 2: 2, 9: 2, 63: 2, 14: 2, 60: 3, 61: 3, 106: 2, 108: 2, 87: 2, 17: 3, 69: 2, 62: 2, 57: 3 },
    'Contrôle / Drain',
    'Out-sustain massif (Warlock Leech 2 + Restorer +1 + #61 + #14 + #69) + AoE (#60, #17, #62) + #57'
  ),
  makeDeck(
    'D04: DemonHunter « Briseur Anti-Contrôle »',
    'DemonHunter',
    'ExtraCrystal',
    { 3: 2, 4: 2, 5: 2, 110: 3, 12: 3, 60: 2, 90: 2, 87: 3, 17: 2, 89: 2, 25: 3, 70: 1, 57: 3 },
    'Tempo-Burn / Board Control',
    'Pouvoir DH snipe #60/#62 et brise les boucliers ; pression lourde #87/#89/#25/#57'
  ),
  makeDeck(
    'D05: Shaman « Foudre & Totem Burn »',
    'Shaman',
    'ExtraCrystal',
    { 2: 2, 3: 2, 110: 3, 12: 3, 15: 2, 37: 2, 60: 3, 61: 2, 106: 2, 87: 2, 17: 2, 93: 2, 57: 3 },
    'Burn / Combo Pouvoir Héroïque',
    'Dégâts inévitables par-dessus les AoE/Taunts : totems 2 dmg + #37 + #60/#61/#106 + #93 + #57'
  ),
  makeDeck(
    'D06: Priest « Colosse Buff & Stealth »',
    'Priest',
    'ExtraCrystal',
    { 2: 2, 3: 3, 5: 2, 88: 2, 110: 3, 12: 2, 90: 3, 87: 3, 17: 2, 89: 3, 72: 2, 112: 2, 57: 1 },
    'Midrange Buff / Gros PV',
    'Unités Stealth/DS/DR buffées hors de portée des AoE par le +2/+1 du Prêtre chaque tour'
  ),
  makeDeck(
    'D07: Mage « Restorer Suprême (Miroir Contrôle) »',
    'Mage',
    'Restorer',
    { 2: 2, 3: 2, 63: 2, 14: 2, 60: 3, 61: 3, 106: 2, 87: 3, 17: 3, 69: 2, 62: 2, 93: 2, 57: 2 },
    'Contrôle-Tempo Mage',
    'Version optimisée du Mage Restorer : 3 pings + AoE #60/#17/#62/#93 + soins + finisseurs #87/#57'
  ),
  makeDeck(
    'D08: Rogue « Tempo-Stealth & Vol (SpawnMinion) »',
    'Rogue',
    'SpawnMinion',
    { 82: 2, 88: 3, 110: 3, 12: 3, 84: 3, 90: 3, 105: 2, 87: 3, 17: 2, 89: 2, 100: 2, 57: 2 },
    'Midrange Stealth / Vol',
    'Départ SpawnMinion + Stealth snowballs (#82, #84, #87, #89) + #100 Confuse + #57 burst'
  ),
  makeDeck(
    'D09: Hunter « Big-Hand & Stealth Control »',
    'Hunter',
    'ExtraCrystal',
    { 2: 2, 3: 2, 110: 2, 12: 2, 60: 2, 90: 2, 87: 3, 17: 2, 89: 3, 42: 3, 86: 2, 112: 2, 57: 3 },
    'Midrange Géants / Stealth',
    'Pioche Hunter alimente 3x #42 (6 MP géant 6/6 à 8/8) + Stealth lourds #87/#89/#86 + #57'
  ),
  makeDeck(
    'D10: DemonHunter « Stealth-Charge Anti-Mage »',
    'DemonHunter',
    'ExtraCrystal',
    { 2: 2, 3: 2, 52: 2, 109: 2, 110: 3, 12: 3, 60: 2, 90: 2, 87: 3, 17: 2, 89: 2, 25: 2, 57: 3 },
    'Tempo-Assassin Anti-Mage',
    'Combine pouvoir DH + #109 anti-soin + Stealth lourd (#90/#87/#89) + AoE #60/#17 + #57'
  ),
];

function playGame(deck0, deck1, seed) {
  const game = new MagixGame(deck0, deck1, seed);
  let loops = 0;
  while (game.winner === null && loops < 200) {
    loops++;
    game.startTurn();
    if (game.winner !== null) break;
    let acts = 0;
    while (game.winner === null && acts < 25) {
      acts++;
      const rec = evaluateBestMove(game.toGameState(game.activePlayer), SIM_EVAL_OPTIONS);
      if (!rec || rec.type === 'END_TURN') break;
      const ok =
        rec.type === 'PLAY_CARD' ? game.playCard(rec.sourceId)
          : rec.type === 'ATTACK' ? game.attack(rec.sourceId, rec.targetId)
            : game.useHeroPower();
      if (!ok) break;
    }
    if (game.winner === null) game.endTurn();
  }
  return game;
}

function evaluateDeck(deck, opponents, gamesPerOpp, baseSeed) {
  let wins = 0, losses = 0, draws = 0;
  let mageWins = 0, mageGames = 0;
  let deadTurns = 0, totalTurns = 0;
  const perOpp = [];

  for (let o = 0; o < opponents.length; o++) {
    const opp = opponents[o];
    let ow = 0;
    for (let g = 0; g < gamesPerOpp; g++) {
      const first = g % 2 === 0;
      const seed = baseSeed + o * 10007 + g * 89 + (first ? 1 : 2);
      const game = first ? playGame(deck, opp, seed) : playGame(opp, deck, seed);
      const idx = first ? 0 : 1;
      if (game.winner === idx) { wins++; ow++; }
      else if (game.winner === 'DRAW') draws++;
      else losses++;

      const tel = game.players[idx].telemetry;
      deadTurns += tel.deadTurns;
      totalTurns += tel.turnsPlayed;
    }
    const wr = (ow / gamesPerOpp) * 100;
    perOpp.push({ name: opp.name, archetype: opp.archetype, wr });
    if (opp.heroClass === 'Mage') {
      mageWins += ow;
      mageGames += gamesPerOpp;
    }
  }
  const tot = wins + losses + draws;
  return {
    deck,
    wr: ((wins + 0.5 * draws) / tot) * 100,
    mageWr: mageGames ? (mageWins / mageGames) * 100 : 0,
    deadPct: totalTurns ? (deadTurns / totalTurns) * 100 : 0,
    perOpp,
    total: tot,
  };
}

function formatDeckSpec(spec) {
  return Object.entries(spec)
    .map(([id, qty]) => ({ id: Number(id), qty, cost: CARDS_BY_ID[id].cost }))
    .sort((a, b) => a.cost - b.cost || a.id - b.id)
    .map((x) => `${x.qty}x #${x.id}(${x.cost}MP)`)
    .join(', ');
}

function main() {
  const args = process.argv.slice(2);
  let gamesPerOpp = 40; // 40 x 9 opponents = 360 games per deck (22 decks = 7,920 games!)
  let verifyGames = 100; // 100 x 9 = 900 games each for top 4 finalists (3,600 games!)
  for (const a of args) {
    if (a.startsWith('--g=')) gamesPerOpp = Math.max(10, Number(a.split('=')[1]) || 40);
    if (a.startsWith('--v=')) verifyGames = Math.max(20, Number(a.split('=')[1]) || 100);
  }

  const t0 = Date.now();
  const lines = [];
  const hr = '='.repeat(98);
  const sub = '-'.repeat(98);

  const s1Count = PALADIN_UPGRADES.length * OPPONENT_DECKS.length * gamesPerOpp;
  console.log(`[Stage 1] 12 variantes Paladin (dont P19) sur 9 archétypes incluant 3 Mages Restorer (${s1Count} parties)...`);
  const s1Res = PALADIN_UPGRADES.map((d, i) => evaluateDeck(d, OPPONENT_DECKS, gamesPerOpp, 100000 + i * 2713));
  const basePal = s1Res[0];
  const s1Sorted = [...s1Res].sort((a, b) => b.wr - a.wr);

  const s2Count = DIFFERENT_STYLE_DECKS.length * OPPONENT_DECKS.length * gamesPerOpp;
  console.log(`[Stage 2] 10 decks de styles différents sur les mêmes 9 archétypes (${s2Count} parties)...`);
  const s2Res = DIFFERENT_STYLE_DECKS.map((d, i) => evaluateDeck(d, OPPONENT_DECKS, gamesPerOpp, 500000 + i * 2713));
  const s2Sorted = [...s2Res].sort((a, b) => b.wr - a.wr);

  lines.push(hr);
  lines.push('  MAGIX TOURNOI v3 — AMÉLIORATION P19 & NOUVEAUX STYLES DE DECKS (ANTI-MAGE RESTORER)');
  lines.push(hr);
  lines.push('');
  lines.push(`1. STAGE 1 — VARIANTES PALADIN P19 (${s1Count} parties, ${gamesPerOpp * OPPONENT_DECKS.length} parties/deck)`);
  lines.push(sub);
  lines.push(`  ${'Variante Paladin'.padEnd(55)} ${'Global'.padStart(8)} ${'Delta'.padStart(8)} ${'vs Mages'.padStart(10)} ${'Morts'.padStart(7)}`);
  lines.push('  ' + '-'.repeat(92));
  for (const r of s1Sorted) {
    const delta = r.wr - basePal.wr;
    const dStr = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
    lines.push(
      `  ${r.deck.name.slice(0, 54).padEnd(55)} ${(r.wr.toFixed(1) + '%').padStart(8)} ${dStr.padStart(8)} ${(r.mageWr.toFixed(1) + '%').padStart(10)} ${(r.deadPct.toFixed(1) + '%').padStart(7)}`
    );
  }
  lines.push('');

  lines.push(`2. STAGE 2 — DECKS DE STYLES DIFFÉRENTS (${s2Count} parties, ${gamesPerOpp * OPPONENT_DECKS.length} parties/deck)`);
  lines.push(sub);
  lines.push(`  ${'Deck / Style'.padEnd(50)} ${'Classe/Talent'.padEnd(20)} ${'Global'.padStart(8)} ${'vs Mages'.padStart(10)} ${'Morts'.padStart(7)}`);
  lines.push('  ' + '-'.repeat(96));
  for (const r of s2Sorted) {
    const ct = `${r.deck.heroClass}/${r.deck.talent}`;
    lines.push(
      `  ${r.deck.name.slice(0, 49).padEnd(50)} ${ct.slice(0, 19).padEnd(20)} ${(r.wr.toFixed(1) + '%').padStart(8)} ${(r.mageWr.toFixed(1) + '%').padStart(10)} ${(r.deadPct.toFixed(1) + '%').padStart(7)}`
    );
  }
  lines.push('');

  // Stage 3: High-sample verification (900 games each) on P19 Baseline + Top Paladin Upgrade + Top 2 Different Styles
  const bestPalUpgrade = s1Sorted.find((r) => r.deck.name !== basePal.deck.name);
  const topDiff1 = s2Sorted[0];
  const topDiff2 = s2Sorted.find((r) => r.deck.heroClass !== topDiff1.deck.heroClass) ?? s2Sorted[1];
  const finalists = [basePal.deck, bestPalUpgrade.deck, topDiff1.deck, topDiff2.deck];

  const s3Count = finalists.length * OPPONENT_DECKS.length * verifyGames;
  console.log(`[Stage 3] Vérification haute précision (${s3Count} parties : ${verifyGames * OPPONENT_DECKS.length} parties/finaliste)...`);
  const s3Res = finalists.map((d, i) => evaluateDeck(d, OPPONENT_DECKS, verifyGames, 900000 + i * 31337));

  lines.push(`3. STAGE 3 — VÉRIFICATION HAUTE PRÉCISION (${verifyGames * OPPONENT_DECKS.length} parties/deck = ${s3Count} parties)`);
  lines.push(sub);
  for (const v of s3Res) {
    const delta = v.wr - s3Res[0].wr;
    const dStr = v === s3Res[0] ? 'baseline' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
    lines.push(`  >> ${v.deck.name} (${v.deck.heroClass} / ${v.deck.talent} — ${v.deck.style})`);
    lines.push(`     Global: ${v.wr.toFixed(1)}% (${dStr}) | vs 4 Mages/Restorer: ${v.mageWr.toFixed(1)}% | Tours morts: ${v.deadPct.toFixed(1)}%`);
    lines.push(`     Détail: ` + v.perOpp.map((o) => `${o.archetype}:${o.wr.toFixed(0)}%`).join(' | '));
    lines.push(`     Liste : ${formatDeckSpec(v.deck.spec)}`);
    lines.push('');
  }

  const totalGames = s1Count + s2Count + s3Count;
  const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
  lines.push(hr);
  lines.push(`Total parties simulées : ${totalGames} parties en ${elapsed}s (moveEvaluator v3 adaptatif + 2-ply)`);
  lines.push(hr);

  const report = lines.join('\n');
  console.log('\n' + report);
  const outPath = path.join(__dirname, 'tournament_report.txt');
  fs.writeFileSync(outPath, report + '\n', 'utf-8');
  console.log(`\nRapport sauvegardé : ${outPath}`);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();
