import type { BoardColumn } from "../lib/types";

/** The category board. Clickable when onPick is given (host, or the player whose turn it is). */
export function BoardGrid({ board, onPick, size = "lg", active }: {
  board: BoardColumn[];
  onPick?: (index: number) => void;
  size?: "lg" | "md" | "sm";
  active?: number;
}) {
  const rows = Math.max(...board.map((c) => c.tiles.length));
  return (
    <div className={`board board-${size}`} style={{ gridTemplateColumns: `repeat(${board.length}, minmax(0, 1fr))` }}>
      {board.map((col) => (
        <div key={col.name} className="board-head">{col.name}</div>
      ))}
      {Array.from({ length: rows }).map((_, r) =>
        board.map((col) => {
          const t = col.tiles[r];
          if (!t) return <div key={`${col.name}-${r}`} className="board-tile none" />;
          const open = t.state === "open";
          return (
            <button key={t.index} className={`board-tile ${t.state} ${active === t.index ? "active" : ""}`}
              disabled={!open || !onPick} onClick={() => onPick?.(t.index)}
              aria-label={`${col.name} for ${t.points}${open ? "" : " (taken)"}`}>
              {open ? t.points : ""}
            </button>
          );
        }),
      )}
    </div>
  );
}
