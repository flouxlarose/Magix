import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router';
import SiteLink from '../components/site-link';
import Card from '../components/card';
import GameLayout from '../layouts/gameLayout';
import Button from '../components/button';
import Chat from '../components/chat';
import { evaluateBestMove } from '../engine/moveEvaluator';
import maceWinduImg from '../assets/img/mac-windu.jpeg';
import darthSidiousImg from '../assets/img/darth-sidious.jpeg';

const cardHasMechanic = (card, keyword) =>
    (card.mechanics ?? []).some(mech => mech.toLowerCase().includes(keyword));

const mergeBoardWithDying = (liveCards, dyingCards) => {
    if (!dyingCards.length) return liveCards;
    const liveUids = new Set(liveCards.map(c => c.uid));
    const result = [...liveCards];

    dyingCards.forEach(dying => {
        if (!liveUids.has(dying.uid)) {
            const insertAt = Math.min(dying.prevIndex, result.length);
            result.splice(insertAt, 0, dying);
        }
    });
    return result;
};

export default function Game() {
    const [gameState, setGameState] = useState(null);
    const [message, setMessage] = useState("WAITING");
    const isGameActive = useRef(false);
    const inAction = useRef(false);
    const [selectedCardUid, setSelectedCardUid] = useState(null);
    // some prends tout les elem (ici de opponent.board donc les cartes de l'opp) et check la condition si 1 un vrai alors sort et retourne true sinon false
    const oppHasTaunt = gameState?.opponent.board.some(card => cardHasMechanic(card, "taunt") && !cardHasMechanic(card, "stealth"));
    const [key, setKey] = useState(null);
    const [showChat, setShowChat] = useState(false);
    const [assistantEnabled, setAssistantEnabled] = useState(() => {
        try {
            return localStorage.getItem("magix_ai_assist") !== "off";
        } catch {
            return true;
        }
    });

    const toggleAssistant = () => {
        setAssistantEnabled(prev => {
            const next = !prev;
            try {
                localStorage.setItem("magix_ai_assist", next ? "on" : "off");
            } catch {
                // Ignore storage errors (private browsing, etc.)
            }
            return next;
        });
    };

    const isGameOngoing = Boolean(gameState && message !== "LAST_GAME_WON" && message !== "LAST_GAME_LOST");

    const bestMove = useMemo(() => {
        if (!assistantEnabled || !isGameOngoing || !gameState?.yourTurn) {
            return null;
        }
        return evaluateBestMove(gameState);
    }, [assistantEnabled, isGameOngoing, gameState]);

    // Masque le halo cible si le joueur a volontairement sélectionné un autre attaquant
    const showTargetHint = Boolean(
        bestMove &&
        bestMove.targetId !== null &&
        (bestMove.type !== "ATTACK" || selectedCardUid === null || selectedCardUid === bestMove.sourceId)
    );
    const hintEnemyHero = showTargetHint && bestMove.targetId === 0;
    const hintHeroPower = Boolean(bestMove && bestMove.type === "HERO_POWER");
    const hintEndTurn = Boolean(bestMove && bestMove.type === "END_TURN");

    const [dyingPlayerCards, setDyingPlayerCards] = useState([]);
    const [dyingOpponentCards, setDyingOpponentCards] = useState([]);
    const prevBoardsRef = useRef({ player: [], opponent: [] });
    const deathTimeoutsRef = useRef([]);
    const navigate = useNavigate();

    const stateTimeout = useRef(null);

    const updateGameState = (nextState) => {
        const allNewUids = new Set([
            ...nextState.board.map(c => c.uid),
            ...nextState.opponent.board.map(c => c.uid),
        ]);

        const lostPlayer = [];
        prevBoardsRef.current.player.forEach((card, idx) => {
            if (!allNewUids.has(card.uid)) {
                lostPlayer.push({ ...card, hp: 0, isDying: true, prevIndex: idx });
            }
        });

        const lostOpponent = [];
        prevBoardsRef.current.opponent.forEach((card, idx) => {
            if (!allNewUids.has(card.uid)) {
                lostOpponent.push({ ...card, hp: 0, isDying: true, prevIndex: idx });
            }
        });

        if (lostPlayer.length > 0) {
            const lostUids = new Set(lostPlayer.map(c => c.uid));
            setDyingPlayerCards(prev => {
                const existing = new Set(prev.map(c => c.uid));
                return [...prev, ...lostPlayer.filter(c => !existing.has(c.uid))];
            });
            const timer = setTimeout(() => {
                setDyingPlayerCards(prev => prev.filter(c => !lostUids.has(c.uid)));
            }, 680);
            deathTimeoutsRef.current.push(timer);
        }

        if (lostOpponent.length > 0) {
            const lostUids = new Set(lostOpponent.map(c => c.uid));
            setDyingOpponentCards(prev => {
                const existing = new Set(prev.map(c => c.uid));
                return [...prev, ...lostOpponent.filter(c => !existing.has(c.uid))];
            });
            const timer = setTimeout(() => {
                setDyingOpponentCards(prev => prev.filter(c => !lostUids.has(c.uid)));
            }, 680);
            deathTimeoutsRef.current.push(timer);
        }

        prevBoardsRef.current = {
            player: nextState.board,
            opponent: nextState.opponent.board,
        };
        setSelectedCardUid(prev =>
            prev !== null && nextState.board.some(c => c.uid === prev && c.state === "IDLE" && c.atk > 0 && !cardHasMechanic(c, "cannot attack"))
                ? prev
                : null
        );
        setGameState(nextState);
    };
    const surrenderGame = () => {
        if(!isGameActive.current){
            // si la partie est pas en cours alors peux pas surrender
            return;
        }
        isGameActive.current = false;
        let formData = new FormData();
        formData.append("type", "SURRENDER")

        fetch("/api/game.php", {
            method: 'POST',
            body: formData,
            keepalive: true,        // s'assure que la requete s'envoie meme si il y a un rafraichissement de page (taille limite 64ko)
        })
    }
    
    useEffect(() => {
        let cancelled = false;
        const deathTimeouts = deathTimeoutsRef.current;

        fetch("/api/key.php")
            .then(response => response.json())
            .then(result => {
                if (cancelled) return;
                if(result === null){
                    navigate("/");
                    return;
                }
                setKey(result);
            })
            .catch(() => {
                if (!cancelled) setMessage("CONNECTION_ERROR");
            });
        
        const fetchState = () => {
        fetch("/api/gameState.php")
            .then(response => response.json())
            .then(response => {
                if (cancelled) return;
                if (response === "INVALID_KEY") {
                    isGameActive.current = false;
                    navigate("/");
                    return;
                }
                if (response === null || typeof response !== "object") {
                    setMessage(response);
                    if (response === "WAITING") {
                        stateTimeout.current = setTimeout(fetchState, 2000);
                    } else if (response === "LAST_GAME_LOST" || response === "LAST_GAME_WON") {
                        isGameActive.current = false;
                    } else if (response === "API_UNREACHABLE") {
                        stateTimeout.current = setTimeout(fetchState, 2500);
                    }
                } else {
                    isGameActive.current = true;
                    setMessage(previous => previous === "WAITING" || previous === "CONNECTION_ERROR" || previous === "API_UNREACHABLE" ? null : previous);
                    updateGameState(response);
                    if (!response.yourTurn) {
                        setSelectedCardUid(null);
                    }
                    stateTimeout.current = setTimeout(fetchState, 2000);
                }
            })
            .catch(() => {
                if (cancelled) return;
                setMessage("CONNECTION_ERROR");
                stateTimeout.current = setTimeout(fetchState, 2500);
            });
        };

        stateTimeout.current = setTimeout(fetchState, 1000);

        return () => {
            cancelled = true;
            if (stateTimeout.current) clearTimeout(stateTimeout.current);
            deathTimeouts.forEach(clearTimeout);
            surrenderGame();
        }
    }, [navigate]);

    const action = (type, uid = null, targetuid = null) => {
        if(inAction.current){
            // une action est deja en cours attendre reponse avant une autre
            return
        }

        inAction.current = true;
        let formData = new FormData();
        formData.append("type", type);
        if(uid !== null){
            formData.append("uid", uid);
        }
        if(targetuid !== null){
            formData.append("targetuid", targetuid);
        }
        fetch("/api/game.php", {
            method:'POST',
            body:formData,
        })
        .then(response => response.json())
        .then(response => {
            if (response === "INVALID_KEY") {
                isGameActive.current = false;
                navigate("/");
                return;
            }
            if(response !== null && typeof response == "object"){
                updateGameState(response);
                setMessage(null);
            }
            else {
                // alors une erreur
                setMessage(response);
                if(response === "LAST_GAME_WON" || response === "LAST_GAME_LOST"){
                    isGameActive.current = false;
                    if(stateTimeout.current) clearTimeout(stateTimeout.current);
                }
            }
            
        })
        .catch(() => {
            setMessage("NETWORK_ERROR");
        })
        .finally(() => { inAction.current = false; });
    }



  	return  <GameLayout title="Galactic Duel">
        <div className="relative flex-1 min-h-0 px-4 py-1.5 flex flex-col justify-between text-slate-100">
            {/* Navigation & Messages en coins supérieurs pour ne pas pousser la hauteur de la page */}
            <div className="absolute top-2 left-4 z-30 flex flex-col items-start gap-1.5">
                <SiteLink href="/lobby">Command Center</SiteLink>
                {gameState && message && message != "LAST_GAME_WON" && message != "LAST_GAME_LOST" && (
                    <p className="font-starwars text-[11px] text-[#FFE81F] bg-black/90 border border-[#FFE81F]/50 px-3 py-1 rounded shadow-[0_0_15px_rgba(255,232,31,0.35)]">
                        {String(message).replaceAll("_", " ")}
                    </p>
                )}
            </div>

            <div className="absolute top-2 right-4 z-30 flex items-center gap-2">
                <button
                    type="button"
                    onClick={toggleAssistant}
                    aria-label={assistantEnabled ? "Désactiver l'assistant discret" : "Activer l'assistant discret"}
                    title={assistantEnabled ? "Assistant discret : ON (cliquer pour masquer)" : "Assistant discret : OFF (cliquer pour activer)"}
                    className={
                        "w-6 h-6 rounded-full border flex items-center justify-center transition-all duration-200 cursor-pointer " +
                        (assistantEnabled
                            ? "bg-slate-950/70 border-purple-400/40 opacity-65 hover:opacity-100 hover:border-purple-300/70"
                            : "bg-slate-950/50 border-slate-700/50 opacity-40 hover:opacity-80")
                    }
                >
                    <span
                        className={
                            "w-2 h-2 rounded-full transition-all duration-200 " +
                            (assistantEnabled
                                ? "bg-[#c084fc]/85 shadow-[0_0_6px_rgba(168,85,247,0.65)]"
                                : "bg-slate-600")
                        }
                    />
                </button>
                <Button className="sw-btn-jedi" onClick={() => setShowChat(previous => !previous)}>
                    {showChat ? "Hide Chat" : "Show Chat"}
                </Button>
            </div>
            
            <div className={
                "fixed bottom-4 right-4 z-50 w-96 max-w-[92vw] transition-all duration-200 " +
                (showChat 
                    ? "opacity-100 translate-y-0 pointer-events-auto"
                    : "opacity-0 translate-y-4 pointer-events-none")
            }>
                <Chat userKey={key} height={280}/> 
            </div>

            {gameState && message != "LAST_GAME_WON" && message != "LAST_GAME_LOST" ? (
                // si la partie est en cours
                <>
                    {/* ZONE ENNEMI */}
                    <div className="flex-1 min-h-0 flex flex-col items-center gap-1.5 border-b border-red-500/30 pb-1.5">
                        {/* Photo de Darth Sidious AU-DESSUS des infos ennemies (zone cliquable pour attaquer le héros) */}
                        <div 
                            onClick={() => {
                                if (!gameState.yourTurn) {
                                    setMessage("WRONG TURN");
                                    return;
                                }
                                if (selectedCardUid === null) {
                                    setMessage("SELECT AN ALLY CARD FIRST");
                                    return;
                                }
                                action("ATTACK", selectedCardUid, 0);
                                setSelectedCardUid(null);
                            }}
                            className={
                                "shrink-0 flex flex-col items-center gap-1 transition-all duration-200 " +
                                (selectedCardUid !== null && !oppHasTaunt
                                    ? "cursor-pointer hover:scale-[1.03]"
                                    : "")
                            }
                        >
                            <img
                                src={darthSidiousImg}
                                alt="Darth Sidious"
                                title={hintEnemyHero ? bestMove.reason : undefined}
                                className={
                                    "w-24 h-12 rounded-lg object-cover object-center border-2 transition-all duration-200 " +
                                    (hintEnemyHero
                                        ? "ai-hint-target "
                                        : selectedCardUid !== null && !oppHasTaunt
                                            ? "border-red-400 shadow-[0_0_24px_rgba(239,68,68,0.95)]"
                                            : "border-red-500/80 shadow-[0_0_14px_rgba(239,68,68,0.55)]")
                                }
                            />
                            <div
                                className={
                                    "flex flex-wrap justify-center gap-3 items-center bg-gradient-to-r from-slate-950/95 via-red-950/50 to-slate-950/95 px-4 py-1 rounded-xl border-2 tracking-wide transition-all duration-200 " +
                                    (selectedCardUid !== null && !oppHasTaunt
                                        ? "border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.8)]"
                                        : "border-red-900/60 shadow-[0_0_12px_rgba(220,38,38,0.2)]")
                                }
                            >
                                {/* infos */}
                                <span className="text-red-200">
                                    <span className="font-starwars text-[11px] text-red-300">Sith : </span>
                                    <b className="font-['Orbitron'] text-xs text-red-400">{gameState.opponent.username}</b>
                                    <span className="font-['Orbitron'] text-[11px] text-red-300"> ({gameState.opponent.heroClass})</span>
                                </span>
                                <span className="px-2 py-0.5 rounded bg-red-950/90 border border-red-500/60 text-red-200 font-starwars text-[11px]">
                                    Shields : {gameState.opponent.hp}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-sky-950/90 border border-cyan-500/50 text-cyan-300 font-starwars text-[11px]">
                                    Force : {gameState.opponent.mp}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-600/60 text-slate-300 font-starwars text-[11px]">
                                    Cards : {gameState.opponent.handSize}
                                </span>
                            </div>
                        </div>

                        <div className="flex-1 min-h-0 flex flex-wrap justify-center gap-2.5 w-full max-w-5xl items-center px-4 py-1 rounded-xl bg-red-950/10 border border-red-500/15">
                            {/* board */}
                            {mergeBoardWithDying(gameState.opponent.board, dyingOpponentCards).map(card => (
                                <Card
                                    key={card.uid}
                                    card={card}
                                    isDying={Boolean(card.isDying)}
                                    aiHint={showTargetHint && bestMove.targetId === card.uid ? "target" : null}
                                    aiHintTitle={bestMove?.reason}
                                    disabled={selectedCardUid === null || cardHasMechanic(card, "stealth") || (oppHasTaunt && !cardHasMechanic(card, "taunt"))}
                                    onClick={() => {
                                        if(!gameState.yourTurn){
                                            setMessage("WRONG TURN");
                                            return;
                                        }
                                        if(selectedCardUid === null){
                                            setMessage("SELECT AN ALLY CARD FIRST");
                                            return;
                                        }
                                        action("ATTACK", selectedCardUid, card.uid);
                                        setSelectedCardUid(null);
                                    }}
                                />
                            ))}
                        </div>
                    </div>

                    {/* ZONE JOUEUR */}
                    <div className="flex-1 min-h-0 flex flex-wrap justify-center gap-2.5 w-full max-w-5xl mx-auto items-center px-4 py-1 my-1 rounded-xl bg-cyan-950/15 border border-cyan-400/20 shadow-[inset_0_0_25px_rgba(6,182,212,0.08)]">
                        {/* board */}
                        {mergeBoardWithDying(gameState.board, dyingPlayerCards).map(card => {
                            const cannotAttack = card.atk <= 0 || cardHasMechanic(card, "cannot attack");
                            return (
                            <Card
                                key={card.uid}
                                card={card}
                                isDying={Boolean(card.isDying)}
                                aiHint={bestMove?.type === "ATTACK" && bestMove.sourceId === card.uid ? "source" : null}
                                aiHintTitle={bestMove?.reason}
                                disabled={!gameState.yourTurn || card.state !== "IDLE" || cannotAttack}
                                isSelected={selectedCardUid === card.uid}
                                onClick={() => {
                                    if(!gameState.yourTurn){
                                        setMessage("WRONG TURN");
                                        return;
                                    }
                                    if(card.state !== "IDLE"){
                                        setMessage("CARD IS SLEEPING");
                                        return;
                                    }
                                    if(cannotAttack){
                                        setMessage("THIS CARD CANNOT ATTACK");
                                        return;
                                    }
                                    if(selectedCardUid !== card.uid){
                                        // changement de carte selectionner
                                        setSelectedCardUid(card.uid);
                                    }
                                    else if(selectedCardUid === card.uid){
                                        setSelectedCardUid(null);
                                    }
                                }}
                            />
                            );
                        })}
                    </div>
                    
                    <div className="shrink-0 flex flex-col items-center gap-1.5 border-t border-cyan-400/30 pt-1.5">
                        {/* Photo de Mace Windu AU-DESSUS des infos du joueur */}
                        <div className="flex flex-col items-center gap-1">
                            <img
                                src={maceWinduImg}
                                alt="Mace Windu"
                                className="w-24 h-12 rounded-lg object-cover object-center border-2 border-purple-400 shadow-[0_0_15px_rgba(192,132,252,0.8)]"
                            />
                            <div className="flex flex-wrap justify-center gap-3 items-center bg-gradient-to-r from-slate-950/95 via-cyan-950/45 to-slate-950/95 border border-cyan-500/40 shadow-[0_0_20px_rgba(6,182,212,0.2)] px-4 py-1.5 rounded-xl">
                                {/* infos */}
                                <span className="px-2 py-0.5 rounded bg-red-950/90 border border-red-500/60 text-red-200 font-starwars text-[11px]">
                                    Shields : {gameState.hp}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-sky-950/90 border border-cyan-400/60 text-cyan-300 font-starwars text-[11px] shadow-[0_0_8px_rgba(34,211,238,0.3)]">
                                    Force : {gameState.mp} / {gameState.maxMp}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-[#FFE81F]/40 text-[#FFE81F] font-starwars text-[11px]">
                                    Time remaining : {gameState.remainingTurnTime}s
                                </span>
                                <span className={
                                    "px-2.5 py-0.5 rounded font-starwars text-[11px] border " +
                                    (gameState.yourTurn
                                        ? "bg-emerald-950/85 text-emerald-300 border-emerald-400/70 shadow-[0_0_12px_rgba(52,211,153,0.45)]"
                                        : "bg-red-950/80 text-red-300 border-red-500/50")
                                }>
                                    {gameState.yourTurn ? "Your Turn" : "Enemy Turn"}
                                </span>

                                {/* hero power button */}
                                <Button
                                    className={"sw-btn-jedi !py-1 !px-3 !text-[11px] " + (hintHeroPower ? "ai-hint-btn" : "")}
                                    disabled={!gameState.yourTurn || gameState.heroPowerAlreadyUsed || gameState.mp < 2}
                                    title={hintHeroPower ? bestMove.reason : undefined}
                                    onClick={() => action("HERO_POWER")}    
                                >
                                    Force Power
                                </Button>

                                {/* end turn button */}
                                <Button
                                    className={"!py-1 !px-3 !text-[11px] " + (hintEndTurn ? "ai-hint-btn" : "")}
                                    disabled={!gameState.yourTurn}
                                    title={hintEndTurn ? bestMove.reason : undefined}
                                    onClick={() => {
                                        setSelectedCardUid(null);
                                        action("END_TURN")
                                    }}
                                >
                                    End Turn
                                </Button>

                                {/* surrender button */}
                                <Button
                                    className="sw-btn-sith !py-1 !px-3 !text-[11px]"
                                    onClick={() => {
                                        isGameActive.current = false;
                                        setSelectedCardUid(null);
                                        action("SURRENDER");
                                    }}
                                >
                                    Surrender
                                </Button>
                            </div>
                        </div>

                        <div className="flex justify-center gap-2 h-36 items-center max-w-full overflow-x-auto px-2">
                            {/* cartes en main */}
                            {gameState.hand.map(card => (
                                <Card
                                    key={card.uid}
                                    card={card}
                                    aiHint={bestMove?.type === "PLAY_CARD" && bestMove.sourceId === card.uid ? "source" : null}
                                    aiHintTitle={bestMove?.reason}
                                    disabled={!gameState.yourTurn || card.cost > gameState.mp || gameState.board.length >= 7}
                                    onClick={() => action("PLAY", card.uid)}
                                />
                            ))}
                        </div>
                    </div>
                </>
            ) : 
            (
                // message
                <div className="flex-1 flex items-center justify-center font-starwars text-3xl md:text-4xl text-[#FFE81F] drop-shadow-[0_0_22px_rgba(255,232,31,0.65)]">
                    {message ? String(message).replaceAll("_", " ") : ""}
                </div>
                
            )}
        </div>
    </GameLayout>
};
