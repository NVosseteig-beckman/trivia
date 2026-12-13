import { useCallback, useEffect, useRef, useState } from "react";
import type { GameState, Role } from "./types";
import { store } from "./storage";

export type Status = "connecting" | "open" | "reconnecting" | "gone" | "denied" | "kicked";

export interface GameSocket {
  state: GameState | null;
  status: Status;
  needJoin: boolean;
  error: { message: string; action?: string; at: number } | null;
  /** server clock minus local clock, ms */
  offset: number;
  send: (msg: Record<string, unknown>) => boolean;
  clearError: () => void;
}

function wsUrl(code: string) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws/${encodeURIComponent(code)}`;
}

/**
 * One live connection to a room, with automatic reconnection (phones lock their screens all the time), a keepalive
 * ping (also keeps the free Render instance awake) and server clock sync for countdowns.
 */
export function useGameSocket(code: string, role: Role, hostToken?: string | null): GameSocket {
  const [state, setState] = useState<GameState | null>(null);
  const [status, setStatus] = useState<Status>("connecting");
  const [needJoin, setNeedJoin] = useState(false);
  const [error, setError] = useState<GameSocket["error"]>(null);
  const [offset, setOffset] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);
  const bestRtt = useRef(Infinity);

  useEffect(() => {
    let closed = false;
    let retry = 0;
    let retryTimer: number | undefined;
    let pingTimer: number | undefined;
    let pingSent = 0;
    let terminal = false;

    const connect = () => {
      if (closed || terminal) return;
      const ws = new WebSocket(wsUrl(code));
      wsRef.current = ws;
      ws.onopen = () => {
        retry = 0;
        const token = role === "host" ? hostToken : role === "player" ? store.playerToken(code) : undefined;
        ws.send(JSON.stringify({ type: "hello", role, token }));
        setStatus("open");
        window.clearInterval(pingTimer);
        const ping = () => {
          if (ws.readyState === WebSocket.OPEN) {
            pingSent = Date.now();
            ws.send(JSON.stringify({ type: "ping" }));
          }
        };
        ping();
        pingTimer = window.setInterval(ping, 20000);
      };
      ws.onmessage = (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        switch (msg.type) {
          case "state":
            if (bestRtt.current === Infinity) setOffset(msg.now - Date.now());
            setState(msg);
            break;
          case "pong": {
            const rtt = Date.now() - pingSent;
            if (rtt <= bestRtt.current * 1.5 || rtt < 150) {
              bestRtt.current = Math.min(bestRtt.current, rtt);
              setOffset(msg.now + rtt / 2 - Date.now());
            }
            break;
          }
          case "joined":
            store.setPlayerToken(code, msg.token);
            setNeedJoin(false);
            break;
          case "need_join":
            store.setPlayerToken(code, null);
            setNeedJoin(true);
            break;
          case "kicked":
            store.setPlayerToken(code, null);
            terminal = true;
            setStatus("kicked");
            ws.close();
            break;
          case "error":
            if (msg.code === "no_room") {
              terminal = true;
              setStatus("gone");
            } else if (msg.code === "bad_token") {
              terminal = true;
              setStatus("denied");
            } else {
              setError({ message: msg.message, action: msg.action, at: Date.now() });
            }
            break;
        }
      };
      ws.onclose = () => {
        window.clearInterval(pingTimer);
        if (closed || terminal) return;
        setStatus("reconnecting");
        const delay = Math.min(5000, 400 * 2 ** retry++);
        retryTimer = window.setTimeout(connect, delay);
      };
    };

    const wake = () => {
      if (document.visibilityState !== "visible" || closed || terminal) return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        window.clearTimeout(retryTimer);
        retry = 0;
        connect();
      }
    };

    connect();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      closed = true;
      window.clearTimeout(retryTimer);
      window.clearInterval(pingTimer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      wsRef.current?.close();
    };
  }, [code, role, hostToken]);

  const send = useCallback((msg: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { state, status, needJoin, error, offset, send, clearError };
}

/** Milliseconds left on the question clock, updated ~10x a second. */
export function useRemaining(state: GameState | null, offset: number): number {
  const timer = state?.timer;
  const calc = useCallback(() => {
    if (!timer) return 0;
    if (timer.paused || state?.phase !== "question") return state?.phase === "question" ? timer.remaining : 0;
    return Math.max(0, timer.deadline - (Date.now() + offset));
  }, [timer, offset, state?.phase]);
  const [remaining, setRemaining] = useState(calc);
  useEffect(() => {
    setRemaining(calc());
    if (!timer || timer.paused || state?.phase !== "question") return;
    const id = window.setInterval(() => setRemaining(calc()), 100);
    return () => window.clearInterval(id);
  }, [calc, timer, state?.phase]);
  return remaining;
}

/** Milliseconds left on the board auto-advance countdown (frozen while the host has it paused). */
export function useAdvanceRemaining(state: GameState | null, offset: number): number {
  const adv = state?.autoAdvance;
  const calc = useCallback(() => {
    if (!adv) return 0;
    if (adv.paused || adv.deadline == null) return adv.remaining;
    return Math.max(0, adv.deadline - (Date.now() + offset));
  }, [adv, offset]);
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (!adv || adv.paused) return;
    const id = window.setInterval(() => setLeft(calc()), 100);
    return () => window.clearInterval(id);
  }, [calc, adv]);
  return left;
}
