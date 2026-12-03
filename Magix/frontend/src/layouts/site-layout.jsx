import SpaceBackground from "../components/space-background";
import KaminoBackground from "../components/kamino-background";

export default function SiteLayout({title, background = "space", children}) {
    return  <div className="relative min-h-screen flex flex-col text-slate-100 font-['Rajdhani']">
                {background === "kamino" ? <KaminoBackground /> : <SpaceBackground />}
                <header className="relative z-10 bg-black/85 border-b border-[#FFE81F]/40 shadow-[0_2px_20px_rgba(255,232,31,0.12)] px-6 py-3 text-[#FFE81F] font-starwars text-sm md:text-base text-center">
                    magix // {title}
                </header>
                <div className="relative z-10 flex flex-1">
                    <main className="flex-1 flex flex-col items-center justify-center p-4 md:p-6">
                        {children}
                    </main>
                </div>
                <footer className="relative z-10 h-1.5 bg-gradient-to-r from-transparent via-[#FFE81F]/30 to-transparent"></footer>
            </div>
}