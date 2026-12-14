import { motion, AnimatePresence } from "motion/react";
import { ArrowUpFilled, ArrowDownFilled, FireFilled } from "@fluentui/react-icons";
import type { LeaderRow } from "../lib/types";
import { ordinal } from "../lib/meta";
import { Num } from "./AnimatedNumber";

export function Leaderboard({ rows, limit = 10, showDelta = true, highlight }: {
  rows: LeaderRow[];
  limit?: number;
  showDelta?: boolean;
  highlight?: string;
}) {
  const top = rows.slice(0, limit);
  const best = Math.max(1, ...top.map((r) => r.score));
  return (
    <ol className="leaderboard">
      <AnimatePresence initial={true}>
        {top.map((r, i) => {
          const moved = r.prevRank ? r.prevRank - r.rank : 0;
          return (
            <motion.li key={r.id} layout initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 28, delay: i * 0.05 }}
              className={`lb-row ${r.id === highlight ? "me" : ""} rank-${r.rank}`}>
              <span className="lb-rank">{r.rank}</span>
              <span className="lb-avatar">{r.avatar}</span>
              <span className="lb-name">
                <span className="lb-name-text">{r.name}</span>
                {r.streak >= 3 && <span className="lb-streak" title={`${r.streak} in a row`}><FireFilled />{r.streak}</span>}
              </span>
              {moved !== 0 && (
                <span className={`lb-move ${moved > 0 ? "up" : "down"}`}>
                  {moved > 0 ? <ArrowUpFilled /> : <ArrowDownFilled />}{Math.abs(moved)}
                </span>
              )}
              {showDelta && r.delta !== 0 && <span className={`lb-delta ${r.delta < 0 ? "neg" : ""}`}>{r.delta > 0 ? "+" : ""}{r.delta}</span>}
              <span className="lb-score">
                <span className="lb-scorebar" style={{ width: `${(Math.max(0, r.score) / best) * 100}%` }} />
                <b><Num value={r.score} duration={900} /></b>
              </span>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ol>
  );
}

export function Podium({ rows }: { rows: LeaderRow[] }) {
  const order = [rows[1], rows[0], rows[2]];
  return (
    <div className="podium">
      {order.map((r, i) => {
        if (!r) return <div key={i} className="podium-slot empty" />;
        const place = [2, 1, 3][i];
        return (
          <motion.div key={r.id} className={`podium-slot place-${place}`}
            initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 120, damping: 14, delay: [1.2, 2.2, 0.4][i] }}>
            <div className="podium-avatar">{r.avatar}</div>
            <div className="podium-name">{r.name}</div>
            <div className="podium-score"><Num value={r.score} fromZero duration={1400} /></div>
            <div className="podium-block"><span>{ordinal(r.rank)}</span></div>
          </motion.div>
        );
      })}
    </div>
  );
}
