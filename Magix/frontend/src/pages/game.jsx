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



  	return  <GameLayout title="Game" showMenu={false}>
        <div className="p-4 flex flex-col justify-between min-h-[85vh] text-white">
            <div className="flex justify-between items-center">
                <SiteLink href="/lobby">Retour au lobby</SiteLink>
                {message && <p className='font-bold text-yellow-300'>{message}</p>}
            </div>

            {gameState && message != "LAST_GAME_WON" && message != "LAST_GAME_LOST" ? (
                // si la partie est en cours
                <>
                    {/* ZONE ENNEMI */}
                    <div className="flex flex-col items-center gap-3 border-b border-white/20 pb-4">
                        <div 
                            onClick={() => {
                                if(selectedCardUid !== null && !oppHasTaunt){
                                    action("ATTACK", selectedCardUid, 0);
                                    setSelectedCardUid(null);
                                }
                            }}
                            className={
                                "flex gap-6 bg-slate-900/80 px-4 py-2 rounded-lg border-2 " +
                                (selectedCardUid !== null && !oppHasTaunt ? 
                                    "border-red-500 cursor-pointer hover:scale-105"
                                :
                                    "border-transparent")
                            }
                        >
                            {/* infos */}
                            <span>
                                Adversaire : <b>{gameState.opponent.username}</b> ({gameState.opponent.heroClass})
                            </span>
                            <span>hp : {gameState.opponent.hp}</span>
                            <span>mana : {gameState.opponent.mp}</span>
                            <span>handSize : {gameState.opponent.handSize}</span>
                        </div>

                        <div className="flex gap-4 min-h-44 items-center">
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
                    <div className="flex justify-center gap-4 min-h-44 items-center py-4">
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
                    
                    <div className="flex flex-col items-center gap-3 border-t border-white/20 pt-4">
                        <div className="flex gap-6 items-center bg-slate-900/80 px-4 py-2 rounded-lg">
                            {/* infos */}
                            <span>hp : {gameState.hp}</span>
                            <span>mp : {gameState.mp} / {gameState.maxMp}</span>
                            <span>turn time : {gameState.remainingTurnTime} seconds</span>
                            <span>{gameState.yourTurn ? "Ton tour" : "Tour adverse"}</span>

                            {/* hero power button */}
                            <Button
                                disabled={!gameState.yourTurn || gameState.heroPowerAlreadyUsed || gameState.mp < 2}
                                onClick={() => action("HERO_POWER")}    
                            >
                                Hero Power
                            </Button>

                            <Button
                                disabled={!gameState.yourTurn}
                                onClick={() => {
                                    setSelectedCardUid(null);
                                    action("END_TURN")
                                }}
                            >
                                Finir Le Tour
                            </Button>
                        </div>

                        <div className="flex gap-4 min-h-44 items-center">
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
                <div className="flex-1 flex items-center justify-center text-2xl font-bold">
                    {message}
                </div>
                
            )}
        </div>
    </GameLayout>
};
