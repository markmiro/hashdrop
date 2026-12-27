export const REPO = "https://github.com/markmiro/hashdrop";
export const ISSUES = `${REPO}/issues`;

/**
 * A relative link from the page at `from` (`Astro.url.pathname`) to `to`, such as "docs/".
 * The 404 page is served at any depth, so it links from the site's base instead.
 */
export function link(from: string, to: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
  if (/\/404(\.html)?\/?$/.test(from)) return base + to;
  const depth = from.slice(base.length).split("/").filter(Boolean).length;
  return ("../".repeat(depth) || "./") + to;
}
