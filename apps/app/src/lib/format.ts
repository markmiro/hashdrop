const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });
const short = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const full = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });
const rel = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

export const formatDay = (d: Date | number | string) => day.format(new Date(d));
export const formatShort = (d: Date | number | string) => short.format(new Date(d));
export const formatTime = (d: Date | number | string) => full.format(new Date(d));

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [["year", 31557600], ["month", 2629800], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];
export function formatRelative(d: Date | number | string, now = Date.now()) {
  const s = (new Date(d).getTime() - now) / 1000;
  for (const [unit, n] of UNITS) if (Math.abs(s) >= n) return rel.format(Math.trunc(s / n), unit);
  return s < 0 ? "just now" : "in less than a minute";
}

export function formatSize(n: number) {
  if (n < 1000) return `${n} B`;
  for (const [u, k] of [["KB", 1e3], ["MB", 1e6], ["GB", 1e9]] as const)
    if (n < k * 1000 || u === "GB") return `${(n / k).toFixed(n / k < 10 ? 1 : 0)} ${u}`;
  return "";
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const shortHex = (h: string, n = 8) => `${h.slice(0, n)}…${h.slice(-4)}`;
