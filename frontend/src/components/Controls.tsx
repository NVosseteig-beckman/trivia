import { seasonTheme } from "../lib/theme";
import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, SETTINGS, type SettingDef } from "../lib/meta";
import type { SetFormat, Settings } from "../lib/types";

/**
 * A number box that can be cleared and retyped. While focused it keeps its own text, so deleting the last digit or
 * typing "6" on the way to "60" isn't snapped to a default or a minimum; valid numbers are passed up as you type and
 * the value is clamped to min/max when you leave the box (or press Enter). An empty box reverts to the last value.
 */
export function NumberInput({ value, onChange, min, max, step, className, placeholder }: {
  value: number | undefined;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  className?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  return (
    <input type="number" inputMode="decimal" min={min} max={max} step={step} className={className} placeholder={placeholder}
      value={draft ?? (value === undefined || Number.isNaN(value) ? "" : String(value))}
      onFocus={() => setDraft(value === undefined || Number.isNaN(value) ? "" : String(value))}
      onChange={(e) => {
        const text = e.target.value;
        setDraft(text);
        const n = Number(text);
        if (text.trim() !== "" && Number.isFinite(n)) onChange(n);
      }}
      onBlur={() => {
        const n = Number(draft);
        if (draft !== null && draft.trim() !== "" && Number.isFinite(n) && clamp(n) !== n) onChange(clamp(n));
        setDraft(null);
      }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}

export function Toggle({ checked, onChange, label, help, disabled }: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: React.ReactNode;
  help?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`toggle ${disabled ? "disabled" : ""}`}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle-track"><span className="toggle-thumb" /></span>
      <span className="toggle-text">
        <span>{label}</span>
        {help && <small>{help}</small>}
      </span>
    </label>
  );
}

function SettingField({ def, value, onChange, inherited }: {
  def: SettingDef;
  value: unknown;
  onChange: (v: unknown) => void;
  inherited?: boolean;
}) {
  if (def.kind === "bool")
    return <Toggle checked={!!value} onChange={onChange} label={def.label} help={def.help} />;
  if (def.kind === "select")
    return (
      <label className="field">
        <span className="field-label">{def.label}</span>
        <select value={String(value)} onChange={(e) => {
          const opt = def.options!.find(([v]) => String(v) === e.target.value);
          onChange(opt ? opt[0] : e.target.value);
        }}>
          {def.options!.map(([v, label]) => <option key={String(v)} value={String(v)}>{label}</option>)}
        </select>
      </label>
    );
  return (
    <label className="field">
      <span className="field-label">{def.label}</span>
      <span className="input-unit">
        <NumberInput min={def.min} max={def.max} step={def.step} value={value as number | undefined}
          className={inherited ? "inherited" : ""} onChange={onChange} />
        {def.unit && <span>{def.unit}</span>}
      </span>
    </label>
  );
}

/** Game options rendered from the SETTINGS schema, grouped. */
export function SettingsForm({ value, onChange, format = "sequence", compact }: {
  value: Settings;
  onChange: (s: Settings) => void;
  format?: SetFormat;
  compact?: boolean;
}) {
  const defs = SETTINGS.filter((d) => (!d.formats || d.formats.includes(format)) && (!d.seasonal || seasonTheme()));
  const groups = [...new Set(defs.map((d) => d.group))];
  return (
    <div className={`settings-form ${compact ? "compact" : ""}`}>
      {groups.map((g) => (
        <fieldset key={g}>
          <legend>{g}</legend>
          {defs.filter((d) => d.group === g).map((d) => (
            <SettingField key={d.key} def={d} value={value[d.key] ?? DEFAULT_SETTINGS[d.key]}
              onChange={(v) => onChange({ ...value, [d.key]: v ?? DEFAULT_SETTINGS[d.key] })} />
          ))}
        </fieldset>
      ))}
    </div>
  );
}

/** Per-question overrides in the designer: each setting is "Game default" unless switched on. */
export function OverridesForm({ value, onChange }: {
  value: Partial<Record<string, number | boolean>>;
  onChange: (v: Partial<Record<string, number | boolean>>) => void;
}) {
  const defs = SETTINGS.filter((d) => d.perQuestion);
  return (
    <div className="overrides">
      {defs.map((d) => {
        const on = value[d.key] !== undefined;
        return (
          <div key={d.key} className={`override ${on ? "on" : ""}`}>
            <label className="override-switch">
              <input type="checkbox" checked={on} onChange={(e) => {
                const next = { ...value };
                if (e.target.checked) next[d.key] = DEFAULT_SETTINGS[d.key] as number | boolean;
                else delete next[d.key];
                onChange(next);
              }} />
              <span>{d.label}</span>
            </label>
            {on && (d.kind === "bool" ? (
              <select value={value[d.key] ? "1" : "0"} onChange={(e) => onChange({ ...value, [d.key]: e.target.value === "1" })}>
                <option value="1">On</option>
                <option value="0">Off</option>
              </select>
            ) : (
              <span className="input-unit">
                <NumberInput min={d.min} max={d.max} step={d.step} value={Number(value[d.key])}
                  onChange={(n) => onChange({ ...value, [d.key]: n })} />
                {d.unit && <span>{d.unit}</span>}
              </span>
            ))}
            {!on && <span className="muted small">Game default</span>}
          </div>
        );
      })}
    </div>
  );
}

export function Toast({ message, onDone, tone = "error" }: { message: string | null; onDone: () => void; tone?: "error" | "info" }) {
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(onDone, 3500);
    return () => window.clearTimeout(t);
  }, [message, onDone]);
  if (!message) return null;
  return <div className={`toast toast-${tone}`} role="status">{message}</div>;
}

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; tone: "error" | "info" } | null>(null);
  return {
    show: (text: string, tone: "error" | "info" = "info") => setMsg({ text, tone }),
    node: <Toast message={msg?.text ?? null} tone={msg?.tone} onDone={() => setMsg(null)} />,
  };
}

export function ConnectionBanner({ status }: { status: string }) {
  if (status === "open") return null;
  if (status === "connecting") return <div className="conn-banner">Connecting…</div>;
  if (status === "reconnecting") return <div className="conn-banner warn">Reconnecting…</div>;
  return null;
}
