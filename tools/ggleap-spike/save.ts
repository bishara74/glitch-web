import { mkdirSync, rmSync } from "node:fs";
import { z } from "zod";
import { join } from "node:path";
import { redactText } from "../../src/server/ggleap/redact";
import { Cleaner } from "./clean";
import { differences } from "./differences";
import { readState, writeSafely } from "./journal";
import { PRIVATE, type Finding, type Spike } from "./kit";
import { fileName, type Recorded } from "./recorder";

/** The same call many times over teaches nothing new. */
const MOST_ALIKE = 2;

type Outcome = {
  spike: Pick<Spike, "name" | "question">;
  target: "real" | "fake";
  at: string;
  /** Null when it ran to the end. */
  stoppedBy: string | null;
  findings: Finding[];
  calls: readonly Recorded[];
  isCleanedUp: boolean;
};

const savedResult = z.object({
  stoppedBy: z.string().nullable(),
  findings: z.array(z.object({ open: z.boolean() })),
});

/** A run that stopped early must not replace a better one. */
function isWorse(folder: string, { findings, stoppedBy }: Outcome): boolean {
  const old = readState(join(folder, "result.json"), savedResult);
  if (!old?.findings.some(({ open }) => !open)) return false;
  return findings.every(({ open }) => open) || (stoppedBy !== null && old.stoppedBy === null);
}

/** Writes the cleaned answers and `result.json`. Only this folder may go into git. */
export function saveOutcome(folder: string, outcome: Outcome) {
  if (isWorse(folder, outcome)) {
    return { isSaved: false, differences: [...new Set(outcome.calls.flatMap(differences))] };
  }
  const cleaner = new Cleaner();
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });

  const seen = new Map<string, number>();
  const found = new Set<string>();
  const files: string[] = [];
  outcome.calls.forEach((recorded, index) => {
    differences(recorded).forEach((line) => found.add(line));
    const cleaned = cleaner.clean(recorded);
    differences(cleaned).forEach((line) => found.add(line));
    const kind = [recorded.endpoint, recorded.step, recorded.status].join(" ");
    const count = (seen.get(kind) ?? 0) + 1;
    seen.set(kind, count);
    if (count > MOST_ALIKE) return;
    const name = fileName(index + 1, recorded);
    writeSafely(join(folder, name), cleaned);
    files.push(name);
  });

  const { spike, target, at, stoppedBy, isCleanedUp } = outcome;
  const text = (value: string) => redactText(value);
  writeSafely(join(folder, "result.json"), {
    spike: spike.name,
    question: spike.question,
    target,
    at,
    // It can repeat a name from the command line or of a device.
    stoppedBy: stoppedBy && PRIVATE,
    findings: outcome.findings.map(({ question, answer, open }) => ({
      question,
      answer: text(answer),
      open,
    })),
    differencesFromSchemas: [...found],
    cleanedUp: isCleanedUp,
    files,
  });
  return { isSaved: true, differences: [...found] };
}
