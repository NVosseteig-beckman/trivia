import { motion } from "motion/react";
import { EyeRegular } from "@fluentui/react-icons";
import type { BoardColumn } from "../lib/types";

/**
 * The category board. Clickable when onPick is given (host, or the player whose turn it is).
 * - onHover reports the open tile under the pointer (the host's hover is mirrored on the big screen).
 * - spotlight highlights a tile for the room (the big screen showing what the host is pointing at).
 * - onReview makes played tiles clickable so the host can look back at them.
 */
export function BoardGrid({ board, onPick, size = "lg", active, onHover, spotlight, onReview }: {
  board: BoardColumn[];
  onPick?: (index: number) => void;
  size?: "lg" | "md" | "sm";
  active?: number;
  onHover?: (index: number | null) => void;
  spotlight?: number | null;
  onReview?: (index: number) => void;
}) {
  const rows = Math.max(...board.map((c) => c.tiles.length));
  return (
    <div className={`board board-${size}`} style={{ gridTemplateColumns: `repeat(${board.length}, minmax(0, 1fr))` }}
      onMouseLeave={() => onHover?.(null)}>
      {board.map((col) => (
        <div key={col.name} className="board-head">{col.name}</div>
      ))}
      {Array.from({ length: rows }).map((_, r) =>
        board.map((col) => {
          const t = col.tiles[r];
          if (!t) return <div key={`${col.name}-${r}`} className="board-tile none" />;
          const open = t.state === "open";
          const reviewable = !open && !!onReview;
          const lit = spotlight === t.index && open;
          return (
            <button key={t.index}
              className={`board-tile ${t.state} ${active === t.index ? "active" : ""} ${lit ? "spotlight" : ""} ${reviewable ? "reviewable" : ""}`}
              disabled={open ? !onPick : !reviewable}
              onClick={() => (open ? onPick?.(t.index) : onReview?.(t.index))}
              onMouseEnter={() => onHover?.(open ? t.index : null)}
              onFocus={() => onHover?.(open ? t.index : null)}
              title={reviewable ? "Look back at this question" : undefined}
              aria-label={`${col.name} for ${t.points}${open ? "" : reviewable ? " (played: view it)" : " (taken)"}`}>
              {open ? t.points : reviewable ? <span className="tile-review"><EyeRegular /> {t.points}</span> : ""}
              {lit && <motion.span layoutId="board-spotlight" className="tile-spotlight" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
            </button>
          );
        }),
      )}
    </div>
  );
}
