import { DARK, LIGHT, theme as brandTheme } from "@hashdrop/brand";
import { checkTheme, mountTheme, type Theme, themeCss } from "huet";
import { createStore, useStore } from "./store.ts";

export type Mode = "light" | "dark" | "system";
const root = document.documentElement;
const systemDark = matchMedia("(prefers-color-scheme: dark)");

function saved(): Theme {
  try {
    const t: unknown = JSON.parse(localStorage.getItem("hd:theme") ?? "null");
    if (t) {
      checkTheme(t);
      return t as Theme;
    }
  } catch {}
  return brandTheme;
}

const theme = createStore<Theme>(saved());
const mode = createStore<Mode>((root.dataset.mode as Mode) || "system");
export const isDark = createStore(root.classList.contains("dark"));

let mounted: ReturnType<typeof mountTheme> | undefined;
const background = () => (isDark.get() ? DARK : LIGHT);

/** What index.html injects before the first paint next time. */
function remember(t: Theme) {
  const css = themeCss(t, { background: LIGHT, selector: "html" }) + themeCss(t, { background: DARK, selector: "html.dark" });
  let tag = document.getElementById("theme-css");
  if (!tag) document.head.append((tag = Object.assign(document.createElement("style"), { id: "theme-css" })));
  tag.textContent = css;
  try {
    localStorage.setItem("hd:theme-css", css);
  } catch {}
}

export function startTheme() {
  remember(theme.get());
  mounted = mountTheme(document.getElementById("root")!, theme.get(), { background: background() });
  systemDark.addEventListener("change", () => mode.get() === "system" && setMode("system"));
}

export function setMode(m: Mode) {
  mode.set(m);
  isDark.set(m === "dark" || (m === "system" && systemDark.matches));
  root.dataset.mode = m;
  root.classList.toggle("dark", isDark.get());
  mounted?.update(theme.get(), { background: background() });
  try {
    if (m === "system") localStorage.removeItem("hd:mode");
    else localStorage.setItem("hd:mode", m);
  } catch {}
}

export function setTheme(t: Theme) {
  theme.set(t);
  mounted?.update(t, { background: background() });
  remember(t);
  try {
    if (t === brandTheme) localStorage.removeItem("hd:theme");
    else localStorage.setItem("hd:theme", JSON.stringify(t));
  } catch {}
}
export const resetTheme = () => setTheme(brandTheme);
export const useMode = () => useStore(mode);
export const useTheme = () => useStore(theme);
export const useIsDark = () => useStore(isDark);
export { brandTheme };
