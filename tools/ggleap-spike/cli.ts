/** `pnpm spike <name>`, `pnpm spike list`, `pnpm spike cleanup` and `pnpm gg:contract`. */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { realTime } from "../../src/server/ggleap/deps";
import { terminalAsk } from "./ask";
import { runContract } from "./contract";
import { runCleanUp, runSpike } from "./run";
import type { Folders, World } from "./setup";
import { spikes } from "./spikes";
import { readTarget, SpikeStop } from "./target";

const HELP = `
  pnpm spike list                 the spikes and what they change
  pnpm spike S1                   runs one
  pnpm spike cleanup              removes what an interrupted run left

  --pc="PC 1"  --console="PS5 1"  --customer=glitch_test  --minutes=10
`;

function foldersFor(isLocal: boolean): Folders {
  // Answers of the fake must never be taken for real ones.
  if (isLocal) {
    const base = join(tmpdir(), "glitch-spikes-fake");
    return { raw: join(base, "raw"), clean: join(base, "clean"), state: join(base, "state") };
  }
  const base = join(process.cwd(), "fixtures", "ggleap");
  const raw = join(base, "raw-private");
  return { raw, clean: base, state: join(raw, "state") };
}

function makeWorld(): World {
  const target = readTarget(process.env);
  const stop = new AbortController();
  const onStop = () => {
    if (stop.signal.aborted) return;
    console.log("\nStopping. The clean-up comes first, please wait.");
    stop.abort();
  };
  process.on("SIGINT", onStop);
  process.on("SIGTERM", onStop);
  return {
    target,
    send: (request) => fetch(request),
    time: realTime,
    ask: terminalAsk(onStop, stop.signal),
    print: (text) => console.log(text),
    signal: stop.signal,
    folders: foldersFor(target.isLocal),
  };
}

function list(): void {
  for (const { name, question, changes, minutes } of spikes) {
    console.log(`${name.padEnd(4)} ${question}\n     Changes: ${changes}. About ${minutes} min.`);
  }
}

async function main(): Promise<boolean> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      pc: { type: "string" },
      console: { type: "string" },
      customer: { type: "string" },
      minutes: { type: "string" },
    },
  });
  const [name = "help"] = positionals;
  const minutes = values.minutes === undefined ? undefined : Number(values.minutes);
  if (minutes !== undefined && !(minutes > 0 && minutes <= 240)) {
    throw new SpikeStop("--minutes must be a number from 1 to 240.");
  }
  if (name === "help") console.log(HELP);
  else if (name === "list") list();
  else if (name === "cleanup") return runCleanUp(makeWorld());
  else if (name === "contract") return runContract(makeWorld(), values.customer);
  else {
    const spike = spikes.find((item) => item.name === name.toUpperCase());
    if (!spike) throw new SpikeStop(`There is no spike "${name}". Try: pnpm spike list`);
    return runSpike(makeWorld(), spike, { ...values, minutes });
  }
  return true;
}

main().then(
  (isFine) => {
    process.exitCode = isFine ? 0 : 1;
  },
  (error: unknown) => {
    // Never the whole error: a message we do not know could hold anything.
    const isKnown = error instanceof SpikeStop;
    const code = error instanceof Error && "code" in error ? ` ${String(error.code)}` : "";
    console.error(
      `\n${isKnown ? error.message : `The script failed (${String((error as Error)?.name)}${code}).`}`,
    );
    process.exitCode = 1;
  },
);
