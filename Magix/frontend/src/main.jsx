import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from "react-router";
import './css/global.css';
import Index from './pages/index';
import Lobby from './pages/lobby';
import Game from './pages/game';
import Infos from './pages/infos';
import Spectate from './pages/spectate';

createRoot(document.getElementById('root')).render(
    <BrowserRouter>
        <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/lobby" element={<Lobby />} />
            <Route path="/game" element={<Game />} />
            <Route path="/infos" element={<Infos />} />
            <Route path="/spectate" element={<Spectate />} />
        </Routes>
    </BrowserRouter>
)
