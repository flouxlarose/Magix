import { useState , useEffect, useRef } from 'react';
import SiteLink from '../components/site-link';
import Card from '../components/card';
import GameLayout from '../layouts/gameLayout';
import Button from '../components/button';

export default function Game() {
    const [gameState, setGameState] = useState(null);
    const [message, setMessage] = useState("WAITING");
    const isGameActive = useRef(false);
    const inAction = useRef(false);
    const [selectedCardUid, setSelectedCardUid] = useState(null);
    // some prends tout les elem (ici de opponent.board donc les cartes de l'opp) et check la condition si 1 un vrai alors sort et retourne true sinon false
    const oppHasTaunt = gameState?.opponent.board.some(card => card.mechanics.includes("taunt") && !card.mechanics.includes("stealth"));

    const stateTimeout = useRef(null);

    const fetchState = () => {
        fetch("/api/gameState.php")
            .then(response => response.json())
            .then(response => {
                if(response === null || typeof response !== "object"){  // sans response === null si api renvoie null alors rentre dans le else
                    // si c'est un message comme waiting, last_game_won ou last_game_lost
                    setMessage(response);
                    if(response == "WAITING"){
                        stateTimeout.current = setTimeout(fetchState, 2000);
                    }
                    else if (response == "LAST_GAME_LOST" || response == "LAST_GAME_WON"){
                        isGameActive.current = false
                    }
                } 
                else {
                    // alors object json returned
                    isGameActive.current = true;
                    setMessage(previous => previous === "WAITING" ? null : previous);   // laisse les messages d'erreur jusqu'a prochaine action reussi
                    setGameState(response);
                    // s'assure qu'il y a plus de card selected
                    if(!response.yourTurn){
                        setSelectedCardUid(null);
                    }
                    stateTimeout.current = setTimeout(fetchState, 2000);
                }
            console.log(response) // <-- État du jeu, ou message comme : LAST_GAME_WON
            });
    }

    useEffect(() => {
        stateTimeout.current = setTimeout(fetchState, 1000);

        return () => {
            if (stateTimeout.current) clearTimeout(stateTimeout.current);
            surrenderGame();
        }
    }, []);
    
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
            if(response !== null && typeof response == "object"){
                setGameState(response);
                setMessage(null);
            }
            else {
                // alors une erreur
                setMessage(response);
            }
            
        })
        .finally(() => { inAction.current = false; });
    }



  	return  <GameLayout title="Galactic Duel">
        <div className="p-4 flex flex-col justify-between min-h-[88vh] text-slate-100">
            <div className="flex justify-between items-center mb-2">
                <SiteLink href="/lobby">Command Center</SiteLink>
                {message && (
                    <p className="font-starwars text-xs md:text-sm text-[#FFE81F] bg-black/80 border border-[#FFE81F]/50 px-4 py-1.5 rounded shadow-[0_0_15px_rgba(255,232,31,0.35)]">
                        {message.replaceAll("_", " ")}
                    </p>
                )}
            </div>

            {gameState && message != "LAST_GAME_WON" && message != "LAST_GAME_LOST" ? (
                // si la partie est en cours
                <>
                    {/* ZONE ENNEMI */}
                    <div className="flex flex-col items-center gap-3 border-b border-red-500/30 pb-4">
                        <div 
                            onClick={() => {
                                if(selectedCardUid !== null && !oppHasTaunt){
                                    action("ATTACK", selectedCardUid, 0);
                                    setSelectedCardUid(null);
                                }
                            }}
                            className={
                                "flex flex-wrap justify-center gap-6 items-center bg-gradient-to-r from-slate-950/95 via-red-950/50 to-slate-950/95 px-6 py-2.5 rounded-xl border-2 transition-all duration-200 tracking-wide " +
                                (selectedCardUid !== null && !oppHasTaunt ? 
                                    "border-red-500 shadow-[0_0_24px_rgba(239,68,68,0.85)] cursor-pointer hover:scale-105"
                                :
                                    "border-red-900/60 shadow-[0_0_15px_rgba(220,38,38,0.2)]")
                            }
                        >
                            {/* infos */}
                            <span className="text-red-200">
                                <span className="font-starwars text-xs text-red-300">Sith Rival : </span>
                                <b className="font-['Orbitron'] text-sm text-red-400">{gameState.opponent.username}</b>
                                <span className="font-['Orbitron'] text-xs text-red-300"> ({gameState.opponent.heroClass})</span>
                            </span>
                            <span className="px-2.5 py-0.5 rounded bg-red-950/90 border border-red-500/60 text-red-200 font-starwars text-xs">
                                Shields : {gameState.opponent.hp}
                            </span>
                            <span className="px-2.5 py-0.5 rounded bg-sky-950/90 border border-cyan-500/50 text-cyan-300 font-starwars text-xs">
                                Force : {gameState.opponent.mp}
                            </span>
                            <span className="px-2.5 py-0.5 rounded bg-slate-900/90 border border-slate-600/60 text-slate-300 font-starwars text-xs">
                                Holocards : {gameState.opponent.handSize}
                            </span>
                        </div>

                        <div className="flex flex-wrap justify-center gap-4 min-h-48 w-full max-w-5xl items-center px-6 py-2 rounded-xl bg-red-950/10 border border-red-500/15">
                            {/* board */}
                            {gameState.opponent.board.map(card => (
                                <Card
                                    key={card.uid}
                                    card={card}
                                    disabled={selectedCardUid === null || card.mechanics.includes("stealth") || (oppHasTaunt && !card.mechanics.includes("taunt"))}
                                    onClick={() => {
                                        action("ATTACK", selectedCardUid, card.uid);
                                        setSelectedCardUid(null);
                                    }}
                                />
                            ))}
                        </div>
                    </div>

                    {/* ZONE JOUEUR */}
                    <div className="flex flex-wrap justify-center gap-4 min-h-48 w-full max-w-5xl mx-auto items-center px-6 py-3 my-2 rounded-xl bg-cyan-950/15 border border-cyan-400/20 shadow-[inset_0_0_25px_rgba(6,182,212,0.08)]">
                        {/* board */}
                        {gameState.board.map(card => (
                            <Card
                                key={card.uid}
                                card={card}
                                disabled={!gameState.yourTurn || card.state !== "IDLE"}
                                isSelected={selectedCardUid === card.uid}
                                onClick={() => {
                                    if(selectedCardUid !== card.uid){
                                        // changement de carte selectionner
                                        setSelectedCardUid(card.uid);
                                    }
                                    else if(selectedCardUid === card.uid){
                                        setSelectedCardUid(null);
                                    }
                                }}
                            />
                        ))}
                    </div>
                    
                    <div className="flex flex-col items-center gap-3 border-t border-cyan-400/30 pt-4">
                        <div className="flex flex-wrap justify-center gap-4 items-center bg-gradient-to-r from-slate-950/95 via-cyan-950/45 to-slate-950/95 border border-cyan-500/40 shadow-[0_0_20px_rgba(6,182,212,0.2)] px-6 py-2.5 rounded-xl">
                            {/* infos */}
                            <span className="px-2.5 py-1 rounded bg-red-950/90 border border-red-500/60 text-red-200 font-starwars text-xs">
                                Shields : {gameState.hp}
                            </span>
                            <span className="px-2.5 py-1 rounded bg-sky-950/90 border border-cyan-400/60 text-cyan-300 font-starwars text-xs shadow-[0_0_8px_rgba(34,211,238,0.3)]">
                                Force : {gameState.mp} / {gameState.maxMp}
                            </span>
                            <span className="px-2.5 py-1 rounded bg-slate-900/90 border border-[#FFE81F]/40 text-[#FFE81F] font-starwars text-xs">
                                Hyperdrive : {gameState.remainingTurnTime}s
                            </span>
                            <span className={
                                "px-3 py-1 rounded font-starwars text-xs border " +
                                (gameState.yourTurn
                                    ? "bg-emerald-950/85 text-emerald-300 border-emerald-400/70 shadow-[0_0_12px_rgba(52,211,153,0.45)]"
                                    : "bg-red-950/80 text-red-300 border-red-500/50")
                            }>
                                {gameState.yourTurn ? "Your Turn" : "Enemy Turn"}
                            </span>

                            {/* hero power button */}
                            <Button
                                className="sw-btn-jedi"
                                disabled={!gameState.yourTurn || gameState.heroPowerAlreadyUsed || gameState.mp < 2}
                                onClick={() => action("HERO_POWER")}    
                            >
                                Force Power
                            </Button>

                            {/* end turn button */}
                            <Button
                                disabled={!gameState.yourTurn}
                                onClick={() => {
                                    setSelectedCardUid(null);
                                    action("END_TURN")
                                }}
                            >
                                End Turn
                            </Button>

                            {/* surrender button */}
                            <Button
                                className="sw-btn-sith"
                                onClick={() => {
                                    isGameActive.current = false;
                                    setSelectedCardUid(null);
                                    action("SURRENDER");
                                }}
                            >
                                Surrender
                            </Button>
                        </div>

                        <div className="flex flex-wrap justify-center gap-4 min-h-48 items-center pt-1">
                            {/* cartes en main */}
                            {gameState.hand.map(card => (
                                <Card
                                    key={card.uid}
                                    card={card}
                                    disabled={!gameState.yourTurn || card.cost > gameState.mp}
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
                    {message?.replaceAll("_", " ")}
                </div>
                
            )}
        </div>
    </GameLayout>
};
