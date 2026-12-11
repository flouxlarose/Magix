import { useState , useEffect } from 'react';
import { useNavigate } from 'react-router';
import SiteLayout from '../layouts/site-layout';
import Button from '../components/button';
import Chat from '../components/chat';
import SiteLink from '../components/site-link';

export default function Lobby() {
    const [key, setKey] = useState(null);
    const [showDeck, setShowDeck] = useState(false);
    const [errorMessage, setErrorMessage] = useState(null);
    const [spectateTarget, setSpectateTarget] = useState(() => localStorage.getItem("magix_last_spectate") || "");
    const navigate = useNavigate();
    
    useEffect(() => {
        let cancelled = false;
        fetch("/api/key.php")
        .then(response => response.json())
        .then(result => {
            if (cancelled) return;
            if(result === null){
                navigate("/");
                return;
            }
            setKey(result);

            // s'assure que quand on arrive dans le lobby que si une game est en cours elle doit etre surrender
            let formData = new FormData();
            formData.append("type", "SURRENDER");

            fetch("/api/game.php", {
                method: 'POST',
                body: formData,
                keepalive: true,        // s'assure que la requete s'envoie meme si il y a un rafraichissement de page (taille limite 64ko)
            }).catch(() => {});
        })
        .catch(() => {
            if (!cancelled) setErrorMessage("HOLONET SERVER UNREACHABLE");
        });

        return () => {
            cancelled = true;
        };
    }, [navigate]);
    
    let urlDeck = "https://magix.apps-de-cours.com/server/deck/" + key;

    const handleSignOut = () => {       
        fetch("/api/sign-out.php", {
            method: 'POST',
        })
        .then(response => response.json())
        .then(result => {
            if (result === "SIGNED_OUT" || result === "INVALID_KEY") {
                setKey(null);
                navigate("/");
            }
            else {
                setErrorMessage("Unable to disconnect cleanly.");
            }
        })
        .catch(() => {
            setErrorMessage("HOLONET SERVER UNREACHABLE");
        });
    };

    const handleGame = (type) => {
        setErrorMessage(null);
        let formData = new FormData();
		formData.append("gameType", type);
        fetch("/api/joinGame.php", {
            method:'POST',
            body: formData,
        })
        .then(response => response.json())
        .then(result => {
            if (result === "INVALID_KEY") {
                setKey(null);
                navigate("/");
                return;
            }
            if(typeof result === "string" && result.startsWith("JOINED_")){
                navigate("/game");
            } else if (result) {
                setErrorMessage(String(result).replaceAll("_", " "));
            }
        })
        .catch(() => {
            setErrorMessage("HOLONET SERVER UNREACHABLE");
        });
    };

    const handleSpectate = (evt) => {
        evt.preventDefault();
        const cleaned = spectateTarget.trim();
        if (!cleaned) {
            setErrorMessage("ENTER A PILOT USERNAME TO SPECTATE");
            return;
        }
        setErrorMessage(null);
        localStorage.setItem("magix_last_spectate", cleaned);
        navigate(`/spectate?player=${encodeURIComponent(cleaned)}`);
    };



  	return  <SiteLayout title="Command Center">
        	{key ? (
                <div className="w-full max-w-4xl flex flex-col items-center justify-between gap-5">
                    {showDeck && (
                        <div
                            onClick={() => setShowDeck(false)}  // background si clique alors ferme la sous-page
                            style={{
                                position: "fixed",
                                inset: 0,
                                backgroundColor: "rgba(2, 4, 10, 0.82)",
                                backdropFilter: "blur(6px)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                zIndex: 50,
                            }}
                        >
                            <div
                                onClick={(e) => e.stopPropagation()}    // Empeche la fermeture de la sous page en empechant le click de se propager au parent
                                style={{
                                    position: "relative",
                                    width: "85vw",
                                    height: "80vh",
                                    borderRadius: "12px",
                                    overflow: "hidden",
                                    boxShadow: "0 0 35px rgba(34, 211, 238, 0.3), 0 10px 40px rgba(0, 0, 0, 0.85)",
                                    border: "1px solid rgba(34, 211, 238, 0.5)",
                                }}
                            >
                                <Button
                                    onClick={() => setShowDeck(false)}
                                    className="sw-btn-sith absolute top-3 right-6 z-10"
                                >
                                    x
                                </Button>
                                <iframe
                                    src={urlDeck}
                                    style={{
                                        width: "100%",
                                        height: "100%",
                                        border: "none",
                                        display: "block",
                                        backgroundColor: "rgba(4, 7, 15, 0.92)",
                                        padding: "10px 0px 10px 10px",
                                    }}
                                />
                            </div>
                        </div>
                    )}

                    {/* Barre utilitaire haut : Deck, Archives & Déconnexion séparés des modes de jeu */}
                    <div className="w-full flex flex-wrap justify-between items-center gap-4 px-6 py-3.5 rounded-xl bg-slate-950/80 border border-cyan-500/35 shadow-[0_0_20px_rgba(6,182,212,0.14)] backdrop-blur-md">
                        <div className="flex items-center gap-3">
                            <Button className="sw-btn-jedi" onClick={() => setShowDeck(true)}>Change Deck</Button>
                            <SiteLink href="/infos">Archives</SiteLink>
                        </div>
                        <span className="font-starwars text-xs text-cyan-300/80 hidden sm:inline">Holonet Comms</span>
                        <Button onClick={handleSignOut}>Disconnect</Button>
                    </div>

                    {/* Élément central principal : Terminal de Chat Holonet sans barres de défilement */}
                    <Chat userKey={key} height={360} />
                    
                    {errorMessage && (
                        <div className="w-full max-w-md bg-red-950/85 text-red-300 px-4 py-2.5 border border-red-500 rounded-lg text-center font-starwars text-xs shadow-[0_0_18px_rgba(239,68,68,0.45)]">
                            {errorMessage}
                        </div>
                    )}

                    {/* Console de lancement de combat + Spectate Holocam */}
                    <div className="w-full flex flex-wrap justify-between items-center gap-4 px-6 py-4 rounded-xl bg-slate-950/85 border border-[#FFE81F]/40 shadow-[0_0_25px_rgba(255,232,31,0.15)] backdrop-blur-md">
                        <div className="flex flex-wrap justify-center items-center gap-4">
                            <Button className="sw-btn-jedi text-sm px-7 py-2.5" onClick={() => handleGame("TRAINING")}>Training</Button>
                            <Button className="sw-btn-sith text-sm px-7 py-2.5" onClick={() => handleGame("PVP")}>Galactic Duel</Button>
                        </div>

                        <form onSubmit={handleSpectate} className="flex items-center gap-2">
                            <input
                                type="text"
                                value={spectateTarget}
                                onChange={evt => setSpectateTarget(evt.target.value)}
                                placeholder="Spectate pilot..."
                                className="w-40 sm:w-48 px-3 py-2 rounded bg-slate-900/90 border border-purple-500/45 text-slate-100 font-['Rajdhani'] text-sm focus:outline-none focus:border-purple-300 focus:shadow-[0_0_10px_rgba(168,85,247,0.4)] transition-all"
                            />
                            <Button
                                type="submit"
                                className="!border-purple-400/70 !text-purple-200 hover:!bg-purple-500/20 hover:!border-purple-300 hover:!shadow-[0_0_16px_rgba(168,85,247,0.5)] text-xs px-4 py-2.5"
                            >
                                Spectate
                            </Button>
                        </form>
                    </div>
                
                </div>
                
            ) :
            (
                <p className="font-starwars text-sm text-red-400 bg-red-950/70 border border-red-500/50 px-6 py-3 rounded-lg shadow-[0_0_20px_rgba(239,68,68,0.3)]">
                    Imperial Blockade - Access Unauthorized
                </p>
            )}

          	</SiteLayout>
}
