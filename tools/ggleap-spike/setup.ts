import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";
import { createCall } from "../../src/server/ggleap/client";
import { sleepUntil, type GgleapDeps } from "../../src/server/ggleap/deps";
import { createSend } from "../../src/server/ggleap/send";
import { createGetToken } from "../../src/server/ggleap/token";
import type { Ask } from "./ask";
import { createCalls } from "./calls";
import { FakeCenter } from "./fake-center";
import { Gate } from "./gate";
import { Journal, readState, writeSafely } from "./journal";
import { limiterState, memoryStore, noCalls } from "./memory-store";
import { Recorder } from "./recorder";
import { SpikeStop, type Target } from "./target";

/** What a run needs from outside. Tests bring their own. */
export type World = {
  target: Target;
  send: (request: Request) => Promise<Response>;
  time: Pick<GgleapDeps, "now" | "sleep" | "startTimer" | "random">;
  ask: Ask;
  print: (text: string) => void;
  /** Aborted by Ctrl+C. */
  signal: AbortSignal;
  folders: Folders;
};
export type Folders = { raw: string; clean: string; state: string };

/** One run at a time: two would write over each other's list of things to clean up. */
export function lock(folder: string): () => void {
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "running");
  const take = () => {
    const handle = openSync(file, "wx");
    writeSync(handle, String(process.pid));
    closeSync(handle);
  };
  try {
    take();
  } catch {
    if (isAlive(Number(readFileSync(file, "utf8")))) {
      throw new SpikeStop(
        "Another spike is running. Wait until it is done. If there is none, because the computer " +
          `stopped in the middle, delete this file and run \`pnpm spike cleanup\`:\n  ${file}`,
      );
    }
    rmSync(file, { force: true });
    take();
  }
  return () => rmSync(file, { force: true });
}

function isAlive(pid: number): boolean {
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0); // 0 only asks whether it is there.
    return true;
  } catch {
    return false;
  }
}

/** The client, the gate, the journal and the recorder of one run. */
export async function setUp(world: World, rawFolder: string | null) {
  const { target, print, folders } = world;
  const fake = target.isLocal ? new FakeCenter(target, world.send) : null;
  const time = { ...world.time };
  // The fake moves its own clock, so nobody has to wait there.
  if (fake) {
    await fake.sync();
    Object.assign(time, { now: fake.now, sleep: fake.sleep });
  }

  const journal = new Journal(join(folders.state, "to-clean-up.json"), time.now);
  const gate = new Gate(journal);
  const recorder = new Recorder({
    send: world.send,
    now: time.now,
    baseUrl: target.url,
    authToken: target.authToken,
    folder: rawFolder,
  });
  const limiterFile = join(folders.state, "calls.json");
  const stores = memoryStore({
    now: time.now,
    state: readState(limiterFile, limiterState) ?? noCalls(),
    save: (state) => writeSafely(limiterFile, state),
  });
  const depsWith = (store: GgleapDeps["store"]): GgleapDeps => ({
    baseUrl: target.url,
    authToken: target.authToken,
    store,
    fetch: recorder.fetch,
    // The recorder keeps every answer, and the spike says what went wrong.
    log: () => undefined,
    ...time,
  });
  const callsWith = (store: GgleapDeps["store"], signal?: AbortSignal) =>
    createCalls({
      call: createCall(depsWith(store)),
      gate,
      now: time.now,
      sleep: (ms) => sleepUntil(time, ms, signal),
      print,
      signal,
    });

  /** Ends early on Ctrl+C. */
  const sleep = (ms: number) => sleepUntil(time, ms, world.signal);

  return {
    fake,
    time,
    kitTime: { now: time.now, sleep },
    journal,
    gate,
    recorder,
    calls: callsWith(stores.limited, world.signal),
    /** For S2 only: one request, past our own limit, and never sent again. */
    async readOnce(): Promise<void> {
      const deps = depsWith(stores.unlimited);
      const send = createSend(deps);
      const token = await createGetToken(deps, send)("interactive", undefined, world.signal);
      if (!token.ok) return;
      const options = { priority: "interactive", timeoutMs: 8000, signal: world.signal } as const;
      await send("consoles/get-all", {}, { ...options, jwt: token.data });
    },
    /** The clean-up goes on after Ctrl+C. */
    cleanUpCalls: callsWith(stores.limited),
  };
}
