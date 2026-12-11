import { CARDS, CARDS_BY_ID } from './catalog.js';

const MAX_BOARD = 7;
const MAX_HAND = 8;
const STARTING_HAND_SIZE = 5; // 5 starting + 1 draw on turn 1 = 6 cards (matches Magix_API.md & stratégies.md)
const MAX_TURNS = 60;

/**
 * Deterministic fast PRNG (Mulberry32) for 100% reproducible simulations.
 */
export function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function pickRandom(arr, rng) {
  if (!arr.length) return null;
  return arr[Math.floor(rng() * arr.length)];
}

function hasExactKeyword(card, kw) {
  const low = kw.toLowerCase();
  return card.mechanics.some((m) => m.trim().toLowerCase() === low);
}

function hasMech(card, kw) {
  const low = kw.toLowerCase();
  return card.mechanics.some((m) => m.toLowerCase().includes(low));
}

function addMech(card, mech) {
  if (!hasExactKeyword(card, mech)) card.mechanics.push(mech);
}

function removeMech(card, kw) {
  const low = kw.toLowerCase();
  card.mechanics = card.mechanics.filter((m) => !m.toLowerCase().includes(low));
}

function isTauntActive(card) {
  return hasExactKeyword(card, 'taunt') && !hasExactKeyword(card, 'stealth');
}

export class MagixGame {
  constructor(deck0, deck1, seed = 42) {
    this.rng = createRng(seed);
    this.nextUid = 1;
    this.turnNumber = 0; // Increments every time player 0 starts (or total half-turns tracked separately)
    this.halfTurns = 0;
    this.activePlayer = 0;
    this.winner = null; // 0, 1, or 'DRAW'
    this.players = [this._initPlayer(deck0, 0), this._initPlayer(deck1, 1)];
    this._setupStartingHands();
  }

  _initPlayer(deckConfig, index) {
    const startHp = deckConfig.talent === 'LifeBoost' ? 35 : 30;
    const shuffledIds = shuffle(deckConfig.cards, this.rng);
    const deck = shuffledIds.map((id) => this._createCardFromId(id));
    return {
      index,
      name: deckConfig.name,
      heroClass: deckConfig.heroClass,
      talent: deckConfig.talent ?? null,
      hp: startHp,
      maxHp: startHp,
      mp: 0,
      maxMp: 0,
      heroPowerAlreadyUsed: false,
      fatigueCounter: 0,
      deck,
      hand: [],
      board: [],
      // Telemetry for analysis
      telemetry: {
        turnsPlayed: 0,
        manaByTurn: {}, // { turn: { available, spent, unused, cardsPlayed, usedHeroPower, handSizeStart, handSizeEnd } }
        deadTurns: 0,
        highWasteTurns: 0, // >= 2 unused mana while hand non-empty
        fullHandTurns: 0,
        emptyHandTurns: 0,
        cardsBurned: 0,
        fatigueDamageTaken: 0,
        heroPowerUses: 0,
        cardDraws: {},       // { cardId: count }
        cardPlays: {},       // { cardId: count }
        cardTurnSum: {},     // { cardId: sum of turn played }
        cardTurnsInHand: {}, // { cardId: total turns spent sitting in hand }
      },
    };
  }

  _createCardFromId(id) {
    const tpl = CARDS_BY_ID[id];
    return {
      id: tpl.id,
      uid: this.nextUid++,
      cost: tpl.cost,
      atk: tpl.atk,
      hp: tpl.hp,
      baseHP: tpl.hp,
      mechanics: [...tpl.mechanics],
      state: 'SLEEP',
      drawnOnTurn: 0,
      confusedOriginOwner: null,
    };
  }

  _createToken({ id = 0, cost = 1, atk = 1, hp = 1, mechanics = [] }) {
    const isCharge = mechanics.some((m) => m.toLowerCase() === 'charge');
    return {
      id,
      uid: this.nextUid++,
      cost,
      atk,
      hp,
      baseHP: hp,
      mechanics: [...mechanics],
      state: isCharge ? 'IDLE' : 'SLEEP',
      drawnOnTurn: 0,
      confusedOriginOwner: null,
    };
  }

  _setupStartingHands() {
    for (const p of this.players) {
      const count = STARTING_HAND_SIZE + (p.talent === 'ExtraCard' ? 1 : 0);
      for (let i = 0; i < count; i++) {
        this._drawCard(p, true);
      }
      if (p.talent === 'ExtraCrystal') {
        for (let i = 0; i < Math.min(2, p.hand.length); i++) {
          p.hand[i].cost = Math.max(0, p.hand[i].cost - 1);
        }
      }
      if (p.talent === 'SpawnMinion') {
        this._spawnOnBoard(p, this._createToken({ atk: 1, hp: 2, mechanics: ['Taunt', 'Charge'] }));
      }
    }
  }

  _drawCard(player, isInitial = false) {
    if (player.deck.length === 0) {
      player.fatigueCounter += 1;
      player.hp -= player.fatigueCounter;
      player.telemetry.fatigueDamageTaken += player.fatigueCounter;
      this._checkWinner();
      return null;
    }
    const card = player.deck.pop();
    if (player.hand.length >= MAX_HAND) {
      player.telemetry.cardsBurned += 1;
      return null;
    }
    card.drawnOnTurn = isInitial ? 1 : player.telemetry.turnsPlayed + 1;
    player.hand.push(card);
    if (card.id > 0) {
      player.telemetry.cardDraws[card.id] = (player.telemetry.cardDraws[card.id] ?? 0) + 1;
    }
    return card;
  }

  _addTokenToHand(player, tokenSpec) {
    if (player.hand.length >= MAX_HAND) {
      player.telemetry.cardsBurned += 1;
      return null;
    }
    const card = this._createToken(tokenSpec);
    player.hand.push(card);
    return card;
  }

  _spawnOnBoard(player, card) {
    if (player.board.length >= MAX_BOARD) return null;
    player.board.push(card);
    return card;
  }

  _healHero(player, amount) {
    if (amount <= 0 || this.winner !== null) return 0;
    const healed = Math.min(player.maxHp - player.hp, amount);
    if (healed <= 0) return 0;
    player.hp += healed;
    const opp = this.players[1 - player.index];

    for (const m of player.board) {
      if (m.hp > 0 && hasMech(m, 'every time your hero is healed')) {
        const delta = m.id === 108 ? 2 : 1;
        m.atk += delta;
        m.hp += delta;
        m.baseHP += delta;
      }
    }
    for (const m of opp.board) {
      if (m.hp > 0 && hasMech(m, 'every time your opponent hero is healed')) {
        m.atk += 1;
        m.hp += 1;
        m.baseHP += 1;
      }
    }
    return healed;
  }

  _damageMinion(minion, dmg) {
    if (dmg <= 0 || minion.hp <= 0) return false;
    if (hasExactKeyword(minion, 'divine shield')) {
      removeMech(minion, 'divine shield');
      return false;
    }
    minion.hp -= dmg;
    return true;
  }

  _checkWinner() {
    if (this.winner !== null) return;
    const p0Dead = this.players[0].hp <= 0;
    const p1Dead = this.players[1].hp <= 0;
    if (p0Dead && p1Dead) this.winner = 'DRAW';
    else if (p0Dead) this.winner = 1;
    else if (p1Dead) this.winner = 0;
  }

  _resolveDeathrattle(minion, ownerIndex) {
    if (!hasMech(minion, 'deathrattle')) return;
    const owner = this.players[ownerIndex];
    const opp = this.players[1 - ownerIndex];

    for (const mech of minion.mechanics) {
      const ml = mech.toLowerCase();
      if (!ml.includes('deathrattle')) continue;

      if (ml.includes('draw a card')) {
        this._drawCard(owner);
      } else if (ml.includes("deal 2 to the opponent's hero")) {
        opp.hp -= 2;
      } else if (ml.includes('restore 5 health to the opponent')) {
        this._healHero(opp, 5);
      } else if (ml.includes('restore 4 health to both heroes')) {
        this._healHero(owner, 4);
        this._healHero(opp, 4);
      } else if (ml.includes('restore 5 hp to your hero')) {
        this._healHero(owner, 5);
      } else if (ml.includes('give your minions +1/+1')) {
        for (const ally of owner.board) {
          if (ally.hp > 0) {
            ally.atk += 1;
            ally.hp += 1;
            ally.baseHP += 1;
          }
        }
      } else if (ml.includes('spawn a 2/1 charge')) {
        this._spawnOnBoard(owner, this._createToken({ atk: 2, hp: 1, mechanics: ['Charge'] }));
      } else if (ml.includes('spawn 2 2/3')) {
        this._spawnOnBoard(owner, this._createToken({ atk: 2, hp: 3, mechanics: [] }));
        this._spawnOnBoard(owner, this._createToken({ atk: 2, hp: 3, mechanics: [] }));
      } else if (ml.includes('spawn a 7/7 card with taunt')) {
        this._spawnOnBoard(owner, this._createToken({ atk: 7, hp: 7, mechanics: ['Taunt'] }));
      } else if (ml.includes('spawn a 3-1 charge and a 1-3 taunt')) {
        this._spawnOnBoard(owner, this._createToken({ atk: 3, hp: 1, mechanics: ['Charge'] }));
        this._spawnOnBoard(owner, this._createToken({ atk: 1, hp: 3, mechanics: ['Taunt'] }));
      } else if (ml.includes('summon 2 #71')) {
        this._spawnOnBoard(owner, this._createCardFromId(71));
        this._spawnOnBoard(owner, this._createCardFromId(71));
      } else if (ml.includes('destroy a random enemy minion')) {
        const living = opp.board.filter((m) => m.hp > 0);
        const target = pickRandom(living, this.rng);
        if (target) target.hp = 0;
      } else if (ml.includes('deal 2 damage to all characters')) {
        owner.hp -= 2;
        opp.hp -= 2;
        for (const m of owner.board) this._damageMinion(m, 2);
        for (const m of opp.board) this._damageMinion(m, 2);
      } else if (ml.includes('transform into one that costs 1 less')) {
        for (const p of [owner, opp]) {
          for (let i = 0; i < p.board.length; i++) {
            const m = p.board[i];
            if (m.hp <= 0) continue;
            const targetCost = Math.max(0, m.cost - 1);
            const pool = CARDS.filter((c) => c.cost === targetCost);
            const picked = pickRandom(pool.length ? pool : CARDS, this.rng);
            const replacement = this._createCardFromId(picked.id);
            replacement.state = m.state;
            p.board[i] = replacement;
          }
        }
      }
    }
  }

  _cleanupDeadMinions() {
    for (let pass = 0; pass < 8; pass++) {
      const dead0 = this.players[0].board.filter((m) => m.hp <= 0);
      const dead1 = this.players[1].board.filter((m) => m.hp <= 0);
      if (dead0.length === 0 && dead1.length === 0) break;

      this.players[0].board = this.players[0].board.filter((m) => m.hp > 0);
      this.players[1].board = this.players[1].board.filter((m) => m.hp > 0);

      for (const d of dead0) this._resolveDeathrattle(d, 0);
      for (const d of dead1) this._resolveDeathrattle(d, 1);
    }
    this._checkWinner();
  }

  _resolveBattlecry(player, opp, playedCard) {
    if (!hasMech(playedCard, 'battlecry')) return;
    const otherAllies = () => player.board.filter((m) => m.uid !== playedCard.uid && m.hp > 0);

    for (const mech of playedCard.mechanics) {
      const ml = mech.toLowerCase();
      if (!ml.includes('battlecry')) continue;

      if (ml.includes('give +3/+3 to your divine shield minions')) {
        for (const ally of otherAllies()) {
          if (hasExactKeyword(ally, 'divine shield')) {
            ally.atk += 3;
            ally.hp += 3;
            ally.baseHP += 3;
          }
        }
      } else if (ml.includes('give divine shield to a random friendly minion')) {
        const target = pickRandom(otherAllies(), this.rng);
        if (target) addMech(target, 'Divine Shield');
      } else if (ml.includes('destroy all taunt minions')) {
        for (const m of player.board) {
          if (m.uid !== playedCard.uid && hasExactKeyword(m, 'taunt')) m.hp = 0;
        }
        for (const m of opp.board) {
          if (hasExactKeyword(m, 'taunt')) m.hp = 0;
        }
      } else if (ml.includes('silence all minions')) {
        for (const m of [...player.board, ...opp.board]) {
          if (m.uid !== playedCard.uid) {
            m.mechanics = [];
            m.confusedOriginOwner = null;
          }
        }
      } else if (ml.includes('destroy all enemy minions, -2 hero hp')) {
        const count = opp.board.length;
        for (const m of opp.board) m.hp = 0;
        player.hp -= 2 * count;
      } else if (ml.includes('destroy all minions')) {
        for (const m of player.board) if (m.uid !== playedCard.uid) m.hp = 0;
        for (const m of opp.board) m.hp = 0;
      } else if (ml.includes('destroy a random enemy minion')) {
        const victim = pickRandom(opp.board.filter((m) => m.hp > 0), this.rng);
        if (victim) victim.hp = 0;
      } else if (ml.includes('deal 2 to all enemy minions')) {
        for (const m of opp.board) this._damageMinion(m, 2);
      } else if (ml.includes('deal 1 damage to all other characters')) {
        player.hp -= 1;
        opp.hp -= 1;
        for (const m of otherAllies()) this._damageMinion(m, 1);
        for (const m of opp.board) this._damageMinion(m, 1);
      } else if (ml.includes("deal 2 to the opponent's hero")) {
        opp.hp -= 2;
      } else if (ml.includes("deal 6 to the opponent's hero")) {
        opp.hp -= 6;
      } else if (ml.includes('deal 3 hp to your hero')) {
        player.hp -= 3;
      } else if (ml.includes('leech 1 hp')) {
        opp.hp -= 1;
        this._healHero(player, 1);
      } else if (ml.includes('leech 2 hp')) {
        opp.hp -= 2;
        this._healHero(player, 2);
      } else if (ml.includes('restore 4 hp to your hero')) {
        this._healHero(player, 4);
      } else if (ml.includes('restore 12 hp to your hero')) {
        this._healHero(player, 12);
      } else if (ml.includes('increase attack of your minions by 1')) {
        for (const ally of otherAllies()) ally.atk += 1;
      } else if (ml.includes('increase attack of your minions by 2')) {
        for (const ally of otherAllies()) ally.atk += 2;
      } else if (ml.includes('increase hp of your minions by 2')) {
        for (const ally of otherAllies()) {
          ally.hp += 2;
          ally.baseHP += 2;
        }
      } else if (ml.includes('give a random friendly minion +1/+1')) {
        const target = pickRandom(otherAllies(), this.rng);
        if (target) {
          target.atk += 1;
          target.hp += 1;
          target.baseHP += 1;
        }
      } else if (ml.includes('give your taunt minions +2/+2')) {
        for (const ally of otherAllies()) {
          if (hasExactKeyword(ally, 'taunt')) {
            ally.atk += 2;
            ally.hp += 2;
            ally.baseHP += 2;
          }
        }
      } else if (ml.includes('give your stealth minions +2/+2')) {
        for (const ally of otherAllies()) {
          if (hasExactKeyword(ally, 'stealth')) {
            ally.atk += 2;
            ally.hp += 2;
            ally.baseHP += 2;
          }
        }
      } else if (ml.includes('give taunt to your left most minion')) {
        const allies = otherAllies();
        if (allies.length > 0) addMech(allies[0], 'Taunt');
      } else if (ml.includes('give stealth to your left most minion')) {
        const allies = otherAllies();
        if (allies.length > 0) addMech(allies[0], 'Stealth');
      } else if (ml.includes('draw 2 cards') && ml.includes('both players')) {
        this._drawCard(player);
        this._drawCard(player);
        this._drawCard(opp);
        this._drawCard(opp);
      } else if (ml.includes('draw 2 cards')) {
        this._drawCard(player);
        this._drawCard(player);
      } else if (ml.includes('draw a card')) {
        this._drawCard(player);
      } else if (ml.includes('add 2 1/1 taunt minions to your hand')) {
        this._addTokenToHand(player, { cost: 1, atk: 1, hp: 1, mechanics: ['Taunt'] });
        this._addTokenToHand(player, { cost: 1, atk: 1, hp: 1, mechanics: ['Taunt'] });
      } else if (ml.includes('add a random card to your hand')) {
        const randTpl = pickRandom(CARDS, this.rng);
        if (player.hand.length < MAX_HAND) {
          player.hand.push(this._createCardFromId(randTpl.id));
        } else {
          player.telemetry.cardsBurned += 1;
        }
      } else if (ml.includes('spawn 4 1/1 minions with charge')) {
        for (let i = 0; i < 4; i++) {
          this._spawnOnBoard(player, this._createToken({ atk: 1, hp: 1, mechanics: ['Charge'] }));
        }
      } else if (ml.includes('spawn a 2/1 charge')) {
        this._spawnOnBoard(player, this._createToken({ atk: 2, hp: 1, mechanics: ['Charge'] }));
      } else if (ml.includes('spawn 2 minions')) {
        this._spawnOnBoard(player, this._createToken({ atk: 1, hp: 1, mechanics: [] }));
        this._spawnOnBoard(player, this._createToken({ atk: 1, hp: 1, mechanics: [] }));
      } else if (ml.includes('spawn a minion')) {
        this._spawnOnBoard(player, this._createToken({ atk: 1, hp: 1, mechanics: [] }));
      } else if (ml.includes('gain a crystal')) {
        player.maxMp = Math.min(10, player.maxMp + 1);
      } else if (ml.includes('refresh your hero power')) {
        player.heroPowerAlreadyUsed = false;
      } else if (ml.includes('your opponent discards a random card')) {
        if (opp.hand.length > 0) {
          const idx = Math.floor(this.rng() * opp.hand.length);
          opp.hand.splice(idx, 1);
        }
      } else if (ml.includes('gain +1/+1 for each card in your hand')) {
        const n = player.hand.length;
        playedCard.atk += n;
        playedCard.hp += n;
        playedCard.baseHP += n;
      } else if (ml.includes('gain +1/+1 for each minion on the board')) {
        const n = otherAllies().length + opp.board.length;
        playedCard.atk += n;
        playedCard.hp += n;
        playedCard.baseHP += n;
      } else if (ml.includes('for each 1 attack minion')) {
        const n = otherAllies().filter((m) => m.atk === 1).length;
        playedCard.atk += n;
        playedCard.hp += n;
        playedCard.baseHP += n;
      } else if (ml.includes('set attack and health of all minions to 3')) {
        for (const m of [...player.board, ...opp.board]) {
          m.atk = 3;
          m.hp = 3;
          m.baseHP = 3;
        }
      } else if (ml.includes('take control of a random enemy minion')) {
        if (opp.board.length > 0 && player.board.length < MAX_BOARD) {
          const idx = Math.floor(this.rng() * opp.board.length);
          const stolen = opp.board.splice(idx, 1)[0];
          stolen.state = 'SLEEP';
          stolen.confusedOriginOwner = null;
          player.board.push(stolen);
        }
      } else if (ml.includes('confuse a random enemy minion')) {
        if (opp.board.length > 0 && player.board.length < MAX_BOARD) {
          const idx = Math.floor(this.rng() * opp.board.length);
          const stolen = opp.board.splice(idx, 1)[0];
          stolen.state = 'IDLE';
          stolen.confusedOriginOwner = opp.index;
          addMech(stolen, 'Confused');
          player.board.push(stolen);
        }
      } else if (ml.includes('return a random friendly minion to your hand')) {
        const target = pickRandom(otherAllies(), this.rng);
        if (target) {
          player.board = player.board.filter((m) => m.uid !== target.uid);
          if (player.hand.length < MAX_HAND) {
            const fresh = target.id > 0 ? this._createCardFromId(target.id) : target;
            player.hand.push(fresh);
          } else {
            player.telemetry.cardsBurned += 1;
          }
        }
      }
    }
  }

  startTurn() {
    if (this.winner !== null) return;
    const p = this.players[this.activePlayer];
    const opp = this.players[1 - this.activePlayer];

    this.halfTurns += 1;
    p.telemetry.turnsPlayed += 1;
    if (this.activePlayer === 0) this.turnNumber += 1;

    p.maxMp = Math.min(10, p.maxMp + 1);
    p.mp = p.maxMp;
    p.heroPowerAlreadyUsed = false;

    // Wake up minions on board
    for (const m of p.board) {
      m.state = 'IDLE';
    }

    // Start-of-turn triggers (snapshot so spawns/destroys iterate safely)
    for (const m of [...p.board]) {
      if (m.hp <= 0) continue;
      for (const mech of m.mechanics) {
        const ml = mech.toLowerCase();
        if (ml.includes('start of your turn, destroy all minions')) {
          for (const x of p.board) x.hp = 0;
          for (const x of opp.board) x.hp = 0;
        } else if (ml.includes('start of your turn, deal 2 to the opponent')) {
          opp.hp -= 2;
        } else if (ml.includes('start of your turn, deal 3 to the opponent')) {
          opp.hp -= 3;
        } else if (ml.includes('start of your turn, spawn a 2/2 minion with taunt')) {
          this._spawnOnBoard(p, this._createToken({ atk: 2, hp: 2, mechanics: ['Taunt'] }));
        } else if (ml.includes('start of your turn, gain +1/+1')) {
          m.atk += 1;
          m.hp += 1;
          m.baseHP += 1;
        } else if (ml.includes('start of your turn, give +1 hp to a random friendly minion')) {
          const target = pickRandom(p.board.filter((a) => a.hp > 0), this.rng);
          if (target) {
            target.hp += 1;
            target.baseHP += 1;
          }
        }
      }
    }
    this._cleanupDeadMinions();
    if (this.winner !== null) return;

    // Draw 1 card at start of turn
    this._drawCard(p);
    if (this.winner !== null) return;

    const t = p.telemetry.turnsPlayed;
    p.telemetry.manaByTurn[t] = {
      available: p.mp,
      spent: 0,
      unused: p.mp,
      cardsPlayed: 0,
      usedHeroPower: false,
      handSizeStart: p.hand.length,
      handSizeEnd: p.hand.length,
    };
    if (p.hand.length >= MAX_HAND) p.telemetry.fullHandTurns += 1;
  }

  playCard(uid) {
    if (this.winner !== null) return false;
    const p = this.players[this.activePlayer];
    const opp = this.players[1 - this.activePlayer];
    const idx = p.hand.findIndex((c) => c.uid === uid);
    if (idx === -1) return false;
    const card = p.hand[idx];
    if (card.cost > p.mp || p.board.length >= MAX_BOARD) return false;

    p.hand.splice(idx, 1);
    p.mp -= card.cost;

    const turnRec = p.telemetry.manaByTurn[p.telemetry.turnsPlayed];
    if (turnRec) {
      turnRec.spent += card.cost;
      turnRec.unused = p.mp;
      turnRec.cardsPlayed += 1;
    }
    if (card.id > 0) {
      p.telemetry.cardPlays[card.id] = (p.telemetry.cardPlays[card.id] ?? 0) + 1;
      p.telemetry.cardTurnSum[card.id] = (p.telemetry.cardTurnSum[card.id] ?? 0) + p.telemetry.turnsPlayed;
    }

    // Trigger #36 already on board
    for (const ally of p.board) {
      if (ally.hp > 0 && hasMech(ally, 'every time you play a card')) {
        ally.atk += 1;
        ally.hp += 1;
        ally.baseHP += 1;
      }
    }

    card.state = hasExactKeyword(card, 'charge') ? 'IDLE' : 'SLEEP';
    p.board.push(card);

    // Talent ShieldProtection: Every time you play a taunt minion, restore 1 HP
    if (p.talent === 'ShieldProtection' && hasExactKeyword(card, 'taunt')) {
      this._healHero(p, 1);
    }

    this._resolveBattlecry(p, opp, card);
    this._cleanupDeadMinions();
    return true;
  }

  useHeroPower() {
    if (this.winner !== null) return false;
    const p = this.players[this.activePlayer];
    const opp = this.players[1 - this.activePlayer];
    if (p.heroPowerAlreadyUsed || p.mp < 2) return false;

    p.mp -= 2;
    p.heroPowerAlreadyUsed = true;
    p.telemetry.heroPowerUses += 1;
    const turnRec = p.telemetry.manaByTurn[p.telemetry.turnsPlayed];
    if (turnRec) {
      turnRec.spent += 2;
      turnRec.unused = p.mp;
      turnRec.usedHeroPower = true;
    }

    switch (p.heroClass) {
      case 'Warrior':
        this._spawnOnBoard(p, this._createToken({ atk: 1, hp: 2, mechanics: ['Taunt'] }));
        break;
      case 'Priest': {
        const ally = pickRandom(p.board.filter((m) => m.hp > 0), this.rng);
        if (ally) {
          ally.atk += 2;
          ally.hp += 1;
          ally.baseHP += 1;
        }
        break;
      }
      case 'Hunter':
        this._drawCard(p);
        break;
      case 'Warlock':
        opp.hp -= 2;
        this._healHero(p, 2);
        break;
      case 'DemonHunter': {
        const eb = opp.board.filter((m) => m.hp > 0);
        if (eb.length === 0) {
          opp.hp -= 3;
        } else if (eb.length === 1) {
          this._damageMinion(eb[0], 2);
        } else {
          this._damageMinion(eb[0], 1);
          this._damageMinion(eb[eb.length - 1], 1);
        }
        break;
      }
      case 'Rogue':
        this._spawnOnBoard(p, this._createToken({ atk: 2, hp: 1, mechanics: ['Charge', 'Stealth'] }));
        break;
      case 'Paladin':
        this._spawnOnBoard(p, this._createToken({ atk: 1, hp: 1, mechanics: ['Divine Shield'] }));
        break;
      case 'Shaman':
        this._spawnOnBoard(
          p,
          this._createToken({
            atk: 0,
            hp: 1,
            mechanics: ["At the end of your turn, deal 2 to the opponent's hero"],
          })
        );
        break;
      case 'Druid':
        this._spawnOnBoard(p, this._createToken({ atk: 1, hp: 1, mechanics: [] }));
        this._healHero(p, 2);
        break;
      case 'Mage': {
        for (let ping = 0; ping < 3; ping++) {
          const livingEnemies = opp.board.filter((m) => m.hp > 0);
          const idx = Math.floor(this.rng() * (livingEnemies.length + 1));
          if (idx === livingEnemies.length) {
            opp.hp -= 1;
          } else {
            this._damageMinion(livingEnemies[idx], 1);
          }
        }
        break;
      }
      default:
        break;
    }

    // Talent Restorer
    if (p.talent === 'Restorer') {
      this._healHero(p, 1);
    }

    // "After using your hero power" minions (#60, #61, #62)
    for (const ally of [...p.board]) {
      if (ally.hp <= 0 || !hasMech(ally, 'after using your hero power')) continue;
      if (hasMech(ally, 'deal 1 damage to all enemies')) {
        opp.hp -= 1;
        for (const e of opp.board) this._damageMinion(e, 1);
      } else if (hasMech(ally, 'deal 2 damage to all enemies')) {
        opp.hp -= 2;
        for (const e of opp.board) this._damageMinion(e, 2);
      } else if (hasMech(ally, 'leech 2 hp')) {
        opp.hp -= 2;
        this._healHero(p, 2);
      }
    }

    this._cleanupDeadMinions();
    return true;
  }

  attack(attackerUid, targetUid) {
    if (this.winner !== null) return false;
    const p = this.players[this.activePlayer];
    const opp = this.players[1 - this.activePlayer];
    const attacker = p.board.find((m) => m.uid === attackerUid);
    if (!attacker || attacker.state !== 'IDLE' || attacker.atk <= 0 || hasMech(attacker, 'cannot attack')) {
      return false;
    }

    const oppTaunts = opp.board.filter(isTauntActive);

    if (targetUid === 0) {
      if (oppTaunts.length > 0) return false;
      removeMech(attacker, 'stealth');
      attacker.state = 'SLEEP';
      opp.hp -= attacker.atk;
      this._checkWinner();
      return true;
    }

    const target = opp.board.find((m) => m.uid === targetUid);
    if (!target || hasExactKeyword(target, 'stealth')) return false;
    if (oppTaunts.length > 0 && !isTauntActive(target)) return false;

    removeMech(attacker, 'stealth');
    attacker.state = 'SLEEP';

    const atkDmg = attacker.atk;
    const defDmg = target.atk;
    this._damageMinion(target, atkDmg);
    this._damageMinion(attacker, defDmg);

    // #40: After killing a minion, gain +1/+2
    if (target.hp <= 0 && attacker.hp > 0 && hasMech(attacker, 'after killing a minion')) {
      attacker.atk += 1;
      attacker.hp += 2;
      attacker.baseHP += 2;
    }

    this._cleanupDeadMinions();
    return true;
  }

  endTurn() {
    if (this.winner !== null) return;
    const p = this.players[this.activePlayer];
    const opp = this.players[1 - this.activePlayer];

    // Record end-of-turn telemetry
    const turnRec = p.telemetry.manaByTurn[p.telemetry.turnsPlayed];
    if (turnRec) {
      turnRec.unused = p.mp;
      turnRec.handSizeEnd = p.hand.length;
      if (turnRec.cardsPlayed === 0 && !turnRec.usedHeroPower) {
        p.telemetry.deadTurns += 1;
      }
      if (p.mp >= 2 && p.hand.length > 0) {
        p.telemetry.highWasteTurns += 1;
      }
    }
    if (p.hand.length <= 1) {
      p.telemetry.emptyHandTurns += 1;
    }
    for (const c of p.hand) {
      if (c.id > 0) {
        p.telemetry.cardTurnsInHand[c.id] = (p.telemetry.cardTurnsInHand[c.id] ?? 0) + 1;
      }
    }

    // End-of-turn triggers (#92, #93, Shaman totem)
    for (const m of [...p.board]) {
      if (m.hp <= 0) continue;
      for (const mech of m.mechanics) {
        const ml = mech.toLowerCase();
        if (ml.includes('end of your turn, reduce the cost')) {
          for (const c of p.hand) c.cost = Math.max(0, c.cost - 1);
        } else if (ml.includes('end of your turn, deal 1 damage to all enemies')) {
          opp.hp -= 1;
          for (const e of opp.board) this._damageMinion(e, 1);
        } else if (ml.includes('end of your turn, deal 2 to the opponent')) {
          opp.hp -= 2;
        }
      }
    }

    // Confused minions return to original owner at end of turn
    const returning = p.board.filter((m) => m.confusedOriginOwner !== null && m.hp > 0);
    if (returning.length > 0) {
      p.board = p.board.filter((m) => m.confusedOriginOwner === null);
      for (const m of returning) {
        const origOwner = this.players[m.confusedOriginOwner];
        m.confusedOriginOwner = null;
        removeMech(m, 'confused');
        if (origOwner.board.length < MAX_BOARD) {
          m.state = 'SLEEP';
          origOwner.board.push(m);
        } else {
          // Original owner's board is full -> minion dies
          m.hp = 0;
          this._resolveDeathrattle(m, origOwner.index);
        }
      }
    }

    this._cleanupDeadMinions();
    if (this.winner !== null) return;

    if (this.halfTurns >= MAX_TURNS * 2) {
      this.winner = this.players[0].hp === this.players[1].hp
        ? 'DRAW'
        : this.players[0].hp > this.players[1].hp
          ? 0
          : 1;
      return;
    }

    this.activePlayer = 1 - this.activePlayer;
  }

  /**
   * Produces an exact Magix API-shaped gameState snapshot for the given player.
   */
  toGameState(playerIndex) {
    const p = this.players[playerIndex];
    const opp = this.players[1 - playerIndex];
    const serializeCard = (c, includeState) => {
      const obj = {
        id: c.id,
        uid: c.uid,
        cost: c.cost,
        atk: c.atk,
        hp: c.hp,
        baseHP: c.baseHP,
        mechanics: [...c.mechanics],
      };
      if (includeState) obj.state = c.state;
      return obj;
    };

    return {
      remainingTurnTime: 45,
      yourTurn: this.activePlayer === playerIndex,
      heroPowerAlreadyUsed: p.heroPowerAlreadyUsed,
      hp: p.hp,
      mp: p.mp,
      maxMp: p.maxMp,
      hand: p.hand.map((c) => serializeCard(c, false)),
      board: p.board.map((c) => serializeCard(c, true)),
      heroClass: p.heroClass,
      remainingCardsCount: p.deck.length,
      opponent: {
        username: opp.name,
        heroClass: opp.heroClass,
        hp: opp.hp,
        mp: opp.mp,
        board: opp.board.map((c) => serializeCard(c, true)),
        remainingCardsCount: opp.deck.length,
        handSize: opp.hand.length,
      },
      latestActions: [],
    };
  }
}
