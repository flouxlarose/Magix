# Magix — Spécification des Règles & Catalogue des Cartes (Contexte IA)

Ce document décrit les règles, limites, mécaniques, synergies et l'ensemble des **112 cartes** disponibles dans **Magix** afin qu'une IA puisse analyser un état de jeu (`GameState`), évaluer des coups légaux et recommander une stratégie optimale.

---

## 1. Objectif & Structure d'une Partie

- **Objectif** : Réduire les points de vie (`hp`) du héros adverse à `0` tout en protégeant son propre héros.
- **Format** : Duel 1 contre 1 au tour par tour (`yourTurn: true | false`), avec un maximum de **50 secondes par tour** (`remainingTurnTime`).
- **Modes de jeu** : `STANDARD` (1v1 avec decks), `COOP` (les 2 joueurs coopèrent pour vaincre un méga-serviteur), `ARENA` (cartes en main aléatoires selon le niveau d'arène).
- **Paramètres de départ & Deck** :
  - **Points de vie initiaux** : **`30 HP`** par défaut (`35 HP` avec le talent `LifeBoost`).
  - **Deck** : **`30` cartes** (toutes sont des serviteurs ; il n'existe pas de cartes « Sorts »), avec un maximum de **`3` exemplaires identiques** par ID de carte.
- **Limites strictes de zone** :
  - **Nombre maximal de cartes sur le plateau (board) par joueur** : **`7`**
  - **Nombre maximal de cartes dans la main (`hand`) par joueur** : **`8`**
- **Conséquences des limites** :
  - Si un joueur a déjà **7 créatures** sur son board, il **ne peut pas** jouer de carte (`BOARD_IS_FULL`), et les effets d'invocation (`Spawn` / `Summon`, pouvoirs héroïques invocants) ou de vol (`Confuse` / `Take control`) ne peuvent pas dépasser 7 emplacements.
  - Si un joueur a déjà **8 cartes** en main, toute carte piochée ou ajoutée en excès risque d'être brûlée / perdue ; les cartes qui font piocher (`Draw`), le pouvoir héroïque `Hunter` ou les effets `Add to hand` perdent de la valeur ou deviennent risqués à 7–8 cartes en main.

---

## 2. Ressources & Actions par Tour

### Ressources (Mana / MP)
- Chaque carte possède un coût en mana (`cost`, de `0` à `10`).
- Le joueur dispose de `mp` utilisables pendant son tour (jusqu'à `maxMp`, qui progresse de `1` à chaque tour jusqu'à `10` de base).
- Le gain de cristal (`Battlecry : Gain a crystal`, `#73`) augmente le mana disponible/maximal.
- Le talent `ExtraCrystal` réduit de `1` le coût des 2 premières cartes de la main de départ ; `#92` réduit de `1` le coût de toutes les cartes en main à la fin de votre tour.

### Actions légales disponibles (`games/action` / `game.php`)
1. **`PLAY` (`uid`)** : Jouer une carte de sa main si `yourTurn === true`, `card.cost <= mp` et `board.length < 7`.
   - Déclenche immédiatement les effets `Battlecry` s'il y en a.
   - Par défaut, la carte arrive en état **`SLEEP`** (ne peut pas attaquer ce tour-ci), **sauf** si elle possède **`Charge`** (elle arrive alors en **`IDLE`**).
2. **`ATTACK` (`uid`, `targetuid`)** : Attaquer avec une créature alliée sur le plateau si `yourTurn === true`, `card.state === "IDLE"` (et non `"SLEEP"`), `card.atk > 0`, et qu'elle n'a pas **`Cannot attack`**.
   - `targetuid = 0` cible le **héros adverse**.
   - `targetuid = <uid>` cible une **créature adverse** sur le plateau.
   - En combat créature contre créature, chacune inflige simultanément ses dégâts (`atk`) à l'autre (`hp`), sauf interaction avec **`Divine Shield`**.
   - Une créature qui vient d'attaquer repasse en état **`SLEEP`** (une seule attaque par tour).
3. **`HERO_POWER`** : Active le pouvoir du héros pour **`2 MP`**, utilisable une fois par tour (`heroPowerAlreadyUsed === false`), sauf si rafraîchi par `#106` (`Battlecry : Refresh your hero power`).
   - Déclenche les effets `After using your hero power` présents sur le plateau (`#60`, `#61`, `#62`) ainsi que le talent `Restorer`.
   - Attention à la limite de 7 serviteurs pour les pouvoirs invocants (`Warrior`, `Rogue`, `Paladin`, `Shaman`, `Druid`) et à la limite de 8 cartes en main pour `Hunter`.
4. **`END_TURN`** : Termine le tour du joueur (déclenche les effets `At the end of your turn`, et met fin aux effets `Confused` d'un tour).
5. **`SURRENDER`** : Abandonne la partie.

---

## 3. Classes (Pouvoirs Héroïques) & Talents

### Pouvoirs Héroïques (`heroClass`, coût `2 MP`)
| Classe | Effet exact (`HERO_POWER`) |
| :--- | :--- |
| **Warrior** | `Spawn a 1/2 taunt minion` |
| **Priest** | `Give a random friendly minion +2/+1` |
| **Hunter** | `Draw 1 card` |
| **Warlock** | `Leech 2 HP from the opponent's hero` |
| **DemonHunter** | `Deal 1 HP to the left+right most minions. 2 HP if 1 minion or 3 HP to the hero if no minion` |
| **Rogue** | `Spawn a 2/1 minion with charge and stealth` |
| **Paladin** | `Spawn a 1/1 minion with divine shield` |
| **Shaman** | `Spawn a 0/1 minion that deals 2 HP to the opponent's hero at the end of your turn` |
| **Druid** | `Spawn a 1/1 minion, restore 2 HP to your hero` |
| **Mage** | `Randomly deal 3 HP to enemies` |

### Talents (`initialTalent`)
| Talent | Effet exact |
| :--- | :--- |
| **Restorer** | `Every time you use your hero power, restore 1HP` |
| **LifeBoost** | `Start with 5 more HP` |
| **ExtraCard** | `Start with an extra card` |
| **SpawnMinion** | `Start with a 1/2 minion with taunt and charge` |
| **ExtraCrystal** | `The 2 first cards in your starting hand cost 1 less` |
| **ShieldProtection** | `Every time you play a taunt minion, restore 1 HP` |

---

## 4. Mécaniques & Mots-Clés Officiels

### États & Restrictions de Combat
| Mot-clé / Règle | Comportement exact | Implication tactique pour l'IA |
| :--- | :--- | :--- |
| **`IDLE` / `SLEEP`** | Une créature `IDLE` peut attaquer ; une créature `SLEEP` (fraîchement posée sans `Charge`, ou ayant déjà attaqué ce tour-ci) ne peut pas attaquer durant ce tour. | Compter uniquement les créatures `IDLE` + les cartes `Charge` (ou invocateurs de `Charge`) jouables depuis la main pour le létal immédiat. |
| **`Charge`** | La créature peut attaquer dès le tour où elle est posée (arrive directement en `IDLE`). | Sert à prendre un trade immédiat ou à compléter un **létal surprise** depuis la main. |
| **`Taunt`** | Tant qu'au moins une créature adverse non-`Stealth` possède `Taunt`, **seules les créatures `Taunt`** peuvent être ciblées par `ATTACK`. | Bloque l'accès au héros adverse (`targetuid = 0`) et aux autres créatures ; prioritaire en défense face à un létal adverse. |
| **`Stealth`** | La créature est **inciblable** par les attaques adverses tant qu'elle reste camouflée (jusqu'à ce qu'elle attaque). | Protège les moteurs passifs (`#82`, `#85`) et garantit des dégâts ou un échange choisi au tour suivant. *Note : un `Taunt` en `Stealth` n'impose pas de cible tant qu'il est camouflé.* |
| **`Divine Shield`** | **Absorbe intégralement** la première source de dégâts subie (les dégâts deviennent `0` et le bouclier disparaît). | Excellente valeur d'échange (tue une créature tout en survivant à `1` coup). Une attaque de `1` dégât ou un AoE (`#17`, `#39`, `#60`, `#62`, `#68`, `#93`) est idéal pour le briser à faible coût. |
| **`Cannot attack`** | La créature (`#81`, 3 MP `3/8`) **ne peut jamais déclarer d'attaque**. | Ne jamais la compter comme attaquant disponible pour le létal ou les trades offensifs ; elle sert uniquement de présence / cible à buff `Taunt` (`#80`) ou de corps statistique. |
| **`Confused`** | Une créature `Confused` est une créature **volée à l'adversaire pour 1 seul tour** (appliqué par `#97`, `#98`, `#99`, `#100` : `Battlecry : Confuse a random enemy minion`). | Très fort pour contourner un `Taunt`, faire un échange 2-pour-1 (sacrifier la créature volée contre un autre ennemi) ou compléter un létal avant qu'elle ne retourne chez l'adversaire. Nécessite de la place sur votre plateau (`board.length < 7`). |

### Déclencheurs & Effets Spéciaux
- **`Battlecry`** : Effet déclenché **à la pose** depuis la main (buffs, dégâts, soins, pioche, invocations, silence, destruction, vol de créature, défausse adverse).
  - *Ordre de jeu critique* : Toujours vérifier s'il faut poser un `Battlecry` **avant** d'attaquer (ex. buffs `#18`, `#24`, `#34`, `#55`, `#58`, `#59`, `#84` ; AoE `#17`, `#39` pour briser des `Divine Shield` ou finir des ennemis ; `#70` pour détruire tous les `Taunt` ; `#78` pour `Silence` tous les minions ; `#97`–`#100`/`#47` pour voler un `Taunt` adverse). À l'inverse, avec `#19` (*Give divine shield to a random friendly minion*), attaquer d'abord pour consommer un bouclier existant permet de le recycler.
  - *Contre-coups à surveiller* : `#44` et `#45` infligent `3` dégâts à **votre propre héros** (ne jamais jouer si vos PV `<= 3` !). `#39` inflige `1` dégât à **tous les autres personnages** (y compris vos propres créatures et héros : danger à `1 HP`). `#54` inflige `2` dégâts à votre héros par créature ennemie détruite !
- **`Deathrattle`** : Effet déclenché **à la mort** de la créature.
  - Certains `Deathrattle` sont positifs (`#63` pioche, `#64` invoque une `7/7 Taunt`, `#65` détruit un ennemi aléatoire, `#66` invoque une `2/1 Charge`, `#67` buff `+1/+1`, `#69` soigne votre héros de `5 HP`, `#71` inflige `2` au héros adverse, `#72` invoque `2x 2/3`, `#94` invoque `3/1 Charge` + `1/3 Taunt`, `#105` invoque `2x #71`).
  - **Attention aux contre-coups** : `#74`, `#75`, `#76` **soignent le héros adverse de 5 PV** à leur mort (`#77` soigne les deux héros de `4 PV`). À éviter si vous poussez pour le létal, sauf en synergie avec `#109` (*Every time your opponent hero is healed, gain +1/+1*) !
  - `#68` inflige `2` dégâts à **tous** les personnages (y compris votre héros : danger à `<= 2 HP`) ; `#96` transforme **tous** les minions en cartes coûtant `1` de moins.
- **Déclencheurs de début / fin de tour (`At the start/end of your turn`)** :
  - Priorité élevée d'élimination s'ils sont chez l'adversaire : `#50` (détruit tout le board au début du tour suivant), `#37`/`#38` (brûlure récurrente au héros), `#49` (invoque une `2/2 Taunt` chaque tour), `#82` (grossit en `Stealth`), `#92` (réduit le coût de la main), `#93` (`1` dégât à tous les ennemis en fin de tour).
- **Synergies déclenchées** :
  - **Cartes jouées** : `#36` (`+1/+1` à chaque carte jouée).
  - **Pouvoir du héros** : `#60`, `#61`, `#62` déclenchent des dégâts/drain après `HERO_POWER` -> incitent à jouer la créature **avant** d'utiliser `HERO_POWER`, et synergisent avec `#106` (*Refresh your hero power*) et `Restorer`.
  - **Soins** : `#51`, `#107`, `#108` grossissent quand **votre héros** est soigné (synergie avec `#9`, `#14`, `#20`, `#61`, `#69`, `#77`, `#103`, ainsi que `Druid`, `Warlock`, `Restorer` et `ShieldProtection`) ; `#109` grossit quand **le héros adverse** est soigné (synergie avec `#74`, `#75`, `#76`, `#77`).
  - **Archétypes tribaux/mécaniques** : `#24` (`Divine Shield`), `#55` (`Taunt`), `#84` (`Stealth`), `#52` (créatures à `1` d'attaque), `#42` (taille de main, max 8), `#43` (nombre total de créatures sur le board, max 14).

---

## 5. Catalogue Complet des 112 Cartes

Légende : `ID` | `Coût` | `ATQ / PV` | `Mécaniques`.

### Coût 0–2 MP
| ID | Coût | ATQ / PV | Mécaniques |
| :--- | :---: | :---: | :--- |
| `#1` | 0 | 1 / 1 | *(Aucune)* |
| `#2` | 1 | 1 / 2 | `Taunt` |
| `#3` | 1 | 1 / 1 | `Divine Shield` |
| `#4` | 1 | 1 / 1 | `Charge` |
| `#71` | 1 | 1 / 1 | `Deathrattle : Deal 2 to the opponent's hero` |
| `#75` | 1 | 2 / 3 | `Deathrattle : Restore 5 health to the opponent's hero` |
| `#77` | 1 | 2 / 2 | `Deathrattle : Restore 4 health to both heroes` |
| `#79` | 1 | 0 / 4 | `Taunt` |
| `#85` | 1 | 0 / 1 | `Stealth`, `At the start of your turn, give +1 HP to a random friendly minion` |
| `#5` | 2 | 2 / 2 | `Divine Shield` |
| `#6` | 2 | 1 / 1 | `Battlecry : Spawn a minion` |
| `#7` | 2 | 2 / 2 | `Taunt` |
| `#8` | 2 | 3 / 2 | *(Aucune)* |
| `#9` | 2 | 2 / 2 | `Battlecry : Leech 1 HP from the opponent's hero` |
| `#44` | 2 | 4 / 3 | `Battlecry : Deal 3 HP to your hero` |
| `#50` | 2 | 0 / 7 | `At the start of your turn, destroy all minions` |
| `#52` | 2 | 1 / 1 | `Charge`, `Battlecry : Gain +1/+1 for each 1 attack minion your control` |
| `#59` | 2 | 2 / 1 | `Battlecry : Give a random friendly minion +1/+1` |
| `#63` | 2 | 2 / 1 | `Deathrattle : Draw a card` |
| `#82` | 2 | 0 / 2 | `Stealth`, `At the start of your turn, gain +1/+1` |
| `#88` | 2 | 2 / 2 | `Stealth` |
| `#107` | 2 | 1 / 1 | `Charge`, `Every time your hero is healed, gain +1/+1` |
| `#109` | 2 | 1 / 1 | `Stealth`, `Every time your opponent hero is healed, gain +1/+1` |
| `#110` | 2 | 2 / 1 | `Charge`, `Divine Shield` |

### Coût 3 MP
| ID | Coût | ATQ / PV | Mécaniques |
| :--- | :---: | :---: | :--- |
| `#10` | 3 | 1 / 2 | `Battlecry : Draw a card` |
| `#11` | 3 | 1 / 4 | `Taunt`, `Charge` |
| `#12` | 3 | 3 / 1 | `Charge`, `Divine Shield` |
| `#13` | 3 | 3 / 3 | `Taunt` |
| `#14` | 3 | 2 / 2 | `Battlecry : Restore 4 HP to your hero` |
| `#15` | 3 | 3 / 2 | `Battlecry : Deal 2 to the opponent's hero` |
| `#36` | 3 | 1 / 1 | `Every time you play a card, gain +1/+1` |
| `#37` | 3 | 1 / 3 | `At the start of your turn, deal 2 to the opponent's hero` |
| `#55` | 3 | 1 / 1 | `Battlecry : Give your taunt minions +2/+2` |
| `#60` | 3 | 2 / 3 | `After using your hero power, deal 1 damage to all enemies` |
| `#61` | 3 | 3 / 2 | `After using your hero power, leech 2 HP from the opponent's hero` |
| `#67` | 3 | 3 / 2 | `Deathrattle : Give your minions +1/+1` |
| `#73` | 3 | 1 / 1 | `Battlecry : Gain a crystal` |
| `#80` | 3 | 2 / 2 | `Battlecry : Give taunt to your left most minion` |
| `#81` | 3 | 3 / 8 | `Cannot attack` |
| `#83` | 3 | 3 / 3 | `Stealth` |
| `#84` | 3 | 2 / 2 | `Battlecry : Give your stealth minions +2/+2` |
| `#90` | 3 | 2 / 3 | `Stealth`, `Charge` |
| `#95` | 3 | 1 / 1 | `Battlecry : Your opponent discards a random card` |
| `#101` | 3 | 2 / 2 | `Battlecry : Return a random friendly minion to your hand` |
| `#105` | 3 | 2 / 2 | `Stealth`, `Deathrattle : Summon 2 #71 minions` |
| `#106` | 3 | 3 / 3 | `Battlecry : Refresh your hero power` |
| `#108` | 3 | 3 / 2 | `Every time your hero is healed, gain +2/+2` |

### Coût 4 MP
| ID | Coût | ATQ / PV | Mécaniques |
| :--- | :---: | :---: | :--- |
| `#16` | 4 | 4 / 2 | `Taunt`, `Divine Shield` |
| `#18` | 4 | 2 / 4 | `Battlecry : Increase attack of your minions by 1` |
| `#19` | 4 | 4 / 4 | `Battlecry : Give divine shield to a random friendly minion` |
| `#20` | 4 | 3 / 3 | `Battlecry : Leech 2 HP from the opponent's hero` |
| `#27` | 4 | 2 / 4 | `Divine Shield` |
| `#34` | 4 | 4 / 2 | `Battlecry : Increase HP of your minions by 2` |
| `#40` | 4 | 2 / 3 | `Charge`, `After killing a minion, gain +1/+2` |
| `#48` | 4 | 3 / 4 | `Taunt`, `Battlecry : Add 2 1/1 taunt minions to your hand` |
| `#51` | 4 | 1 / 4 | `Taunt`, `Every time your hero is healed, gain +1/+1` |
| `#56` | 4 | 2 / 3 | `Taunt`, `Battlecry : Spawn a 2/1 charge minion` |
| `#66` | 4 | 3 / 1 | `Charge`, `Deathrattle : Spawn a 2/1 charge minion` |
| `#74` | 4 | 4 / 7 | `Deathrattle : Restore 5 health to the opponent's hero` |
| `#78` | 4 | 1 / 1 | `Battlecry : Silence ALL minions` |
| `#87` | 4 | 4 / 4 | `Stealth`, `Charge` |
| `#91` | 4 | 1 / 1 | `Charge`, `Taunt`, `Battlecry : Add a random card to your hand` |
| `#96` | 4 | 1 / 1 | `Stealth`, `Deathrattle : All minions transform into one that costs 1 less` |
| `#97` | 4 | 2 / 1 | `Battlecry : Confuse a random enemy minion` |
| `#111` | 4 | 2 / 4 | `Taunt`, `Divine Shield` |

### Coût 5 MP
| ID | Coût | ATQ / PV | Mécaniques |
| :--- | :---: | :---: | :--- |
| `#17` | 5 | 2 / 2 | `Battlecry : Deal 2 to all enemy minions` |
| `#21` | 5 | 5 / 4 | `Taunt` |
| `#22` | 5 | 3 / 6 | `Taunt` |
| `#23` | 5 | 3 / 3 | `Battlecry : Spawn 2 minions` |
| `#24` | 5 | 2 / 2 | `Divine Shield`, `Battlecry : Give +3/+3 to your divine shield minions` |
| `#38` | 5 | 1 / 6 | `At the start of your turn, deal 3 to the opponent's hero` |
| `#41` | 5 | 2 / 3 | `Battlecry : Destroy a random enemy minion` |
| `#45` | 5 | 7 / 6 | `Battlecry : Deal 3 HP to your hero` |
| `#46` | 5 | 3 / 2 | `Battlecry : Your opponent discards a random card` |
| `#49` | 5 | 3 / 4 | `At the start of your turn, spawn a 2/2 minion with taunt` |
| `#65` | 5 | 2 / 6 | `Taunt`, `Deathrattle : Destroy a random enemy minion` |
| `#76` | 5 | 6 / 7 | `Deathrattle : Restore 5 health to the opponent's hero` |
| `#89` | 5 | 6 / 5 | `Stealth` |
| `#100` | 5 | 5 / 2 | `Stealth`, `Battlecry : Confuse a random enemy minion` |
| `#104` | 5 | 4 / 4 | `Battlecry : Both players draw 2 cards` |

### Coût 6–7 MP
| ID | Coût | ATQ / PV | Mécaniques |
| :--- | :---: | :---: | :--- |
| `#25` | 6 | 6 / 3 | `Charge`, `Divine Shield` |
| `#26` | 6 | 5 / 6 | `Taunt` |
| `#39` | 6 | 6 / 6 | `Battlecry : Deal 1 damage to all other characters` |
| `#42` | 6 | 1 / 1 | `Battlecry : Gain +1/+1 for each card in your hand` |
| `#58` | 6 | 4 / 4 | `Battlecry : Increase attack of your minions by 2` |
| `#68` | 6 | 4 / 4 | `Taunt`, `Deathrattle : Deal 2 damage to all characters` |
| `#69` | 6 | 5 / 6 | `Deathrattle : Restore 5 HP to your hero` |
| `#70` | 6 | 3 / 2 | `Battlecry : Destroy all taunt minions` |
| `#72` | 6 | 3 / 3 | `Deathrattle : Spawn 2 2/3 minions` |
| `#86` | 6 | 7 / 7 | `Stealth` |
| `#94` | 6 | 3 / 3 | `Charge`, `Taunt`, `Deathrattle : Spawn a 3-1 charge and a 1-3 taunt minion` |
| `#102` | 6 | 1 / 2 | `Stealth`, `Battlecry : Give stealth to your left most minion` |
| `#28` | 7 | 5 / 5 | `Battlecry : Draw 2 cards` |
| `#35` | 7 | 3 / 6 | `Taunt`, `Battlecry : Set attack and health of all minions to 3` |
| `#43` | 7 | 1 / 1 | `Battlecry : Gain +1/+1 for each minion on the board` |
| `#53` | 7 | 2 / 2 | `Battlecry : Spawn 4 1/1 minions with charge` |
| `#57` | 7 | 5 / 5 | `Battlecry : Deal 6 to the opponent's hero` |
| `#62` | 7 | 5 / 5 | `After using your hero power, deal 2 damage to all enemies` |
| `#93` | 7 | 4 / 5 | `At the end of your turn, deal 1 damage to all enemies` |
| `#99` | 7 | 1 / 8 | `Taunt`, `Battlecry : Confuse a random enemy minion` |
| `#112` | 7 | 5 / 7 | `Taunt`, `Divine Shield` |

### Coût 8–10 MP
| ID | Coût | ATQ / PV | Mécaniques |
| :--- | :---: | :---: | :--- |
| `#29` | 8 | 8 / 8 | `Taunt` |
| `#47` | 8 | 1 / 1 | `Battlecry : Take control of a random enemy minion` |
| `#54` | 8 | 2 / 2 | `Battlecry : Destroy all enemy minions, -2 hero HP for each killed` |
| `#92` | 8 | 4 / 4 | `At the end of your turn, reduce the cost of your cards (in hand) by 1` |
| `#30` | 9 | 8 / 8 | `Charge` |
| `#31` | 9 | 3 / 12 | `Taunt` |
| `#98` | 9 | 5 / 1 | `Charge`, `Battlecry : Confuse a random enemy minion` |
| `#32` | 10 | 11 / 10 | *(Aucune)* |
| `#33` | 10 | 1 / 1 | `Battlecry : Destroy all minions` |
| `#64` | 10 | 7 / 7 | `Deathrattle : Spawn a 7/7 card with taunt` |
| `#103` | 10 | 2 / 2 | `Taunt`, `Battlecry : Restore 12 HP to your hero` |

---

## 6. Règles de Décision Clés pour une IA d'Analyse

1. **Vérifier d'abord la légalité** :
   - `PLAY` interdit si `board.length >= 7` ou `cost > mp`.
   - `ATTACK` interdit si `state !== "IDLE"` (`"SLEEP"`), `atk <= 0`, ou `Cannot attack` (`#81`), ou si la cible est `Stealth`, ou si un `Taunt` adverse non-`Stealth` bloque la cible.
   - `Draw` / `Add to hand` : attention à la limite de **8 cartes en main**.
2. **Détecter le Létal immédiat** :
   - Additionner les attaques des créatures prêtes (`state === "IDLE" && !Cannot attack`) + cartes `Charge` et invocateurs de `Charge` posables (`#53` jusqu'à `+4`, `#56` `+2`, `#66` `3` + `2` si sacrifié) dans la limite de `mp` et de `7 - board.length` + dégâts directs `Battlecry` (`#15` +2, `#57` +6, `#9` +1, `#20` +2, `#39` +1), `Deathrattle` sacrifiables (`#71` +2, `#68` +2) et `HERO_POWER` (`Warlock` +2, `Rogue` +2 `Charge`, `DemonHunter` +3 si board adverse vide, `Mage` jusqu'à 3 aléatoire, `Shaman` +2 en fin de tour, plus `#60`/`#61`/`#62`).
   - Tenir compte de `#70` (*Destroy all taunt minions*), `#78` (*Silence ALL minions*), `#47` (*Take control*) et `#97`/`#98`/`#99`/`#100` (*Confuse*, vol 1 tour) qui peuvent ouvrir un létal immédiat à travers des `Taunt` !
3. **Évaluer les combats avec `Divine Shield`** :
   - Une attaque contre un `Divine Shield` inflige **0 dégât aux PV** et consomme seulement le bouclier.
   - Un attaquant avec `Divine Shield` subit **0 dégât** sur son premier échange.
4. **Éviter les auto-pièges** :
   - Ne jamais jouer `#44`/`#45` (`-3 HP` au héros), `#39` (`-1 HP` au héros) ni `#54` (`-2 HP` par ennemi) — ni sacrifier `#68` (`-2 HP` à tous) — si cela tue votre héros.
   - Ne pas sacrifier `#74`/`#75`/`#76` juste avant d'essayer de finir le héros adverse (soigne l'adversaire de `+5 HP`).
   - Respecter l'ordre d'exécution : poser les buffs (`#18`, `#24`, `#34`, `#55`, `#58`, `#84`), les AoE (`#17`, `#39`), les destructeurs de `Taunt` (`#70`) ou les déclencheurs `Hero Power` (`#60`, `#61`, `#62`) **avant** d'attaquer ou d'activer le pouvoir du héros. Inversement, attaquer avant `#19` pour recycler un `Divine Shield` déjà consommé.
