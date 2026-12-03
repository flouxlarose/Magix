import { useEffect, useRef } from "react";
import kaminoImg from "../assets/img/kamino.jpeg";

export default function KaminoBackground() {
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

        // Deux couches de pluie inclinée comme dans L'Attaque des Clones
        const dropCount = 220;
        const drops = Array.from({ length: dropCount }, () => {
            const isForeground = Math.random() > 0.55;
            return {
                x: Math.random() * (width + 200) - 100,
                y: Math.random() * height,
                length: isForeground ? 22 + Math.random() * 18 : 11 + Math.random() * 10,
                speed: isForeground ? 15 + Math.random() * 8 : 9 + Math.random() * 5,
                opacity: isForeground ? 0.35 + Math.random() * 0.3 : 0.14 + Math.random() * 0.16,
                thickness: isForeground ? 1.4 : 0.8,
            };
        });

        const splashes = [];
        let lightningAlpha = 0;
        let secondaryFlashTimer = 0;

        const render = () => {
            ctx.clearRect(0, 0, width, height);

            // Déclenchement aléatoire d'un éclair d'orage sur Kamino (avec double flash occasionnel)
            if (lightningAlpha <= 0.01 && Math.random() < 0.0035) {
                lightningAlpha = 0.28 + Math.random() * 0.22;
                if (Math.random() < 0.6) {
                    secondaryFlashTimer = 6 + Math.floor(Math.random() * 6);
                }
            }
            if (secondaryFlashTimer > 0) {
                secondaryFlashTimer--;
                if (secondaryFlashTimer === 0) {
                    lightningAlpha = 0.38;
                }
            }

            if (lightningAlpha > 0.005) {
                ctx.fillStyle = `rgba(186, 230, 253, ${lightningAlpha})`;
                ctx.fillRect(0, 0, width, height);
                lightningAlpha *= 0.86;
            }

            // Dessin des gouttes de pluie poussées par le vent marin
            ctx.lineCap = "round";
            for (let i = 0; i < drops.length; i++) {
                const d = drops[i];
                const dx = d.length * 0.18;

                ctx.beginPath();
                ctx.strokeStyle = `rgba(205, 230, 255, ${d.opacity})`;
                ctx.lineWidth = d.thickness;
                ctx.moveTo(d.x, d.y);
                ctx.lineTo(d.x + dx, d.y + d.length);
                ctx.stroke();

                d.x += d.speed * 0.18;
                d.y += d.speed;

                if (d.y > height) {
                    // Petites éclaboussures dans le bas (surface de l'océan)
                    if (d.thickness > 1 && splashes.length < 45 && Math.random() < 0.35) {
                        splashes.push({
                            x: d.x,
                            y: height - 4 - Math.random() * (height * 0.18),
                            radius: 1,
                            maxRadius: 6 + Math.random() * 8,
                            alpha: 0.45,
                        });
                    }
                    d.y = -d.length - Math.random() * 60;
                    d.x = Math.random() * (width + 200) - 150;
                }
            }

            // Dessin des éclaboussures sur l'océan
            for (let i = splashes.length - 1; i >= 0; i--) {
                const s = splashes[i];
                ctx.beginPath();
                ctx.ellipse(s.x, s.y, s.radius * 1.8, s.radius * 0.45, 0, 0, Math.PI * 2);
                ctx.strokeStyle = `rgba(190, 225, 255, ${s.alpha})`;
                ctx.lineWidth = 0.8;
                ctx.stroke();

                s.radius += 0.55;
                s.alpha -= 0.03;
                if (s.alpha <= 0 || s.radius >= s.maxRadius) {
                    splashes.splice(i, 1);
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
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
            <img
                src={kaminoImg}
                alt="Kamino Tipoca City"
                className="w-full h-full object-cover object-center scale-[1.02]"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-slate-950/60 via-slate-950/25 to-slate-950/70" />
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
        </div>
    );
}
