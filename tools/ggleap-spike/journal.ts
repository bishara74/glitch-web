import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { SpikeStop } from "./target";

/** A change that got no answer can still land until then. */
export const LATEST_LANDING = 600_000;

const shared = {
  key: z.string(),
  spike: z.string(),
  at: z.string(),
  /** False until ggLeap said that it was done. Such a change can still land later. */
  isClear: z.boolean(),
};

const entrySchema = z.discriminatedUnion("kind", [
  z.object({
    ...shared,
    kind: z.literal("booking"),
    /** Null until ggLeap's answer is there. */
    id: z.string().nullable(),
    code: z.string(),
    /** Roughly: a format under test may be read differently. */
    start: z.string(),
    devices: z.array(z.string()),
  }),
  z.object({
    ...shared,
    kind: z.literal("customer"),
    id: z.string().nullable(),
    username: z.string(),
  }),
  z.object({
    ...shared,
    kind: z.literal("console-login"),
    device: z.string(),
    user: z.string(),
  }),
  z.object({ ...shared, kind: z.literal("group"), user: z.string(), before: z.string() }),
  z.object({
    ...shared,
    kind: z.literal("top-up"),
    user: z.string(),
    amount: z.number(),
    balanceBefore: z.number(),
    /** The transaction, once it is found. */
    id: z.string().nullable(),
    /** Transactions that were there before. They are never ours. */
    known: z.array(z.string()),
    /** Sent with an X-Correlation-Id that was used before, so ggLeap may have paid nothing. */
    isRepeat: z.boolean(),
    /** The X-Correlation-Id of its refund. */
    refundId: z.string(),
  }),
]);
export type Entry = z.output<typeof entrySchema>;
export type EntryOf<K extends Entry["kind"]> = Extract<Entry, { kind: K }>;
type NewEntry = Entry extends infer E
  ? E extends Entry
    ? Omit<E, keyof typeof shared>
    : never
  : never;

/**
 * What the spikes changed at ggLeap and did not undo yet. It is on the disk before the call goes
 * out, so also a computer that dies leaves a trace. It holds ids and our own codes only.
 */
export class Journal {
  private entries: Entry[] = [];

  constructor(
    private readonly file: string,
    private readonly now: () => number,
  ) {
    if (!existsSync(file)) return;
    const parsed = z.array(entrySchema).safeParse(readJson(file));
    if (!parsed.success) {
      throw new SpikeStop(
        `The list of things to clean up cannot be read: ${file}\n` +
          `Do not delete it. Send it to the backend agent.`,
      );
    }
    this.entries = parsed.data;
  }

  /** Newest first, the order in which to undo. */
  get open(): readonly Entry[] {
    return this.entries.toReversed();
  }

  add<E extends NewEntry>(spike: string, entry: E): string {
    const key = crypto.randomUUID();
    const at = new Date(this.now()).toISOString();
    this.entries.push({ ...entry, key, spike, at, isClear: false } as unknown as Entry);
    this.write();
    return key;
  }

  /** ggLeap said that it was done. */
  setClear(key: string): void {
    const entry = this.entries.find((item) => item.key === key);
    if (entry) entry.isClear = true;
    this.write();
  }

  setId(key: string, id: string): void {
    const entry = this.entries.find((item) => item.key === key);
    if (entry && "id" in entry) Object.assign(entry, { id, isClear: true });
    this.write();
  }

  /** Takes off a refunded top-up. The later ones started from a balance that had it in it. */
  topUpIsGone(key: string, id: string): void {
    const index = this.entries.findIndex((entry) => entry.key === key);
    const gone = this.entries[index];
    if (gone?.kind !== "top-up") return;
    this.entries.slice(index + 1).forEach((entry) => {
      if (entry.kind === "top-up") entry.balanceBefore -= gone.amount;
    });
    this.entries.forEach((entry) => {
      if (entry.kind === "top-up") entry.known.push(id);
    });
    this.remove(key);
  }

  remove(key: string): void {
    this.entries = this.entries.filter((entry) => entry.key !== key);
    this.write();
  }

  has(kind: Entry["kind"], id: string): boolean {
    return this.entries.some((entry) => entry.kind === kind && "id" in entry && entry.id === id);
  }

  private write(): void {
    writeSafely(this.file, this.entries);
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** All or nothing: a crash while writing leaves the old file. */
export function writeSafely(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(`${file}.new`, file);
}

export function readState<T>(file: string, schema: z.ZodType<T>): T | undefined {
  return existsSync(file) ? schema.safeParse(readJson(file)).data : undefined;
}
