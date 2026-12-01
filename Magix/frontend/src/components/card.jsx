export default function Card({card, onClick, isSelected = false, disabled = false, className = ""}) {
    const isSleeping = card.state == "SLEEP";
    const hasTaunt = card.mechanics.includes("taunt");
    const hasStealth = card.mechanics.includes("stealth");


    return  (
        <div 
            onClick={disabled ? undefined : onClick}
            className={
                "relative flex flex-col justify-between w-32 h-44 p-2.5 rounded-lg border-2 bg-gradient-to-b from-slate-900 via-slate-950 to-black text-slate-100 select-none transition-all duration-200 " +
                (isSelected
                    ? "border-[#FFE81F] shadow-[0_0_22px_rgba(255,232,31,0.8)] -translate-y-2 scale-105 "
                    : hasTaunt
                        ? "border-amber-500 shadow-[0_0_16px_rgba(245,158,11,0.5)] "
                        : "border-cyan-500/55 shadow-[0_0_12px_rgba(6,182,212,0.2)] ") +
                (hasStealth ? "opacity-75 border-dashed " : "") +
                (disabled
                    ? "opacity-45 grayscale-[35%] cursor-not-allowed "
                    : "cursor-pointer hover:-translate-y-1.5 hover:scale-105 hover:border-cyan-300 hover:shadow-[0_0_18px_rgba(34,211,238,0.55)] ") +
                className
            }
        >
            {/* haut de la carte */}
            <div className="flex justify-between items-center">
                {/* COST */}
                <span className="px-2.5 py-0.5 rounded-full bg-sky-950 border border-cyan-400 text-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.55)] text-xs font-starwars">
                    {card.cost}
                </span>
                {/* STATE */}
                {card.state && (
                    <span className={
                        "text-[9px] font-['Orbitron'] uppercase tracking-wider px-1.5 py-0.5 rounded border " +
                        (isSleeping
                            ? "bg-slate-900/90 text-slate-400 border-slate-600/60"
                            : "bg-emerald-950/80 text-emerald-300 border-emerald-400/60 shadow-[0_0_8px_rgba(52,211,153,0.4)]")
                    }>
                        {isSleeping ? "SLEEP" : "IDLE"}
                    </span>
                )}
            </div>

            {/* centre de la carte */}
            <div className="flex flex-wrap gap-1 justify-center my-1">
                {/* MECHANICS */}
                {card.mechanics.map((mech, index) => (
                    <span key={index} className="text-[10px] uppercase tracking-wider font-semibold px-1.5 py-0.5 bg-cyan-950/75 text-cyan-200 border border-cyan-500/40 rounded">
                        {mech}
                    </span>
                ))}
            </div>

            {/* bas de la carte */}
            <div className="flex justify-between items-center text-xs font-starwars">
                {/* ATTACKS */}
                <span className="px-2 py-0.5 rounded bg-amber-950/90 border border-[#FFE81F]/70 text-[#FFE81F] shadow-[0_0_8px_rgba(255,232,31,0.3)]">
                    {card.atk}
                </span>
                {/* HP */}
                <span className={
                    "px-2 py-0.5 rounded bg-red-950/90 border border-red-500/70 shadow-[0_0_8px_rgba(239,68,68,0.35)] " +
                    (card.hp < card.baseHP ? "text-red-300" : card.hp > card.baseHP ? "text-emerald-300" : "text-red-100")
                }>
                    {card.hp}
                </span>
            </div>
        </div>
    );
}