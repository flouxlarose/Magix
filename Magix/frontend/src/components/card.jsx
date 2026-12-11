import { useEffect, useRef, useState } from "react";
import cloneCodyImg from "../assets/img/Clone-Cody.webp";
import darthMaulImg from "../assets/img/darth-maul.webp";
import grievousImg from "../assets/img/grievous.webp";
import bobaFettImg from "../assets/img/Boba-fett.webp";
import yodaImg from "../assets/img/Yoda.webp";
import obiwanImg from "../assets/img/obiwan.webp";
import anakinImg from "../assets/img/annakin-skywalker.webp";
import droidekaImg from "../assets/img/Droideka.webp";

export default function Card({card, onClick, isSelected = false, disabled = false, isDying = false, aiHint = null, aiHintTitle, className = ""}) {
    const cardRef = useRef(null);
    const isSleeping = card.state == "SLEEP";
    
    const mechanics = card.mechanics ?? [];
    const hasMechanic = (keyword) =>
        mechanics.some(mech => mech.toLowerCase().includes(keyword));
    
    const hasDivineShield = hasMechanic("divine shield") || hasMechanic("shield");
    const hasTaunt = hasMechanic("taunt");
    const hasStealth = hasMechanic("stealth");
    const hasCharge = hasMechanic("charge");
    const hasBattlecry = hasMechanic("battlecry");
    const hasDeathrattle = hasMechanic("deathrattle");
    const [hadStealth, setHadStealth] = useState(hasStealth);
    
    // Garde en mémoire si la carte avait Stealth pour conserver Darth Maul après son attaque
    if (hasStealth && !hadStealth) {
        setHadStealth(true);
    }

    let cardImage = cloneCodyImg;
    let imgFitClass = "object-cover object-top";

    if (hasDivineShield) {
        cardImage = droidekaImg;
        imgFitClass = "object-contain object-center p-1";
    } else if (hasTaunt && hasCharge) {
        cardImage = anakinImg;
    } else if (hasStealth || hadStealth) {
        cardImage = darthMaulImg;
        imgFitClass = "object-cover object-center";
    } else if (hasTaunt) {
        cardImage = bobaFettImg;
    } else if (hasCharge) {
        cardImage = grievousImg;
    } else if (hasBattlecry) {
        cardImage = yodaImg;
        imgFitClass = "object-cover object-center";
    } else if (hasDeathrattle) {
        cardImage = obiwanImg;
    }

    // Animation JS (Web Animations API) lorsque la carte est détruite sur le plateau
    useEffect(() => {
        if (!isDying || !cardRef.current) return;

        const anim = cardRef.current.animate(
            [
                { transform: "scale(1) rotate(0deg)", filter: "brightness(1)", opacity: 1, offset: 0 },
                { transform: "translateX(-6px) rotate(-4deg) scale(1.08)", filter: "brightness(2.8) contrast(1.4)", opacity: 1, offset: 0.18 },
                { transform: "translateX(6px) rotate(4deg) scale(1.05)", filter: "brightness(1.9) sepia(0.85) hue-rotate(-35deg)", opacity: 0.95, offset: 0.42 },
                { transform: "translateY(10px) scale(0.35) rotate(10deg)", filter: "brightness(2.2) blur(6px)", opacity: 0, offset: 1 },
            ],
            {
                duration: 680,
                easing: "cubic-bezier(0.22, 1, 0.36, 1)",
                fill: "forwards",
            }
        );

        return () => anim.cancel();
    }, [isDying]);

    return  (
        <div 
            ref={cardRef}
            onClick={isDying ? undefined : onClick}
            title={aiHint ? aiHintTitle : undefined}
            className={
                "relative overflow-hidden flex flex-col justify-between w-28 h-36 p-1.5 rounded-lg border-2 bg-gradient-to-b from-slate-900 via-slate-950 to-black text-slate-100 select-none transition-all duration-200 " +
                (isDying
                    ? "border-red-500 shadow-[0_0_28px_rgba(239,68,68,0.95)] pointer-events-none "
                    : isSelected
                        ? "border-[#FFE81F] shadow-[0_0_22px_rgba(255,232,31,0.8)] -translate-y-1.5 scale-105 "
                        : hasDivineShield
                            ? "border-sky-400 shadow-[0_0_20px_rgba(56,189,248,0.7)] "
                            : hasTaunt
                                ? "border-amber-500 shadow-[0_0_16px_rgba(245,158,11,0.55)] "
                                : "border-cyan-500/55 shadow-[0_0_12px_rgba(6,182,212,0.2)] ") +
                (hasStealth ? "opacity-80 border-dashed " : "") +
                (!isDying && !isSelected && aiHint === "source" ? "ai-hint-card " : "") +
                (!isDying && aiHint === "target" ? "ai-hint-target " : "") +
                (!isDying && disabled && aiHint !== "target"
                    ? "opacity-45 grayscale-[35%] cursor-not-allowed "
                    : !isDying && disabled
                        ? "opacity-75 cursor-not-allowed "
                        : !isDying
                            ? "cursor-pointer hover:-translate-y-1 hover:scale-105 hover:border-cyan-300 hover:shadow-[0_0_18px_rgba(34,211,238,0.55)] "
                            : "") +
                className
            }
        >
            {/* Effet d'entaille de sabre laser & explosion quand la carte meurt */}
            {isDying && (
                <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center">
                    <div className="absolute inset-0 bg-red-600/35 mix-blend-screen" />
                    <div className="w-44 h-1.5 bg-white rounded-full rotate-[-38deg] shadow-[0_0_14px_#fff,0_0_24px_#ef4444,0_0_36px_#f59e0b]" />
                </div>
            )}
            {/* illustration de la carte */}
            <img
                src={cardImage}
                alt="Card illustration"
                className={"absolute inset-0 w-full h-full pointer-events-none " + imgFitClass}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/55 pointer-events-none" />

            {/* haut de la carte */}
            <div className="relative z-10 flex justify-between items-center">
                {/* COST */}
                <span className="px-2 py-0.5 rounded-full bg-sky-950/95 border border-cyan-400 text-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.55)] text-[11px] font-starwars">
                    {card.cost}
                </span>
                {/* STATE */}
                {card.state && (
                    <span className={
                        "text-[8px] font-['Orbitron'] uppercase tracking-wider px-1 py-0.5 rounded border " +
                        (isSleeping
                            ? "bg-slate-900/90 text-slate-400 border-slate-600/60"
                            : "bg-emerald-950/85 text-emerald-300 border-emerald-400/60 shadow-[0_0_8px_rgba(52,211,153,0.4)]")
                    }>
                        {isSleeping ? "SLEEP" : "IDLE"}
                    </span>
                )}
            </div>

            {/* bas de la carte : mécaniques + attaque / vie */}
            <div className="relative z-10 mt-auto flex flex-col gap-1">
                {mechanics.length > 0 && (
                    <div className="flex flex-wrap gap-0.5 justify-center">
                        {/* MECHANICS */}
                        {mechanics.map((mech, index) => (
                            <span key={index} className="text-[8px] leading-tight text-center uppercase tracking-wider font-semibold px-1 py-0.5 bg-slate-950/85 text-cyan-200 border border-cyan-500/40 rounded">
                                {mech}
                            </span>
                        ))}
                    </div>
                )}

                <div className="flex justify-between items-center text-[11px] font-starwars">
                    {/* ATTACKS */}
                    <span className="px-1.5 py-0.5 rounded bg-amber-950/95 border border-[#FFE81F]/70 text-[#FFE81F] shadow-[0_0_8px_rgba(255,232,31,0.3)]">
                        {card.atk}
                    </span>
                    {/* HP */}
                    <span className={
                        "px-1.5 py-0.5 rounded bg-red-950/95 border border-red-500/70 shadow-[0_0_8px_rgba(239,68,68,0.35)] " +
                        (card.hp < card.baseHP ? "text-red-300" : card.hp > card.baseHP ? "text-emerald-300" : "text-red-100")
                    }>
                        {card.hp}
                    </span>
                </div>
            </div>
        </div>
    );
}