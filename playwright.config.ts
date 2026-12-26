import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { webServerEnv } from "./tests/e2e/test-env";

// Each specialist works in its own copy of the project. A port per copy keeps
// one agent's tests from running against another agent's app. The main folder uses
// 3090, out of the way of a developer's own `pnpm dev` on 3000.
function portForThisCopy(): number {
  if (process.env.PORT) return Number(process.env.PORT);
  if (!/[\\/]worktrees[\\/]/.test(__dirname)) return 3090;
  return 3100 + (createHash("sha256").update(__dirname).digest().readUInt16BE(0) % 500);
}

const port = portForThisCopy();
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL, trace: "on-first-retry" },
  webServer: {
    command: "pnpm build && pnpm start",
    url: baseURL,
    env: { ...webServerEnv(process.env), NEXT_PUBLIC_SITE_URL: baseURL, PORT: String(port) },
    // A server that is already running may hold real keys, so never test against it.
    reuseExistingServer: false,
    timeout: 180_000,
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    {
      name: "desktop",
      // Phones only. Skipping inside the file is not enough: Playwright still runs the beforeAll and
      // afterAll of skipped tests, which would change the phones' stations under them.
      testIgnore: "**/book-live.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
});
