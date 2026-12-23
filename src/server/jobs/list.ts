import type { Job } from "./tick";

/** Does nothing. Its row in `gg_sync_state` moves every 30 seconds for as long as the clock runs. */
const clock: Job = { name: "clock", everySeconds: 30, run: async () => {} };

/** Every job the tick runs. They run at the same time, so none may count on another's result. */
export const jobs: readonly Job[] = [clock];
