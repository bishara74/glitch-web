import { createInterface } from "node:readline/promises";
import { SpikeStop } from "./target";

export type Ask = {
  /** False when nobody can answer, for example when the output goes to a file. */
  isTerminal: boolean;
  question(text: string): Promise<string>;
};

/** Asks on the terminal. Ctrl+C there calls `stop`. */
export function terminalAsk(stop: () => void, signal: AbortSignal): Ask {
  const isTerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  return {
    isTerminal,
    async question(text) {
      if (!isTerminal) return "";
      const lines = createInterface({ input: process.stdin, output: process.stdout });
      lines.on("SIGINT", stop);
      // Without this, a closed input (Ctrl+Z, Ctrl+D) would end the program before the clean-up.
      const closed = new Promise<never>((_, reject) => {
        lines.once("close", () => reject(new SpikeStop("Stopped.")));
      });
      closed.catch(() => undefined);
      try {
        return (await Promise.race([lines.question(text, { signal }), closed])).trim();
      } catch {
        throw new SpikeStop("Stopped.");
      } finally {
        lines.close();
      }
    },
  };
}
