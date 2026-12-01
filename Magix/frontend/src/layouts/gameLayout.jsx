export default function GameLayout({title, patate, children, ...props}) {
    // console.log(props.color);
    return  <>
                <div className="sw-starfield min-h-screen flex flex-col text-slate-100 font-['Rajdhani']">
                    <header className="bg-black/85 border-b border-[#FFE81F]/40 shadow-[0_2px_20px_rgba(255,232,31,0.12)] px-6 py-3 text-[#FFE81F] font-starwars text-sm md:text-base text-center">
                        magix // {title}
                    </header>
                    <div className="flex flex-1">
                        <main className="flex-1">
                            {children}
                        </main>
                    </div>
                    <footer className="h-1.5 bg-gradient-to-r from-red-500/40 via-[#FFE81F]/40 to-cyan-400/40"></footer>

                </div>
            </>
}