import { useState } from 'react';
import SiteLayout from '../layouts/site-layout';
import Button from '../components/button';
import { useNavigate } from 'react-router';

export default function Index() {	
	const [errorMessage, setErrorMessage] = useState(null);
	const [submitting, setSubmitting] = useState(false);
	const [data, setData] = useState({
		username : localStorage.getItem("username") || "",
		password : "",
	})
	const navigate = useNavigate();

	const handleSubmit = evt => {
		evt.preventDefault();
		if (submitting) return;
		setSubmitting(true);
		setErrorMessage(null);

		// Appeler un API
		let formData = new FormData();
		formData.append("username", data.username.trim());
		formData.append("password", data.password);

		fetch("/api/sign-in.php", {
			method: 'POST',
			body: formData,
		})
		.then(response => {
			if (!response.ok) throw new Error("Server unreachable");
			return response.json();
		})
		.then(result => {
			if (result === "OK") {
				localStorage.setItem("username", data.username.trim());
				navigate("/lobby");		
			}
			else if (result === "INVALID_USERNAME_PASSWORD") {
				setErrorMessage("Access Denied - Invalid Credentials");
				setData(prev => ({
					...prev,
					password : "",
				}));	
			}
			else {
				setErrorMessage(
					typeof result === "string"
						? result.replaceAll("_", " ")
						: "Holonet Connection Failed"
				);
			}
		})
		.catch(() => {
			setErrorMessage("Holonet Server Unreachable");
		})
		.finally(() => {
			setSubmitting(false);
		});
	}

  	return  <SiteLayout title="Holonet Login" background="kamino">
        		<h1 className="mb-6 text-2xl md:text-3xl font-starwars text-[#FFE81F] drop-shadow-[0_0_14px_rgba(255,232,31,0.5)] text-center">
					Login
				</h1>
				{
					errorMessage ?
					<div className="w-full max-w-md bg-red-950/85 text-red-300 px-4 py-2.5 border border-red-500 rounded-lg mb-4 text-center font-starwars text-xs shadow-[0_0_18px_rgba(239,68,68,0.45)]"> 
						{errorMessage}
					</div>
					:
						null
				}
				<form onSubmit={handleSubmit} className="w-full max-w-md bg-slate-950/85 backdrop-blur-md border border-cyan-500/40 shadow-[0_0_30px_rgba(6,182,212,0.18)] p-8 rounded-xl flex flex-col gap-5 text-cyan-100">
					<div className="flex flex-col gap-1.5 font-starwars text-xs text-cyan-300">
						Username :
						<input 
							type="text" 
							name="username" 
							value={data.username} 
							required={true}
							className="w-full px-3.5 py-2 rounded bg-slate-900/90 border border-cyan-500/40 text-slate-100 font-['Rajdhani'] normal-case text-base tracking-wide focus:outline-none focus:border-[#FFE81F] focus:shadow-[0_0_12px_rgba(255,232,31,0.45)] transition-all"
							onChange={evt => { setData({...data, username : evt.target.value}) }}
							/>
					</div>
					<div className="flex flex-col gap-1.5 font-starwars text-xs text-cyan-300">
						Password :
						<input 
							type="password" 
							name="password" 
							value={data.password} 
							required={true}
							className="w-full px-3.5 py-2 rounded bg-slate-900/90 border border-cyan-500/40 text-slate-100 font-['Rajdhani'] normal-case text-base tracking-wide focus:outline-none focus:border-[#FFE81F] focus:shadow-[0_0_12px_rgba(255,232,31,0.45)] transition-all"
							onChange={evt => { setData({...data, password : evt.target.value}) }}
							/>
					</div>
					<div className="pt-2 flex justify-center">
						<Button type="submit" disabled={submitting} className="w-full">
							{submitting ? "Connecting..." : "Enter Arena"}
						</Button>
					</div>
				</form>
          	</SiteLayout>
}
