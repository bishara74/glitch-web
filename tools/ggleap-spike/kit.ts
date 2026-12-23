import type { GgleapError, GgleapResult } from "../../src/server/ggleap/errors";
import type { Ask } from "./ask";
import { explain, type Calls } from "./calls";
import type { FakeCenter } from "./fake-center";
import type { Budget, Gate } from "./gate";
import type { Recorder } from "./recorder";
import { SpikeStop, type Target } from "./target";
import type { Tracked } from "./tracked";

/** "Fri 25 Dec, 10:00" in Bethlehem. */
export const centerTime = (at: Date): string =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Hebron",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(at);

/** Stands in a cleaned file for what a person typed. */
export const PRIVATE = "see your private notes";

/** `open`: the question still has no answer. */
export type Finding = { question: string; answer: string; open: boolean };
export type Options = { pc?: string; console?: string; customer?: string; minutes?: number };

/** Everything a spike may use. */
export class Kit {
  readonly findings: Finding[] = [];
  /** What a person has to do after the run. */
  readonly reminders: string[] = [];

  constructor(
    private readonly tools: {
      target: Target;
      ask: Ask;
      gate: Gate;
      print: (text: string) => void;
      signal: AbortSignal;
    },
    readonly calls: Calls,
    readonly tracked: Tracked,
    readonly recorder: Recorder,
    readonly options: Options,
    readonly time: { now: () => number; sleep: (ms: number) => Promise<void> },
    /** Only on the fake ggLeap: plays the staff and the customer. */
    readonly fake: FakeCenter | null,
  ) {}

  say(text: string): void {
    this.tools.print(text);
  }

  /** Names the next calls in the saved files. */
  step(name: string): void {
    this.recorder.step = name;
    this.say(`- ${name}`);
  }

  found(question: string, answer: string): void {
    this.findings.push({ question, answer, open: false });
    this.say(`  > ${question}: ${answer}`);
  }

  stillOpen(question: string, why: string): void {
    this.findings.push({ question, answer: why, open: true });
    this.say(`  > ${question}: NOT ANSWERED. ${why}`);
  }

  /** ggLeap said no, or we do not know what it did. */
  wasRefused(question: string, error: GgleapError): void {
    const isAnswer = error.status !== undefined && !error.outcome;
    if (isAnswer) this.found(question, `refused: ${explain(error)}`);
    else this.stillOpen(question, explain(error));
  }

  /** The data, or the end of the spike with a sentence that says why. */
  need<T>(answer: GgleapResult<T>, what: string): T {
    if (answer.ok) return answer.data;
    throw new SpikeStop(`Could not ${what}. ${explain(answer.error)}`);
  }

  /** A yes for the writes in `budget`, and for undoing them. */
  async confirm(what: string[], budget: Budget): Promise<boolean> {
    const { target, ask, gate } = this.tools;
    this.say(`\nThis will change something at ${this.place}:`);
    what.forEach((line) => this.say(`  * ${line}`));
    if (target.isLocal) this.say("  (the fake, so no question)\n");
    else {
      if (!ask.isTerminal) {
        throw new SpikeStop(
          "Nobody can answer here, so nothing was changed. Run it in a terminal.",
        );
      }
      const answer = await ask.question('Type "yes" to go on, or anything else to stop: ');
      if (answer.toLowerCase() !== "yes") return false;
    }
    gate.allow(budget);
    return true;
  }

  async mustConfirm(what: string[], budget: Budget): Promise<void> {
    if (!(await this.confirm(what, budget))) throw new SpikeStop("No yes, so nothing was changed.");
  }

  get place(): string {
    const { host, isLocal } = this.tools.target;
    return isLocal ? `the FAKE ggLeap (${host})` : `the REAL ggLeap (${host})`;
  }

  get canAsk(): boolean {
    return this.tools.ask.isTerminal;
  }

  /** Something only a person can see. Null when nobody answers. */
  async ask(question: string): Promise<string | null> {
    if (!this.canAsk) return null;
    const answer = await this.tools.ask.question(`\n${question}\n> `);
    return answer === "" ? null : answer;
  }

  /** Free text can hold a name, so it goes to the private notes and never into a fixture. */
  async askForNotes(question: string, asked: string): Promise<void> {
    const answer = await this.ask(`${asked}\n(In your own words. This stays on your computer.)`);
    if (!answer) return this.stillOpen(question, "Nobody typed an answer.");
    this.recorder.addNote(question, answer);
    this.found(question, PRIVATE);
  }

  /** One of our own texts, by its number. Only that text is kept. */
  async askChoice(question: string, asked: string, choices: readonly string[]): Promise<void> {
    const list = choices.map((choice, i) => `  ${i + 1}. ${choice}`).join("\n");
    await this.askUntil(question, `${asked}\n${list}\nType a number.`, (typed) =>
      /^\d$/.test(typed) ? choices[Number(typed) - 1] : undefined,
    );
  }

  async askNumber(question: string, asked: string): Promise<void> {
    await this.askUntil(question, `${asked}\nType a number.`, (typed) =>
      /^(\d{1,6}|\d{1,3},\d{3})$/.test(typed) ? typed.replace(",", "") : undefined,
    );
  }

  private async askUntil(
    question: string,
    asked: string,
    read: (typed: string) => string | undefined,
  ): Promise<void> {
    for (let tries = 0; tries < 3; tries++) {
      const typed = await this.ask(asked);
      if (!typed) break;
      const answer = read(typed);
      if (answer !== undefined) return this.found(question, `(typed) ${answer}`);
      this.say("  That is not one of the numbers.");
    }
    this.stillOpen(question, "Nobody typed an answer that fits.");
  }

  /** Something only a person can do. On the fake, `onFake` does it. */
  async person(todo: string, onFake: (fake: FakeCenter) => Promise<unknown>): Promise<void> {
    if (this.fake) {
      this.say(`  (the fake does this: ${todo})`);
      await onFake(this.fake);
      return;
    }
    if (!this.canAsk) throw new SpikeStop("This spike needs a person. Run it in a terminal.");
    await this.tools.ask.question(`\nDO THIS: ${todo}\nThen press Enter. `);
  }

  /** Waits, and stops at once on Ctrl+C. */
  async wait(minutes: number, why: string): Promise<void> {
    this.say(`  (waiting ${minutes} min: ${why})`);
    await this.time.sleep(minutes * 60_000);
    this.stopIfAsked();
  }

  get isStopped(): boolean {
    return this.tools.signal.aborted;
  }

  stopIfAsked(): void {
    if (this.isStopped) throw new SpikeStop("Stopped.");
  }

  setTestCustomer(uuid: string): void {
    this.tools.gate.testCustomer = uuid;
  }
}

export type Spike = {
  name: `S${number}`;
  question: string;
  /** What it does to the center, in one line. */
  changes: string;
  minutes: number;
  run: (kit: Kit) => Promise<void>;
};
