import { theme } from "@hashdrop/brand";
import { themeCss } from "huet";

const variables = (background: number) =>
  new Map([...themeCss(theme, { background }).matchAll(/(--huet-[\w-]+): (#\w+)/g)].map((m) => [m[1]!, m[2]!]));

/**
 * Huet's colors for one surface, light and dark, worked out at build time. `light-dark()` picks
 * by `color-scheme`, so the theme switch only sets that. Huet's `huet-bg-*` classes need a script
 * in the page, so surfaces here are these selectors instead.
 */
function surface(selector: string, light: number, dark: number) {
  const d = variables(dark);
  const vars = [...variables(light)].map(([name, l]) => `${name}:light-dark(${l},${d.get(name)})`);
  return `${selector}{${vars.join(";")};background-color:var(--huet-background);color:var(--huet-90)}`;
}

export const themeStyles = [
  `:root{color-scheme:light dark}:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}`,
  surface(":root", 1, 0),
  surface(".desk", 0.95, 0.05),
  surface("[data-theme-set][aria-pressed=true]", 0.88, 0.15),
  surface(".sheet", 1, 0.12),
  surface(".ink", 0, 1),
].join("");
