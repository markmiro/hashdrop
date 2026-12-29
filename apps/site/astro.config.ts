import mdx from "@astrojs/mdx";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";

export default defineConfig({
  // Only the social card needs a full address. Set SITE_URL when the site has one.
  site: process.env.SITE_URL,
  trailingSlash: "always",
  devToolbar: { enabled: false },
  // On IPFS the site sits at an address nobody knows at build time, so pages can't point at
  // "/_astro/…". Styles and scripts go inside each page and links are relative (src/lib/links.ts).
  build: { inlineStylesheets: "always" },
  markdown: { syntaxHighlight: false },
  vite: { plugins: [tailwindcss()] },
  integrations: [
    mdx(),
    {
      name: "test-pages",
      hooks: {
        "astro:config:setup": ({ command, injectRoute }) => {
          if (command === "dev") injectRoute({ pattern: "/test", entrypoint: "./src/dev/test.astro" });
        },
      },
    },
  ],
});
