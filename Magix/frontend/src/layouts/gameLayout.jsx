import SiteLink from "../components/site-link";

export default function GameLayout({title, showMenu = true, patate, children, ...props}) {
    // console.log(props.color);
    return  <>
                <div className="min-h-screen flex flex-col">
                    <header>ShopCVM - {title}</header>
                    <div className="flex flex-1 bg-indigo-900/50 text-lime-800">
                        {
                            showMenu ?
                                <nav className="w-40">
                                    <ul>
                                        <li>
                                            <SiteLink href="/">Accueil</SiteLink>
                                        </li>
                                    </ul>
                                </nav>
                            :
                                null
                        }
                        <main className="flex-1">
                            {children}
                        </main>
                    </div>
                    <footer></footer>

                </div>
            </>
}