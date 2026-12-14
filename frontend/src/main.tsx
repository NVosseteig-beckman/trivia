import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes, Navigate, useParams } from "react-router-dom";
import "@fontsource-variable/montserrat";
import "./styles/global.css";
import "./styles/seasonal.css";
import { initTheme } from "./lib/theme";
import { store } from "./lib/storage";
import { Home } from "./pages/Home";
import { Play } from "./pages/Play";
import { HostSetup } from "./pages/HostSetup";
import { HostControl } from "./pages/HostControl";
import { Display } from "./pages/Display";
import { Designer } from "./pages/Designer";
import { History } from "./pages/History";

function CodeRoute() {
  const { code = "" } = useParams();
  return /^[A-Za-z]{4}$/.test(code) ? <Play code={code.toUpperCase()} /> : <Navigate to="/" replace />;
}

initTheme((() => { const p = store.hostPrefs() as { holidayTheme?: boolean; snowfall?: boolean }; return { holiday: p.holidayTheme ?? true, snow: p.snowfall ?? true }; })());
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/host" element={<HostSetup />} />
        <Route path="/host/:code" element={<HostControl />} />
        <Route path="/display/:code" element={<Display />} />
        <Route path="/history" element={<History />} />
        <Route path="/history/:id" element={<History />} />
        <Route path="/designer" element={<Designer />} />
        <Route path="/designer/:setId" element={<Designer />} />
        <Route path="/:code" element={<CodeRoute />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
