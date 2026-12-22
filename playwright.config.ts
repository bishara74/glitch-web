import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";

// Each specialist works in its own copy of the project. A port per copy keeps
// one agent's tests from running against another agent's app.
function portForThisCopy(): number {
  if (process.env.PORT) return Number(process.env.PORT);
  if (!/[\\/]worktrees[\\/]/.test(__dirname)) return 3000;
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
    env: { PORT: String(port) },
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [
    { name: "phone", use: { ...devices["Pixel 7"] } },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
});
