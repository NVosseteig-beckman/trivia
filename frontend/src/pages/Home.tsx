import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRightFilled, DesktopRegular, EditRegular } from "@fluentui/react-icons";
import { SilverBar, Wordmark } from "../components/Brand";
import { CodeInput } from "./Play";

export function Home() {
  const nav = useNavigate();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const go = async (c = code) => {
    if (c.length !== 4) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/rooms/${c}`);
      if (res.ok) nav(`/${c}`);
      else setError("No game with that code. Check the big screen?");
    } catch {
      setError("Can't reach the server. Check your connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page home">
      <main className="home-main">
        <Wordmark size="xl" />
        <p className="home-tag">Live trivia for curious minds</p>
        <form className="card join-card" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <label className="field-label center" htmlFor="code">Game code</label>
          <CodeInput id="code" value={code} onChange={(c) => { setCode(c); setError(""); if (c.length === 4) void go(c); }} autoFocus />
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-xl" disabled={code.length !== 4 || busy}>
            Join game <ArrowRightFilled />
          </button>
        </form>
        <nav className="home-links">
          <Link to="/host" className="btn btn-ghost"><DesktopRegular /> Host a game</Link>
          <Link to="/designer" className="btn btn-ghost"><EditRegular /> Question designer</Link>
        </nav>
      </main>
      <SilverBar />
    </div>
  );
}
