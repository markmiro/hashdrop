import { defineConfig, devices } from "@playwright/test";

/** `pnpm e2e:updates`: two real versions of the app on an IPFS node on this computer, with every outside network cut off. */
export default defineConfig({
  testDir: ".",
  testMatch: "updates*.spec.ts",
  globalSetup: "./updates.setup.ts",
  outputDir: "../test-results/updates",
  fullyParallel: true,
  timeout: 60_000,
  reporter: "list",
  // West of Greenwich, where a date written in UTC would come out a day early.
  use: { trace: "retain-on-failure", timezoneId: "America/Los_Angeles" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"], grep: /@every/ },
    { name: "webkit", use: devices["Desktop Safari"], grep: /@every/ },
  ],
});
