import { useEffect, useRef } from "react";

export default function SpaceBackground() {
    const canvasRef = useRef(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");

        let animationFrameId;
        let width = (canvas.width = window.innerWidth);
        let height = (canvas.height = window.innerHeight);

        const handleResize = () => {
            width = canvas.width = window.innerWidth;
            height = canvas.height = window.innerHeight;
        };
        window.addEventListener("resize", handleResize);

        const starColors = ["#ffffff", "#e0f2fe", "#bae6fd", "#fef08a"];
        const stars = Array.from({ length: 150 }, () => {
            const depth = 0.25 + Math.random() * 1.15;
            return {
                x: Math.random() * width,
                y: Math.random() * height,
                radius: 0.5 + depth * 0.85,
                speed: 0.12 + depth * 0.42,
                baseAlpha: 0.35 + Math.random() * 0.55,
                twinkleSpeed: 0.015 + Math.random() * 0.03,
                phase: Math.random() * Math.PI * 2,
                color: starColors[Math.floor(Math.random() * starColors.length)],
            };
        });

        const ships = [];
        let framesUntilNextShip = 90; // Premier vaisseau après ~1.5s, puis toutes les 4 à 8s

        const spawnShip = () => {
            const types = ["cruiser", "jedi-fighter", "tie"];
            const type = types[Math.floor(Math.random() * types.length)];
            const fromLeft = Math.random() > 0.5;
            const y = 60 + Math.random() * (height - 120);

            let speed = type === "cruiser" ? 0.9 + Math.random() * 0.5 : 2.6 + Math.random() * 1.6;
            const vx = fromLeft ? speed : -speed;
            const vy = (Math.random() - 0.5) * speed * 0.28;

            ships.push({
                type,
                x: fromLeft ? -90 : width + 90,
                y,
                vx,
                vy,
                angle: Math.atan2(vy, vx),
                scale: type === "cruiser" ? 0.95 + Math.random() * 0.45 : 0.75 + Math.random() * 0.35,
            });
        };

        const drawShip = (ship) => {
            ctx.save();
            ctx.translate(ship.x, ship.y);
            ctx.rotate(ship.angle);
            ctx.scale(ship.scale, ship.scale);

            if (ship.type === "cruiser") {
                // Traînée ionique bleue des réacteurs d'un croiseur Venator / Star Destroyer
                const grad = ctx.createLinearGradient(-52, 0, -22, 0);
                grad.addColorStop(0, "rgba(56, 189, 248, 0)");
                grad.addColorStop(1, "rgba(56, 189, 248, 0.75)");
                ctx.fillStyle = grad;
                ctx.fillRect(-52, -5, 30, 10);

                // Coque triangulaire
                ctx.beginPath();
                ctx.moveTo(34, 0);
                ctx.lineTo(-24, -13);
                ctx.lineTo(-19, 0);
                ctx.lineTo(-24, 13);
                ctx.closePath();
                ctx.fillStyle = "#475569";
                ctx.strokeStyle = "#94a3b8";
                ctx.lineWidth = 1;
                ctx.fill();
                ctx.stroke();

                // Bande républicaine / passerelle centrale
                ctx.fillStyle = "#cbd5e1";
                ctx.fillRect(-16, -2.5, 24, 5);

                // Point lumineux des moteurs
                ctx.beginPath();
                ctx.arc(-22, -4, 2.2, 0, Math.PI * 2);
                ctx.arc(-22, 4, 2.2, 0, Math.PI * 2);
                ctx.fillStyle = "#38bdf8";
                ctx.fill();
            } else if (ship.type === "jedi-fighter") {
                // Traînée moteur Jedi / X-Wing
                const grad = ctx.createLinearGradient(-34, 0, -10, 0);
                grad.addColorStop(0, "rgba(34, 211, 238, 0)");
                grad.addColorStop(1, "rgba(255, 232, 31, 0.85)");
                ctx.fillStyle = grad;
                ctx.fillRect(-34, -2.2, 24, 4.4);

                // Coque profilée delta
                ctx.beginPath();
                ctx.moveTo(16, 0);
                ctx.lineTo(-10, -8);
                ctx.lineTo(-6, 0);
                ctx.lineTo(-10, 8);
                ctx.closePath();
                ctx.fillStyle = "#e2e8f0";
                ctx.strokeStyle = "#ef4444";
                ctx.lineWidth = 1;
                ctx.fill();
                ctx.stroke();
            } else {
                // Chasseur TIE (ailes solaires + cockpit sphérique + lueur rouge)
                const grad = ctx.createLinearGradient(-26, 0, -6, 0);
                grad.addColorStop(0, "rgba(239, 68, 68, 0)");
                grad.addColorStop(1, "rgba(239, 68, 68, 0.65)");
                ctx.fillStyle = grad;
                ctx.fillRect(-26, -2, 20, 4);

                ctx.strokeStyle = "#94a3b8";
                ctx.lineWidth = 2;
                // Ailes haut et bas (vue de dessus/profil)
                ctx.beginPath();
                ctx.moveTo(-9, -9);
                ctx.lineTo(9, -9);
                ctx.moveTo(-9, 9);
                ctx.lineTo(9, 9);
                ctx.moveTo(0, -9);
                ctx.lineTo(0, 9);
                ctx.stroke();

                // Cockpit central
                ctx.beginPath();
                ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
                ctx.fillStyle = "#64748b";
                ctx.fill();
                ctx.stroke();
            }

            ctx.restore();
        };

        let tick = 0;
        const render = () => {
            tick++;
            ctx.clearRect(0, 0, width, height);

            // Défilement et scintillement des étoiles
            for (let i = 0; i < stars.length; i++) {
                const s = stars[i];
                s.x += s.speed;
                if (s.x > width + 4) {
                    s.x = -4;
                    s.y = Math.random() * height;
                }

                const alpha = Math.max(
                    0.12,
                    Math.min(1, s.baseAlpha + Math.sin(tick * s.twinkleSpeed + s.phase) * 0.25)
                );

                ctx.globalAlpha = alpha;
                ctx.fillStyle = s.color;
                ctx.beginPath();
                ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;

            // Gestion de l'apparition périodique de vaisseaux
            framesUntilNextShip--;
            if (framesUntilNextShip <= 0 && ships.length < 3) {
                spawnShip();
                framesUntilNextShip = 240 + Math.floor(Math.random() * 260); // ~4 à 8 secondes
            }

            for (let i = ships.length - 1; i >= 0; i--) {
                const ship = ships[i];
                ship.x += ship.vx;
                ship.y += ship.vy;
                drawShip(ship);

                if (ship.x < -140 || ship.x > width + 140 || ship.y < -140 || ship.y > height + 140) {
                    ships.splice(i, 1);
                }
            }

            animationFrameId = requestAnimationFrame(render);
        };

        animationFrameId = requestAnimationFrame(render);

        return () => {
            cancelAnimationFrame(animationFrameId);
            window.removeEventListener("resize", handleResize);
        };
    }, []);

    return (
        <div
            className="fixed inset-0 z-0 pointer-events-none overflow-hidden"
            style={{
                backgroundColor: "#04060d",
                backgroundImage:
                    "radial-gradient(circle at 50% 0%, rgba(220, 38, 38, 0.14), transparent 45%), radial-gradient(circle at 50% 100%, rgba(6, 182, 212, 0.16), transparent 50%)",
            }}
        >
            <canvas ref={canvasRef} className="w-full h-full" />
        </div>
    );
}
