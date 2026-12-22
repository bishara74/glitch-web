import { serverEnv } from "@/lib/env";

/**
 * Ends the process when the environment is wrong. Throwing is not enough:
 * `next start` logs an error thrown at start and keeps running.
 */
export function stopUnlessEnvIsRight(): void {
  try {
    serverEnv();
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Environment check failed");
    process.exit(1);
  }
}
