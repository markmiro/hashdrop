import { defineConfig } from "@playwright/test";

/** Unusual on purpose, and never shared: a common port may belong to another project. */
const port = 47913;
export default defineConfig({
  testDir: "e2e",
  // Those need an IPFS node: pnpm e2e:updates.
  testIgnore: "updates*",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 5,
  timeout: 30_000,
  reporter: "line",
  outputDir: "node_modules/.e2e",
  use: { baseURL: `http://127.0.0.1:${port}/`, viewport: { width: 1280, height: 800 }, actionTimeout: 8_000 },
  // The real build, with the test pages left in.
  webServer: [{
    command: `vite build --outDir node_modules/.test-app --emptyOutDir --logLevel error && vite preview --outDir node_modules/.test-app --port ${port} --strictPort --host 127.0.0.1`,
    env: { TEST_PAGES: "1" }, port, reuseExistingServer: false,
  }, {
    // A local Ethereum with example predictions, for the on-chain flows.
    command: "pnpm --filter @hashdrop/contracts chain", port: 8545, reuseExistingServer: true,
  }],
});
