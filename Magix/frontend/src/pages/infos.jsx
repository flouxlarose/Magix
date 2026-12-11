import { useState, useEffect, useCallback } from 'react';
import SiteLayout from '../layouts/site-layout';
import Button from '../components/button';
import SiteLink from '../components/site-link';

const CARD_MECHANICS = [
	{
		name: "Charge",
		accent: "border-cyan-400/60 text-cyan-300 bg-cyan-950/50",
		description: "Can attack immediately when deployed onto the battlefield instead of waiting a turn.",
	},
	{
		name: "Taunt",
		accent: "border-amber-500/70 text-amber-300 bg-amber-950/50",
		description: "Forces enemy units to target this card before attacking your hero or other units.",
	},
	{
		name: "Stealth",
		accent: "border-slate-400/60 text-slate-200 bg-slate-900/70 border-dashed",
		description: "Cannot be targeted by enemy attacks until this unit performs its first strike.",
	},
	{
		name: "Battlecry",
		accent: "border-emerald-400/60 text-emerald-300 bg-emerald-950/50",
		description: "Triggers a special Force effect the moment the card is played onto the board.",
	},
	{
		name: "Deathrattle",
		accent: "border-purple-400/60 text-purple-300 bg-purple-950/50",
		description: "Triggers a lasting effect when the unit is destroyed and removed from the board.",
	},
	{
		name: "Divine Shield",
		accent: "border-sky-400/60 text-sky-300 bg-sky-950/50",
		description: "Absorbs the first source of damage completely (damage becomes 0 and the shield breaks).",
	},
	{
		name: "Confused",
		accent: "border-red-500/60 text-red-300 bg-red-950/50",
		description: "A unit temporarily stolen from the opponent for a single turn.",
	},
	{
		name: "Cannot Attack",
		accent: "border-slate-500/60 text-slate-300 bg-slate-950/60",
		description: "This unit can never declare an attack, though it can defend or receive buffs like Taunt.",
	},
];

export default function Infos() {
	const [key, setKey] = useState(null);
	const [data, setData] = useState(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState(null);
	const [activeTab, setActiveTab] = useState("history");
	const [onlyMyGames, setOnlyMyGames] = useState(false);
	const [confirmClear, setConfirmClear] = useState(false);

	const username = localStorage.getItem("username") || "";

	const loadHistory = useCallback(() => {
		let formData = new FormData();
		formData.append("action", "GET");

		fetch("/api/history.php", {
			method: 'POST',
			body: formData,
		})
			.then(response => {
				if (!response.ok) {
					throw new Error("Server unreachable");
				}
				return response.json();
			})
			.then(result => {
				if (result && typeof result === "object") {
					setData(result);
					setError(null);
				} else {
					setError("Unable to retrieve Holonet archive records.");
				}
			})
			.catch(() => {
				setError("Holonet Link Lost - Database Connection Failed");
			})
			.finally(() => {
				setLoading(false);
			});
	}, []);

	const handleRefresh = () => {
		if (loading) return;
		setLoading(true);
		setError(null);
		loadHistory();
	};

	useEffect(() => {
		fetch("/api/key.php")
			.then(response => response.json())
			.then(result => {
				setKey(result);
			})
			.catch(() => {});

		loadHistory();
	}, [loadHistory]);

	const handleClearHistory = () => {
		setConfirmClear(false);
		setLoading(true);
		setError(null);

		let formData = new FormData();
		formData.append("action", "CLEAR");

		fetch("/api/history.php", {
			method: 'POST',
			body: formData,
		})
			.then(response => response.json())
			.then((result) => {
				if (result === "UNAUTHORIZED") {
					setError("Authorization required to purge archive records.");
					setLoading(false);
					return;
				}
				loadHistory();
			})
			.catch(() => {
				setError("Failed to purge archive records.");
				setLoading(false);
			});
	};

	const history = data?.history ?? [];
	const filteredHistory = onlyMyGames && username
		? history.filter(game => game.player_1 === username || game.player_2 === username)
		: history;

	const win = data?.win ?? 0;
	const losses = data?.losses ?? 0;
	const ratio = data?.ratio ?? 0;
	const totalGames = data?.totalGames ?? 0;
	const winRate = data?.winRate ?? 0;

	return (
		<SiteLayout title="Holonet Archives">
			<div className="w-full max-w-5xl flex flex-col gap-5">
				{/* Barre utilitaire supérieure dans le même style que le Lobby */}
				<div className="w-full flex flex-wrap justify-between items-center gap-4 px-6 py-3.5 rounded-xl bg-slate-950/80 border border-cyan-500/35 shadow-[0_0_20px_rgba(6,182,212,0.14)] backdrop-blur-md">
					<SiteLink href={key ? "/lobby" : "/"}>
						{key ? "Command Center" : "Holonet Login"}
					</SiteLink>

					<div className="flex items-center gap-2">
						<Button
							className={activeTab === "history" ? "" : "sw-btn-jedi opacity-75"}
							onClick={() => setActiveTab("history")}
						>
							Battle Logs
						</Button>
						<Button
							className={activeTab === "guide" ? "" : "sw-btn-jedi opacity-75"}
							onClick={() => setActiveTab("guide")}
						>
							Tactical Guide
						</Button>
					</div>

					<div className="flex items-center gap-2.5">
						<Button className="sw-btn-jedi" onClick={handleRefresh} disabled={loading}>
							Refresh
						</Button>
						<Button
							className="sw-btn-sith"
							disabled={loading || !key || history.length === 0}
							onClick={() => !loading && key && history.length > 0 && setConfirmClear(true)}
						>
							Clear Logs
						</Button>
					</div>
				</div>

				{/* Confirmation de suppression des archives */}
				{confirmClear && (
					<div className="w-full flex flex-wrap items-center justify-between gap-4 px-6 py-3.5 rounded-xl bg-red-950/85 border border-red-500/75 shadow-[0_0_22px_rgba(239,68,68,0.35)] backdrop-blur-md">
						<span className="font-starwars text-xs text-red-200">
							Confirm Archive Purge - All Battle Records Will Be Erased
						</span>
						<div className="flex items-center gap-3">
							<Button className="sw-btn-sith" onClick={handleClearHistory}>
								Confirm Purge
							</Button>
							<Button className="sw-btn-jedi" onClick={() => setConfirmClear(false)}>
								Cancel
							</Button>
						</div>
					</div>
				)}

				{/* Message d'erreur */}
				{error && (
					<div className="w-full bg-red-950/85 text-red-300 px-4 py-3 border border-red-500 rounded-xl text-center font-starwars text-xs shadow-[0_0_18px_rgba(239,68,68,0.45)]">
						{error}
					</div>
				)}

				{activeTab === "history" ? (
					<>
						{/* En-tête & Statistiques du joueur */}
						<div className="w-full p-6 rounded-xl bg-slate-950/85 backdrop-blur-md border border-[#FFE81F]/35 shadow-[0_0_28px_rgba(255,232,31,0.12)] flex flex-col gap-4">
							<div className="flex flex-wrap justify-between items-center gap-2 border-b border-cyan-500/25 pb-3">
								<h1 className="text-xl md:text-2xl font-starwars text-[#FFE81F] drop-shadow-[0_0_12px_rgba(255,232,31,0.45)]">
									Combat Statistics
								</h1>
								{username && (
									<span className="px-3 py-1 rounded-lg bg-cyan-950/75 border border-cyan-400/50 text-cyan-200 font-['Orbitron'] text-xs tracking-wider shadow-[0_0_10px_rgba(34,211,238,0.2)]">
										PILOT : {username}
									</span>
								)}
							</div>

							<div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
								<div className="p-4 rounded-xl bg-slate-900/85 border border-cyan-500/40 shadow-[0_0_14px_rgba(6,182,212,0.14)] flex flex-col items-center gap-1">
									<span className="font-starwars text-[10px] text-cyan-300">Total Battles</span>
									<span className="font-['Orbitron'] text-2xl font-bold text-slate-100">{totalGames}</span>
								</div>

								<div className="p-4 rounded-xl bg-emerald-950/45 border border-emerald-400/50 shadow-[0_0_14px_rgba(52,211,153,0.18)] flex flex-col items-center gap-1">
									<span className="font-starwars text-[10px] text-emerald-300">Victories</span>
									<span className="font-['Orbitron'] text-2xl font-bold text-emerald-300">{win}</span>
								</div>

								<div className="p-4 rounded-xl bg-red-950/45 border border-red-500/50 shadow-[0_0_14px_rgba(239,68,68,0.18)] flex flex-col items-center gap-1">
									<span className="font-starwars text-[10px] text-red-300">Defeats</span>
									<span className="font-['Orbitron'] text-2xl font-bold text-red-300">{losses}</span>
								</div>

								<div className="p-4 rounded-xl bg-amber-950/35 border border-[#FFE81F]/55 shadow-[0_0_14px_rgba(255,232,31,0.16)] flex flex-col items-center gap-1">
									<span className="font-starwars text-[10px] text-[#FFE81F]">Win Rate</span>
									<span className="font-['Orbitron'] text-2xl font-bold text-[#FFE81F]">{winRate}%</span>
								</div>

								<div className="col-span-2 sm:col-span-1 p-4 rounded-xl bg-sky-950/45 border border-sky-400/50 shadow-[0_0_14px_rgba(56,189,248,0.18)] flex flex-col items-center gap-1">
									<span className="font-starwars text-[10px] text-sky-300">W/L Ratio</span>
									<span className="font-['Orbitron'] text-2xl font-bold text-sky-200">{ratio}</span>
								</div>
							</div>

							{/* Barre de progression du taux de victoire */}
							<div className="flex flex-col gap-1.5 pt-1">
								<div className="flex justify-between text-xs font-['Orbitron'] text-cyan-200/80">
									<span>FORCE ALIGNMENT</span>
									<span>{winRate}% VICTORY</span>
								</div>
								<div className="w-full h-2.5 rounded-full bg-red-950/75 border border-cyan-500/35 overflow-hidden">
									<div
										className="h-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-[#FFE81F] shadow-[0_0_12px_rgba(52,211,153,0.75)] transition-all duration-500"
										style={{ width: `${Math.min(100, Math.max(0, winRate))}%` }}
									/>
								</div>
							</div>
						</div>

						{/* Historique complet des parties (BD PostgreSQL) */}
						<div className="w-full p-6 rounded-xl bg-slate-950/85 backdrop-blur-md border border-cyan-500/40 shadow-[0_0_30px_rgba(6,182,212,0.16)] flex flex-col gap-4">
							<div className="flex flex-wrap justify-between items-center gap-3 border-b border-cyan-500/25 pb-3">
								<h2 className="text-lg md:text-xl font-starwars text-cyan-300">
									Galactic Battle History
								</h2>

								{username && (
									<div className="flex items-center gap-2">
										<Button
											className={!onlyMyGames ? "!py-1 !px-3 !text-[10px]" : "sw-btn-jedi !py-1 !px-3 !text-[10px] opacity-70"}
											onClick={() => setOnlyMyGames(false)}
										>
											All ({history.length})
										</Button>
										<Button
											className={onlyMyGames ? "!py-1 !px-3 !text-[10px]" : "sw-btn-jedi !py-1 !px-3 !text-[10px] opacity-70"}
											onClick={() => setOnlyMyGames(true)}
										>
											My Duels
										</Button>
									</div>
								)}
							</div>

							{loading ? (
								<div className="py-12 text-center font-starwars text-sm text-cyan-300 animate-pulse">
									Scanning Holonet Archives...
								</div>
							) : filteredHistory.length === 0 ? (
								<div className="py-12 text-center flex flex-col items-center gap-2">
									<p className="font-starwars text-sm text-slate-400">
										No Battle Records Found
									</p>
									<p className="text-sm text-cyan-200/70">
										Complete a Training or Galactic Duel match to record it in the archives.
									</p>
								</div>
							) : (
								<div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-lg border border-cyan-500/25">
									<table className="w-full text-left border-collapse">
										<thead className="sticky top-0 z-10 bg-slate-950/95 border-b border-cyan-500/40 text-cyan-300 font-starwars text-[11px]">
											<tr>
												<th className="py-3 px-4">#</th>
												<th className="py-3 px-4">Player 1</th>
												<th className="py-3 px-4">Player 2</th>
												<th className="py-3 px-4">Victor</th>
												<th className="py-3 px-4 text-center">Status</th>
												<th className="py-3 px-4 text-right">Date</th>
											</tr>
										</thead>
										<tbody className="divide-y divide-cyan-500/15 text-sm">
											{filteredHistory.map((game) => {
												const isParticipant = username && (game.player_1 === username || game.player_2 === username);
												const isVictory = isParticipant && game.winner === username;

												return (
													<tr
														key={game.id}
														className="hover:bg-cyan-500/10 transition-colors duration-150"
													>
														<td className="py-3 px-4 font-['Orbitron'] text-xs text-slate-400">
															#{game.id}
														</td>
														<td className={
															"py-3 px-4 font-['Orbitron'] text-xs " +
															(game.player_1 === game.winner ? "text-emerald-300 font-semibold" : "text-slate-200")
														}>
															{game.player_1}
														</td>
														<td className={
															"py-3 px-4 font-['Orbitron'] text-xs " +
															(game.player_2 === game.winner ? "text-emerald-300 font-semibold" : "text-slate-200")
														}>
															{game.player_2}
														</td>
														<td className="py-3 px-4 font-['Orbitron'] text-xs text-[#FFE81F] font-semibold">
															{game.winner}
														</td>
														<td className="py-3 px-4 text-center">
															{isParticipant ? (
																<span className={
																	"inline-block px-2.5 py-0.5 rounded font-starwars text-[10px] border " +
																	(isVictory
																		? "bg-emerald-950/85 text-emerald-300 border-emerald-400/70 shadow-[0_0_10px_rgba(52,211,153,0.35)]"
																		: "bg-red-950/85 text-red-300 border-red-500/60 shadow-[0_0_10px_rgba(239,68,68,0.3)]")
																}>
																	{isVictory ? "Victory" : "Defeat"}
																</span>
															) : (
																<span className="inline-block px-2.5 py-0.5 rounded font-starwars text-[10px] border bg-slate-900/90 text-slate-300 border-slate-600/60">
																	Logged
																</span>
															)}
														</td>
														<td className="py-3 px-4 text-right font-['Orbitron'] text-xs text-slate-300 whitespace-nowrap">
															{game.played_at}
														</td>
													</tr>
												);
											})}
										</tbody>
									</table>
								</div>
							)}
						</div>
					</>
				) : (
					/* Guide tactique basé sur la documentation Magix_API.md */
					<div className="w-full flex flex-col gap-5">
						<div className="w-full p-6 rounded-xl bg-slate-950/85 backdrop-blur-md border border-[#FFE81F]/35 shadow-[0_0_28px_rgba(255,232,31,0.12)] flex flex-col gap-4">
							<h1 className="text-xl md:text-2xl font-starwars text-[#FFE81F] drop-shadow-[0_0_12px_rgba(255,232,31,0.45)] border-b border-cyan-500/25 pb-3">
								Holocron Battle Rules
							</h1>
							<div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm text-slate-200">
								<div className="p-4 rounded-xl bg-slate-900/80 border border-cyan-500/35 flex flex-col gap-1.5">
									<span className="font-starwars text-xs text-[#FFE81F]">Objective</span>
									<p className="text-slate-300 leading-relaxed">
										Reduce the enemy hero&apos;s shields (HP) to zero using your deployed units and Force Power.
									</p>
								</div>
								<div className="p-4 rounded-xl bg-slate-900/80 border border-cyan-500/35 flex flex-col gap-1.5">
									<span className="font-starwars text-xs text-cyan-300">Turn &amp; Force (MP)</span>
									<p className="text-slate-300 leading-relaxed">
										Each turn lasts up to <b className="text-[#FFE81F]">50 seconds</b>. Spend Force (MP) to deploy cards from your hand and end your turn early when ready.
									</p>
								</div>
								<div className="p-4 rounded-xl bg-slate-900/80 border border-cyan-500/35 flex flex-col gap-1.5">
									<span className="font-starwars text-xs text-emerald-300">Idle vs Sleep</span>
									<p className="text-slate-300 leading-relaxed">
										Units marked <b className="text-emerald-300">IDLE</b> can strike this turn. Newly deployed units enter <b className="text-slate-400">SLEEP</b> until the next turn unless they have Charge.
									</p>
								</div>
							</div>
						</div>

						<div className="w-full p-6 rounded-xl bg-slate-950/85 backdrop-blur-md border border-cyan-500/40 shadow-[0_0_30px_rgba(6,182,212,0.16)] flex flex-col gap-4">
							<h2 className="text-lg md:text-xl font-starwars text-cyan-300 border-b border-cyan-500/25 pb-3">
								Card Mechanics
							</h2>
							<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
								{CARD_MECHANICS.map((mech) => (
									<div
										key={mech.name}
										className={"p-4 rounded-xl border flex flex-col gap-2 " + mech.accent}
									>
										<span className="font-starwars text-xs">{mech.name}</span>
										<p className="text-sm text-slate-200 leading-relaxed">
											{mech.description}
										</p>
									</div>
								))}
							</div>
						</div>
					</div>
				)}
			</div>
		</SiteLayout>
	);
}
