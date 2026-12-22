/**
 * Runs once when the server starts, not during `next build`, so a missing
 * variable stops the server at once instead of failing on the first booking.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { stopUnlessEnvIsRight } = await import("./instrumentation-node");
    stopUnlessEnvIsRight();
  }
}
