/** Draws the favicon, touch icon and social card from the logo in @hashdrop/brand. Run: pnpm icons */
import { writeFileSync } from "node:fs";
import { logoPaths, NAME, theme } from "@hashdrop/brand";
import sharp from "sharp";

const [ink, paper] = theme.neutral as [string, string];
const out = (name: string) => new URL(`../public/${name}`, import.meta.url).pathname;
const logo = (x: number, y: number, size: number) => `<g transform="translate(${x} ${y}) scale(${size / 100})">${logoPaths}</g>`;
const png = (svg: string, name: string) => sharp(Buffer.from(svg)).png({ compressionLevel: 9, palette: true }).toFile(out(name));

writeFileSync(
  out("favicon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>svg{color:${ink}}@media(prefers-color-scheme:dark){svg{color:${paper}}}</style>${logoPaths}</svg>`,
);
// No way to follow dark mode in a PNG, so it carries its own background.
const tile = (size: number, radius: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100" color="${ink}"><rect width="100" height="100" rx="${radius}" fill="${paper}"/>${logo(14, 14, 72)}</svg>`;
await png(tile(48, 20), "favicon.png");
await png(tile(180, 0), "apple-touch-icon.png");
await png(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" color="${ink}" font-family="Helvetica Neue, Arial, sans-serif">
    <rect width="1200" height="630" fill="${paper}"/>${logo(84, 84, 96)}
    <text x="204" y="148" font-size="46" font-weight="600" fill="${ink}">${NAME}</text>
    <g font-size="76" font-weight="600" letter-spacing="-1.5" fill="${ink}">
      <text x="88" y="360">Prove you had a document</text><text x="88" y="452">on a date, without showing it</text>
    </g></svg>`,
  "social-card.png",
);
