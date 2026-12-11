export default function Button({className = "", disabled = false, onClick, title, type, children}) {

    return  <button
                type={type}
                disabled={disabled}
                onClick={disabled ? undefined : onClick}
                title={title}
                className={
                    "border border-[#FFE81F]/75 bg-slate-950/90 text-[#FFE81F] font-starwars text-xs py-2 px-4 rounded transition-all duration-200 " +
                    (disabled
                        ? "btn-disabled opacity-35 cursor-not-allowed "
                        : "cursor-pointer hover:bg-[#FFE81F]/15 hover:border-[#FFE81F] hover:shadow-[0_0_16px_rgba(255,232,31,0.55)] hover:scale-105 active:scale-95 ") +
                    className
                }
            >
                {children}
            </button>
}