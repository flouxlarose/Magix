import { useEffect, useRef } from "react";

export default function Chat({userKey, height = 360}) {
    const chatRef = useRef(null);
    const styleTimerRef = useRef(null);
    const urlChat = "https://magix.apps-de-cours.com/server/chat/" + userKey;

    useEffect(() => {
        return () => {
            if (styleTimerRef.current) clearTimeout(styleTimerRef.current);
        };
    }, []);
    
    if(!userKey) return null;
    
    const applyStyles = () => {
        let styles = {
            fontColor: "#fef9c3",
            backgroundColor: "rgba(4, 7, 15, 0.92)",
            fontGoogleName: "Rajdhani",
            fontSize: "16px",
            hideIcons: false,
            inputBackgroundColor: "rgba(15, 23, 42, 0.95)",
            inputFontColor: "#FFE81F",
            height: (height - 20) + "px", // s'adapte à la hauteur demandée
            padding: "0px",
            memberListFontColor: "#67e8f9",
            memberListBackgroundColor: "rgba(8, 15, 30, 0.85)",
            borderColor: "rgba(255, 232, 31, 0.35)",
            hideScrollBar: true,
        };

        if (styleTimerRef.current) clearTimeout(styleTimerRef.current);
        styleTimerRef.current = setTimeout(() => {
            chatRef.current?.contentWindow?.postMessage(JSON.stringify(styles), "*");
        }, 100);
    };

    return (
        <div className="w-full rounded-xl overflow-hidden bg-[#04070f]/95 p-3 border border-[#FFE81F]/45 shadow-[0_0_32px_rgba(6,182,212,0.22),0_12px_35px_rgba(0,0,0,0.85)] backdrop-blur-md">
            <iframe
                ref={chatRef}
                scrolling="no"
                onLoad={applyStyles}
                src={urlChat}
                style={{ height: height + "px" }}
                className="w-full border-none block overflow-hidden"
            />
        </div>
    );
}