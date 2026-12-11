import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import SiteLink from '../components/site-link';
import Card from '../components/card';
import GameLayout from '../layouts/gameLayout';
import Button from '../components/button';
import Chat from '../components/chat';
import maceWinduImg from '../assets/img/mac-windu.jpeg';
import darthSidiousImg from '../assets/img/darth-sidious.jpeg';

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

export default function Spectate() {
    const [searchParams, setSearchParams] = useSearchParams();
    const initialTarget = (searchParams.get("player") || localStorage.getItem("magix_last_spectate") || "").trim();

    const [targetPlayer, setTargetPlayer] = useState(initialTarget);
    const [inputPlayer, setInputPlayer] = useState(initialTarget);
    const [pollSession, setPollSession] = useState(0);

    const [key, setKey] = useState(null);
    const [showChat, setShowChat] = useState(false);
    const [gameState, setGameState] = useState(null);
    const [statusMessage, setStatusMessage] = useState(initialTarget ? "CONNECTING" : "SELECT_PLAYER");

    const [dyingPlayerCards, setDyingPlayerCards] = useState([]);
    const [dyingOpponentCards, setDyingOpponentCards] = useState([]);
    const prevBoardsRef = useRef({ player: [], opponent: [] });
    const deathTimeoutsRef = useRef([]);
    const pollTimeoutRef = useRef(null);
    const navigate = useNavigate();

    const updateGameState = (nextState) => {
        const nextBoard = nextState.board ?? [];
        const nextOppBoard = nextState.opponent?.board ?? [];

        const allNewUids = new Set([
            ...nextBoard.map(c => c.uid),
            ...nextOppBoard.map(c => c.uid),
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
            player: nextBoard,
            opponent: nextOppBoard,
        };
        setGameState(nextState);
    };

    // Auth check on mount
    useEffect(() => {
        let cancelled = false;
        fetch("/api/key.php")
            .then(response => response.json())
            .then(result => {
                if (cancelled) return;
                if (result === null) {
                    navigate("/");
                    return;
                }
                setKey(result);
            })
            .catch(() => {
                if (!cancelled) setStatusMessage("CONNECTION_ERROR");
            });

        return () => {
            cancelled = true;
        };
    }, [navigate]);

    // Observe polling loop (strict 2s delay after previous response, read-only, never calls SURRENDER)
    useEffect(() => {
        if (!key || !targetPlayer) return;

        let cancelled = false;
        const deathTimeouts = deathTimeoutsRef.current;

        const fetchObserve = () => {
            const formData = new FormData();
            formData.append("username", targetPlayer);

            fetch("/api/observe.php", {
                method: "POST",
                body: formData,
            })
                .then(response => response.json())
                .then(response => {
                    if (cancelled) return;

                    if (response === "INVALID_KEY") {
                        navigate("/");
                        return;
                    }

                    if (response === null || typeof response !== "object") {
                        setStatusMessage(response || "NOT_IN_GAME");
                        if (response === "WAITING") {
                            pollTimeoutRef.current = setTimeout(fetchObserve, 2000);
                        } else if (response === "API_UNREACHABLE") {
                            pollTimeoutRef.current = setTimeout(fetchObserve, 2500);
                        }
                        // NOT_IN_GAME / LAST_GAME_WON / LAST_GAME_LOST stop polling until user retries or switches
                    } else {
                        setStatusMessage(null);
                        updateGameState(response);
                        pollTimeoutRef.current = setTimeout(fetchObserve, 2000);
                    }
                })
                .catch(() => {
                    if (cancelled) return;
                    setStatusMessage("CONNECTION_ERROR");
                    pollTimeoutRef.current = setTimeout(fetchObserve, 2500);
                });
        };

        pollTimeoutRef.current = setTimeout(fetchObserve, 300);

        return () => {
            cancelled = true;
            if (pollTimeoutRef.current) clearTimeout(pollTimeoutRef.current);
            deathTimeouts.forEach(clearTimeout);
        };
    }, [key, targetPlayer, pollSession, navigate]);

    const handleSwitchPlayer = (evt) => {
        evt.preventDefault();
        const cleaned = inputPlayer.trim();
        if (!cleaned) return;

        localStorage.setItem("magix_last_spectate", cleaned);
        setSearchParams({ player: cleaned });
        prevBoardsRef.current = { player: [], opponent: [] };
        setDyingPlayerCards([]);
        setDyingOpponentCards([]);
        setGameState(null);
        setStatusMessage("CONNECTING");
        setTargetPlayer(cleaned);
        setPollSession(prev => prev + 1);
    };

    const handleRetry = () => {
        if (!targetPlayer) return;
        setStatusMessage("CONNECTING");
        setPollSession(prev => prev + 1);
    };

    const isMatchLive = Boolean(
        gameState &&
        statusMessage !== "LAST_GAME_WON" &&
        statusMessage !== "LAST_GAME_LOST" &&
        statusMessage !== "NOT_IN_GAME"
    );

    const statusHeadline = (() => {
        if (!targetPlayer) return "Enter a pilot username to open Holocam feed";
        if (statusMessage === "CONNECTING") return `Linking Holocam to ${targetPlayer}...`;
        if (statusMessage === "WAITING") return `${targetPlayer} is waiting for an opponent...`;
        if (statusMessage === "NOT_IN_GAME") return `${targetPlayer} is not currently in a duel`;
        if (statusMessage === "LAST_GAME_WON") return `${targetPlayer} won the last battle`;
        if (statusMessage === "LAST_GAME_LOST") return `${targetPlayer} lost the last battle`;
        return statusMessage ? String(statusMessage).replaceAll("_", " ") : "";
    })();

    return (
        <GameLayout title="Holocam Spectate">
            <div className="relative flex-1 min-h-0 px-4 py-1.5 flex flex-col justify-between text-slate-100">
                {/* Barre supérieure gauche : retour Lobby + changement de joueur observé */}
                <div className="absolute top-2 left-4 z-30 flex flex-wrap items-center gap-2">
                    <SiteLink href="/lobby">Command Center</SiteLink>
                    <form onSubmit={handleSwitchPlayer} className="flex items-center gap-1.5">
                        <input
                            type="text"
                            value={inputPlayer}
                            onChange={evt => setInputPlayer(evt.target.value)}
                            placeholder="Pilot username..."
                            className="w-36 sm:w-44 px-2.5 py-1 rounded bg-slate-950/90 border border-cyan-500/45 text-slate-100 font-['Rajdhani'] text-xs focus:outline-none focus:border-[#FFE81F] transition-all"
                        />
                        <Button type="submit" className="sw-btn-jedi !py-1 !px-2.5 !text-[10px]">
                            Watch
                        </Button>
                    </form>
                    <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-purple-950/70 border border-purple-400/45 text-purple-200 font-starwars text-[10px]">
                        <span className="w-1.5 h-1.5 rounded-full bg-purple-400 animate-pulse" />
                        Live Feed
                    </span>
                </div>

                {/* Barre supérieure droite : Chat */}
                <div className="absolute top-2 right-4 z-30 flex items-center gap-2">
                    <Button className="sw-btn-jedi" onClick={() => setShowChat(previous => !previous)}>
                        {showChat ? "Hide Chat" : "Show Chat"}
                    </Button>
                </div>

                <div
                    className={
                        "fixed bottom-4 right-4 z-50 w-96 max-w-[92vw] transition-all duration-200 " +
                        (showChat
                            ? "opacity-100 translate-y-0 pointer-events-auto"
                            : "opacity-0 translate-y-4 pointer-events-none")
                    }
                >
                    <Chat userKey={key} height={280} />
                </div>

                {isMatchLive ? (
                    <>
                        {/* ZONE ADVERSAIRE DU JOUEUR OBSERVÉ */}
                        <div className="flex-1 min-h-0 flex flex-col items-center gap-1.5 border-b border-red-500/30 pb-1.5">
                            <div className="shrink-0 flex flex-col items-center gap-1">
                                <img
                                    src={darthSidiousImg}
                                    alt="Opponent"
                                    className="w-24 h-12 rounded-lg object-cover object-center border-2 border-red-500/80 shadow-[0_0_14px_rgba(239,68,68,0.55)]"
                                />
                                <div className="flex flex-wrap justify-center gap-3 items-center bg-gradient-to-r from-slate-950/95 via-red-950/50 to-slate-950/95 px-4 py-1 rounded-xl border-2 border-red-900/60 shadow-[0_0_12px_rgba(220,38,38,0.2)] tracking-wide">
                                    <span className="text-red-200">
                                        <span className="font-starwars text-[11px] text-red-300">Opponent : </span>
                                        <b className="font-['Orbitron'] text-xs text-red-400">{gameState.opponent?.username}</b>
                                        <span className="font-['Orbitron'] text-[11px] text-red-300"> ({gameState.opponent?.heroClass})</span>
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-red-950/90 border border-red-500/60 text-red-200 font-starwars text-[11px]">
                                        Shields : {gameState.opponent?.hp}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-sky-950/90 border border-cyan-500/50 text-cyan-300 font-starwars text-[11px]">
                                        Force : {gameState.opponent?.mp}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-600/60 text-slate-300 font-starwars text-[11px]">
                                        Hand : {gameState.opponent?.handSize}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-600/60 text-slate-400 font-starwars text-[11px]">
                                        Deck : {gameState.opponent?.remainingCardsCount}
                                    </span>
                                </div>
                            </div>

                            <div className="flex-1 min-h-0 flex flex-wrap justify-center gap-2.5 w-full max-w-5xl items-center px-4 py-1 rounded-xl bg-red-950/10 border border-red-500/15">
                                {mergeBoardWithDying(gameState.opponent?.board ?? [], dyingOpponentCards).map(card => (
                                    <Card
                                        key={card.uid}
                                        card={card}
                                        isDying={Boolean(card.isDying)}
                                        className="pointer-events-none"
                                    />
                                ))}
                            </div>
                        </div>

                        {/* PLATEAU DU JOUEUR OBSERVÉ */}
                        <div className="flex-1 min-h-0 flex flex-wrap justify-center gap-2.5 w-full max-w-5xl mx-auto items-center px-4 py-1 my-1 rounded-xl bg-cyan-950/15 border border-cyan-400/20 shadow-[inset_0_0_25px_rgba(6,182,212,0.08)]">
                            {mergeBoardWithDying(gameState.board ?? [], dyingPlayerCards).map(card => (
                                <Card
                                    key={card.uid}
                                    card={card}
                                    isDying={Boolean(card.isDying)}
                                    className="pointer-events-none"
                                />
                            ))}
                        </div>

                        {/* INFOS & MAIN DU JOUEUR OBSERVÉ */}
                        <div className="shrink-0 flex flex-col items-center gap-1.5 border-t border-cyan-400/30 pt-1.5">
                            <div className="flex flex-col items-center gap-1">
                                <img
                                    src={maceWinduImg}
                                    alt={targetPlayer}
                                    className="w-24 h-12 rounded-lg object-cover object-center border-2 border-purple-400 shadow-[0_0_15px_rgba(192,132,252,0.8)]"
                                />
                                <div className="flex flex-wrap justify-center gap-3 items-center bg-gradient-to-r from-slate-950/95 via-cyan-950/45 to-slate-950/95 border border-cyan-500/40 shadow-[0_0_20px_rgba(6,182,212,0.2)] px-4 py-1.5 rounded-xl">
                                    <span className="text-cyan-200">
                                        <span className="font-starwars text-[11px] text-purple-300">Pilot : </span>
                                        <b className="font-['Orbitron'] text-xs text-cyan-300">{targetPlayer}</b>
                                        {gameState.heroClass && (
                                            <span className="font-['Orbitron'] text-[11px] text-cyan-200/80"> ({gameState.heroClass})</span>
                                        )}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-red-950/90 border border-red-500/60 text-red-200 font-starwars text-[11px]">
                                        Shields : {gameState.hp}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-sky-950/90 border border-cyan-400/60 text-cyan-300 font-starwars text-[11px]">
                                        Force : {gameState.mp} / {gameState.maxMp}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-slate-600/60 text-slate-300 font-starwars text-[11px]">
                                        Deck : {gameState.remainingCardsCount}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-[#FFE81F]/40 text-[#FFE81F] font-starwars text-[11px]">
                                        Time : {gameState.remainingTurnTime}s
                                    </span>
                                    <span
                                        className={
                                            "px-2.5 py-0.5 rounded font-starwars text-[11px] border " +
                                            (gameState.yourTurn
                                                ? "bg-emerald-950/85 text-emerald-300 border-emerald-400/70"
                                                : "bg-red-950/80 text-red-300 border-red-500/50")
                                        }
                                    >
                                        {gameState.yourTurn ? `${targetPlayer}'s Turn` : "Opponent Turn"}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-slate-900/90 border border-cyan-500/35 text-cyan-200/80 font-['Orbitron'] text-[10px]">
                                        HP: {gameState.heroPowerAlreadyUsed ? "USED" : "READY"}
                                    </span>
                                </div>
                            </div>

                            {Array.isArray(gameState.hand) && gameState.hand.length > 0 && (
                                <div className="flex justify-center gap-2 h-36 items-center max-w-full overflow-x-auto px-2">
                                    {gameState.hand.map(card => (
                                        <Card
                                            key={card.uid}
                                            card={card}
                                            className="pointer-events-none"
                                        />
                                    ))}
                                </div>
                            )}
                        </div>
                    </>
                ) : (
                    <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center px-4">
                        <div className="font-starwars text-2xl md:text-3xl text-[#FFE81F] drop-shadow-[0_0_22px_rgba(255,232,31,0.65)]">
                            {statusHeadline}
                        </div>
                        {targetPlayer && statusMessage !== "CONNECTING" && statusMessage !== "WAITING" && (
                            <Button className="sw-btn-jedi" onClick={handleRetry}>
                                Retry Holocam Feed
                            </Button>
                        )}
                    </div>
                )}
            </div>
        </GameLayout>
    );
}
