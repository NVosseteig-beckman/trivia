import { useState } from "react";
import type { AvatarGroup } from "../lib/types";

/** While the winter theme is on, holiday avatars come first; otherwise they're the last tab. */
export function orderedGroups(groups: AvatarGroup[] | undefined, flat: string[] | undefined): AvatarGroup[] {
  const all = groups?.length ? groups : flat?.length ? [{ id: "all", label: "All", avatars: flat }] : [];
  const holiday = !!document.documentElement.dataset.theme;
  return [...all].sort((a, b) => (a.id === "holiday" ? (holiday ? -1 : 1) : 0) - (b.id === "holiday" ? (holiday ? -1 : 1) : 0));
}

/** A starting avatar for someone new: from the first (featured) group. */
export function defaultAvatar(groups: AvatarGroup[]) {
  const first = groups[0]?.avatars ?? [];
  return first[Math.floor(Math.random() * first.length)] ?? "🧪";
}

export function AvatarPicker({ groups, value, onPick, small }: {
  groups: AvatarGroup[]; value: string; onPick: (a: string) => void; small?: boolean;
}) {
  const [tab, setTab] = useState(() => (groups.find((g) => g.avatars.includes(value)) ?? groups[0])?.id);
  const current = groups.find((g) => g.id === tab) ?? groups[0];
  if (!current) return null;
  return (
    <div className={`avatar-picker ${small ? "small" : ""}`}>
      {groups.length > 1 && (
        <div className="seg avatar-tabs" role="tablist">
          {groups.map((g) => (
            <button type="button" key={g.id} role="tab" aria-selected={g.id === current.id} className={g.id === current.id ? "on" : ""}
              onClick={() => setTab(g.id)}>{g.label}</button>
          ))}
        </div>
      )}
      <div className={`avatar-grid ${small ? "small" : ""}`} role="tabpanel">
        {current.avatars.map((a) => (
          <button type="button" key={a} className={`avatar-btn ${a === value ? "on" : ""}`} aria-pressed={a === value} onClick={() => onPick(a)}>{a}</button>
        ))}
      </div>
    </div>
  );
}
