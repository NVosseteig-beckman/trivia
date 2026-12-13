import { APP_NAME } from "../lib/meta";

export function AtomMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="atom-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <g fill="none" stroke="currentColor" strokeWidth="4">
        <ellipse cx="32" cy="32" rx="26" ry="10" />
        <ellipse cx="32" cy="32" rx="26" ry="10" transform="rotate(60 32 32)" />
        <ellipse cx="32" cy="32" rx="26" ry="10" transform="rotate(-60 32 32)" />
      </g>
      <circle cx="32" cy="32" r="6.5" fill="var(--bc-red)" />
    </svg>
  );
}

/** Wordmark: Montserrat Bold in black with the red-nucleus mark (ID guide, Product Labeling). */
export function Wordmark({ size = "md" }: { size?: "sm" | "md" | "lg" | "xl" }) {
  return (
    <span className={`wordmark wordmark-${size}`}>
      <AtomMark size={size === "xl" ? 64 : size === "lg" ? 44 : size === "md" ? 30 : 22} />
      <span>{APP_NAME}</span>
    </span>
  );
}

/** The horizontal silver accent bar that runs along the bottom of every BCLS instrument. */
export function SilverBar({ children }: { children?: React.ReactNode }) {
  return <footer className="silver-bar">{children}</footer>;
}
