import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

/** `SINGLE=1` puts everything in one HTML file that runs from disk. */
const single = !!process.env.SINGLE;

export default defineConfig({
  // Relative, so the same build works at /ipfs/<cid>/, on a domain, and on a gateway subdomain.
  base: "./",
  plugins: [react(), tailwindcss(), single && viteSingleFile({ removeViteModuleLoader: true })],
  define: { __TEST_PAGES__: JSON.stringify(process.env.NODE_ENV !== "production" || !!process.env.TEST_PAGES) },
  build: { outDir: single ? "dist-single" : "dist", target: "es2023", chunkSizeWarningLimit: 700 },
  server: { port: 5173 },
});
