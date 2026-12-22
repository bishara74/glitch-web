import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** `pnpm test:db`: the database tests on a real local Supabase stack, through SUPABASE_DB_URL. */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(
        new URL("./node_modules/next/dist/compiled/server-only/empty.js", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.db.test.ts"],
    env: { DB_TESTS_ON: "supabase" },
    // All files share one database, so they take turns.
    fileParallelism: false,
  },
});
