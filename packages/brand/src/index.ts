import type { Theme } from "huet";

export const NAME = "HashDrop";

/** Ink on paper. The same ramp runs both ways: `background: 1` is light, `0` is dark. */
export const theme: Theme = {
  neutral: ["#1b2329", "#fbfaf7"],
  colors: { blue: "#2f6fb0", green: "#2f7d5b", red: "#b8453c", yellow: "#b98a2b" },
};

export const LIGHT = 1;
export const DARK = 0;

// ---------------------------------------------------------------- the drop mark

const RADII = [14, 23, 32, 41];
const STROKE = 6;
const STEP = 360 / 16;
const GAP = 4;

const round = (n: number) => Math.round(n * 1000) / 1000;

/** One arc for segment 0 of a ring; the others are rotations of it. */
export function segmentPath(radius: number, from = GAP / 2, to = STEP - GAP / 2): string {
  const at = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${round(50 + radius * Math.sin(a))} ${round(50 - radius * Math.cos(a))}`;
  };
  return `M${at(from)}A${radius} ${radius} 0 0 1 ${at(to)}`;
}

/** Which of the 64 segments are on for a root: `[ring, segment]` pairs. */
export function markSegments(root: string): [ring: number, segment: number][] {
  const hex = root.replace(/^0x/, "").slice(0, 16).padEnd(16, "0");
  const on: [number, number][] = [];
  for (let i = 0; i < 64; i++) {
    const nibble = parseInt(hex[i >> 2]!, 16);
    if (nibble & (8 >> (i & 3))) on.push([i >> 4, i % 16]);
  }
  return on;
}

/** The inside of the mark's `<svg viewBox="0 0 100 100">`, drawn in `currentColor`. */
export function markPaths(root: string): string {
  const d = markSegments(root)
    .map(([ring, seg]) => segmentPath(RADII[ring]!, seg * STEP + GAP / 2, (seg + 1) * STEP - GAP / 2))
    .join("");
  return `<circle cx="50" cy="50" r="5" fill="currentColor"/><path d="${d}" fill="none" stroke="currentColor" stroke-width="${STROKE}"/>`;
}

export const markSvg = (root: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${markPaths(root)}</svg>`;

// ---------------------------------------------------------------- the logo

/** A drop landing: a dot and two broken ripples. Same construction as the drop mark, bolder. */
export const logoPaths = `<circle cx="50" cy="50" r="11" fill="currentColor"/><path d="${segmentPath(25, 24, 156)}${segmentPath(25, 204, 336)}${segmentPath(41, -66, 66)}${segmentPath(41, 114, 246)}" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round"/>`;
export const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${logoPaths}</svg>`;
