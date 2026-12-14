import { APP_NAME } from "../lib/meta";

/** Wordmark: the app name in Montserrat Bold (no logo mark). */
export function Wordmark({ size = "md" }: { size?: "sm" | "md" | "lg" | "xl" }) {
  return (
    <span className={`wordmark wordmark-${size}`}>
      <span>{APP_NAME}</span>
    </span>
  );
}

/** The horizontal silver accent bar that runs along the bottom of every BCLS instrument. */
export function SilverBar({ children }: { children?: React.ReactNode }) {
  return <footer className="silver-bar">{children}</footer>;
}
