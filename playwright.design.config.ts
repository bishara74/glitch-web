import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/** `pnpm design:compare`: our screens beside the approved pictures. Not part of `pnpm test:e2e`. */
export default defineConfig({
  use: { baseURL: base.use?.baseURL },
  webServer: base.webServer,
  testDir: "tests/design",
  testMatch: "compare.spec.ts",
  globalTeardown: "./tests/design/coverage.ts",
  fullyParallel: true,
  workers: 2,
  reporter: "list",
});
