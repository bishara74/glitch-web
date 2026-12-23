import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFakeGgleap, DroppedResponseError } from "../fake-ggleap/handler";
import type { World } from "./setup";

export const TOKEN = ["center", "auth", "value", "for", "tests"].join("-");
const BASE = "/production";

export type Sent = { method: string; path: string; body: Record<string, unknown> };

/**
 * A run against the fake that believes it talks to the real ggLeap, so every question is asked.
 * Nothing leaves this process. Time jumps instead of passing.
 */
export function createTestWorld(change: { isLocal?: boolean; answers?: string[] | null } = {}) {
  const { isLocal = false, answers = null } = change;
  const fake = createFakeGgleap({ authToken: TOKEN, sleep: async () => undefined });
  const base = mkdtempSync(join(tmpdir(), "glitch-spike-test-"));
  const printed: string[] = [];
  const sent: Sent[] = [];
  const stop = new AbortController();
  let ahead = 0;
  /** A call that ggLeap carries out only after its answer was given up. */
  let late: { path: string; ms: number } | null = null;
  let landed = 0;
  let onTheWay: { at: number; request: Request }[] = [];
  /** Runs before a call. It may throw, or never come back. */
  let before: (call: Sent) => Promise<void> | void = () => undefined;
  let rewrite: (path: string, body: unknown) => unknown = (_path, body) => body;

  async function control(route: string, body: unknown = {}): Promise<void> {
    const url = `http://fake.test/__control/${route}`;
    const answer = await fake.fetch(
      new Request(url, { method: "POST", body: JSON.stringify(body) }),
    );
    if (!answer.ok) throw new Error(await answer.text());
  }

  const world: World = {
    target: isLocal
      ? { url: "http://localhost:4010", isLocal, host: "localhost:4010", authToken: TOKEN }
      : {
          url: `https://api.ggleap.com${BASE}`,
          isLocal,
          host: "api.ggleap.com",
          authToken: TOKEN,
        },
    async send(request) {
      const url = new URL(request.url);
      const path = url.pathname.replace(isLocal ? "/" : `${BASE}/`, "");
      const text = request.method === "POST" ? await request.clone().text() : "";
      const query = Object.fromEntries(url.searchParams);
      const call = { method: request.method, path, body: text ? JSON.parse(text) : query };
      if (!path.startsWith("__control/")) {
        sent.push(call);
        await before(call);
      }
      const inner = new Request(`http://fake.test/${path}${url.search}`, {
        method: request.method,
        headers: request.headers,
        ...(text && { body: text }),
      });
      if (late?.path === path) {
        onTheWay.push({ at: ahead + late.ms, request: inner });
        late = null;
        throw new TypeError("fetch failed");
      }
      try {
        const answer = await fake.fetch(inner);
        if (answer.status !== 200 || path.startsWith("__control/")) return answer;
        return Response.json(rewrite(path, await answer.json()));
      } catch (error) {
        throw error instanceof DroppedResponseError ? new TypeError("fetch failed") : error;
      }
    },
    time: {
      now: () => Date.now() + ahead,
      async sleep(ms) {
        ahead += ms;
        await control("clock", { advanceSeconds: ms / 1000 });
        const landing = onTheWay.filter(({ at }) => at <= ahead);
        onTheWay = onTheWay.filter(({ at }) => at > ahead);
        for (const { request } of landing) {
          const answer = await fake.fetch(request);
          landed += 1;
          if (!answer.ok) throw new Error(`The late call was refused: ${await answer.text()}`);
        }
      },
      startTimer: () => () => undefined,
      random: () => 0.5,
    },
    ask: {
      isTerminal: answers !== null,
      async question(text) {
        printed.push(text);
        return answers?.shift() ?? "";
      },
    },
    print: (text) => printed.push(text),
    signal: stop.signal,
    folders: { raw: join(base, "raw"), clean: join(base, "clean"), state: join(base, "state") },
  };

  const filesIn = (folder: string): string[] =>
    !existsSync(folder)
      ? []
      : readdirSync(folder).flatMap((name) => {
          const path = join(folder, name);
          return statSync(path).isDirectory() ? filesIn(path) : [path];
        });

  return {
    world,
    control,
    printed,
    sent,
    stop: () => stop.abort(),
    /** The next run in a new process: the same files and the same ggLeap. */
    again: (answers: string[]): World => ({
      ...world,
      signal: new AbortController().signal,
      ask: {
        isTerminal: true,
        async question(text) {
          printed.push(text);
          return answers.shift() ?? "";
        },
      },
    }),
    onCall(next: typeof before) {
      before = next;
    },
    onAnswer(next: typeof rewrite) {
      rewrite = next;
    },
    /** The next call to `path` gets no answer, and lands after `ms`. */
    landLate(path: string, ms: number) {
      late = { path, ms };
    },
    /** How many late calls ggLeap has carried out. */
    landed: () => landed,
    writes: () => sent.filter(({ path }) => writePaths.test(path)),
    read: (folder: keyof World["folders"]) =>
      filesIn(world.folders[folder])
        .map((file) => readFileSync(file, "utf8"))
        .join("\n"),
    /** Asks the fake itself, past all of our code. */
    async look(path: string, query = "", body?: object): Promise<Record<string, unknown>> {
      await control("limits", { perMinute: 1000, authPerMinute: 1000 });
      const signIn = await fake.fetch(
        new Request("http://fake.test/authorization/public-api/auth", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ AuthToken: TOKEN }),
        }),
      );
      const { Jwt } = (await signIn.json()) as { Jwt: string };
      const headers = {
        authorization: `Bearer ${Jwt}`,
        "content-type": "application/json",
        "x-correlation-id": crypto.randomUUID(),
      };
      const post = body && { method: "POST", body: JSON.stringify(body) };
      const url = `http://fake.test/${path}${query}`;
      const answer = await fake.fetch(new Request(url, { headers, ...post }));
      const text = await answer.text();
      if (!answer.ok) throw new Error(text);
      return JSON.parse(text || "{}") as Record<string, unknown>;
    },
    remove: () => rmSync(base, { recursive: true, force: true }),
  };
}
export type TestWorld = ReturnType<typeof createTestWorld>;

const writePaths =
  /^(bookings\/(create|update|finish|delete|reassign)|users\/(create|delete|reset-password|add-balance)|transactions\/refund|consoles\/user-action|user-groups\/apply)/;
