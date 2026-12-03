import SpaceBackground from "../components/space-background";

export default function GameLayout({title, children}) {
    return  (
        <div className="relative h-screen overflow-hidden flex flex-col text-slate-100 font-['Rajdhani']">
            <SpaceBackground />
            <header className="relative z-10 bg-black/85 border-b border-[#FFE81F]/40 shadow-[0_2px_20px_rgba(255,232,31,0.12)] px-6 py-1.5 text-[#FFE81F] font-starwars text-xs md:text-sm text-center shrink-0">
                magix // {title}
            </header>
            <main className="relative z-10 flex-1 min-h-0 flex flex-col">
                {children}
            </main>
            <footer className="relative z-10 h-1 bg-gradient-to-r from-red-500/40 via-[#FFE81F]/40 to-cyan-400/40 shrink-0"></footer>
        </div>
    );
}