/**
 * Seasonal look.
 *  - The season: the server decides for everyone (TRIVIA_THEME: "auto", "off" or a theme name); "auto" turns the
 *    winter theme on from December through February. `?theme=<name>` previews a theme in this browser
 *    (`?theme=off` forces it off, `?theme=` goes back to the server's choice).
 *  - The look: within that season, each game's host can switch the holiday theme or just the falling snow off
 *    (game settings holidayTheme / snowfall). Pages outside a game follow this browser's last host choice.
 */
export const THEMES = ["candy", "frost", "lodge", "alpine"] as const;
export type Theme = (typeof THEMES)[number];
export const WINTER_THEME: Theme = "alpine";
const KEY = "trivia:themePreview";

export interface Look { holiday: boolean; snow: boolean }

let season: Theme | null = null;
let look: Look = { holiday: true, snow: true };
const listeners = new Set<() => void>();

function pick(setting: string | null | undefined): Theme | null {
  if (!setting || setting === "auto") return [11, 0, 1].includes(new Date().getMonth()) ? WINTER_THEME : null;
  return (THEMES as readonly string[]).includes(setting) ? (setting as Theme) : null;
}

function render() {
  const root = document.documentElement;
  const theme = look.holiday ? season : null;
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  if (theme && !look.snow) root.dataset.snow = "off";
  else delete root.dataset.snow;
  listeners.forEach((f) => f());
}

/** The theme the season would use (whether or not this game has it switched off), or null out of season. */
export const seasonTheme = () => season;

/** Apply a game's (or the host's) holiday choices. */
export function setLook(next: Partial<Look> | undefined) {
  if (!next) return;
  const merged = { ...look, ...next };
  if (merged.holiday === look.holiday && merged.snow === look.snow) return;
  look = merged;
  render();
}

export function onThemeChange(f: () => void) {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

export function initTheme(defaults?: Partial<Look>) {
  if (defaults) look = { ...look, ...defaults };
  const param = new URLSearchParams(location.search).get("theme");
  try {
    if (param !== null) param ? localStorage.setItem(KEY, param) : localStorage.removeItem(KEY);
  } catch { /* private mode */ }
  let preview: string | null = null;
  try { preview = localStorage.getItem(KEY); } catch { /* ignore */ }
  if (preview) {
    season = preview === "off" ? null : pick(preview);
    return render();
  }
  season = pick("auto"); // right away, so there's no flash
  render();
  fetch("/api/config").then((r) => r.json()).then((c) => { season = pick(c.theme); render(); }).catch(() => {});
}
