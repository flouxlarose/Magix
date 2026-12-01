import { NavLink } from "react-router";

export default function SiteLink({href, children}) {

    return  <NavLink
                className="inline-block font-starwars text-xs text-cyan-300 px-3.5 py-1.5 rounded border border-cyan-400/45 bg-slate-950/80 shadow-[0_0_10px_rgba(34,211,238,0.18)] hover:bg-cyan-500/20 hover:border-cyan-300 hover:text-white hover:shadow-[0_0_16px_rgba(34,211,238,0.6)] transition-all duration-200"
                to={href}
            >
                {children}
            </NavLink>
}