/** A phone or tablet: touch-first, and not something you'd plug into a projector to show a second window. */
export function isHandheld() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(hover: none) and (pointer: coarse)").matches || window.innerWidth < 700;
}
