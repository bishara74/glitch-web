import type { Left, UndoTools } from "./cleanup";
import type { Kit } from "./kit";
import { stillThere } from "./look";

export const NOT_REACHED = "ggLeap could not be reached. Run this again later.";

function textOf({ early, steps, why }: Left, place: string, last: string): string {
  const said = why ? [`   (${why})`] : [];
  if (early) return [`${place}. ${early}`, ...said].join("\n");
  const lines = [...steps, last].map((step, i) => `   ${i + 1}. ${step}`);
  return [`${place}. Do this by hand:`, ...lines, ...said].join("\n");
}

/** At the end of a run, where nobody is asked. */
export function reportLeft(print: (text: string) => void, left: Left[]): void {
  if (left.length === 0) return;
  print("\nNOT CLEANED UP.");
  const last = "Run `pnpm spike cleanup`. It tries again, and there you can type `done`.";
  left.forEach((item, i) => print(textOf(item, `${i + 1} of ${left.length}`, last)));
}

/** Asks a person about one thing. True when it may leave the list. */
async function isSettled({ calls, journal }: UndoTools, kit: Kit, item: Left, place: string) {
  if (item.early) {
    kit.say(`\n${textOf(item, place, "")}`);
    return false;
  }
  // Nobody can say that it is fine while ggLeap does not answer.
  if ((await stillThere(calls, journal, item.entry)) === undefined) {
    kit.say(`\n${place}. ${NOT_REACHED}`);
    return false;
  }
  const isDone = async (text: string) => (await kit.ask(text))?.toLowerCase() === "done";
  const text = textOf(
    item,
    place,
    "Come back and type `done`. To keep it on the list, press Enter.",
  );
  if (!(await isDone(text))) return false;
  const now = await stillThere(calls, journal, item.entry);
  if (now === null) return true;
  if (now === undefined) {
    kit.say(`\n${NOT_REACHED}`);
    return false;
  }
  return isDone(
    `${now}\nType \`done\` again only if that is fine. To keep it on the list, press Enter.`,
  );
}

/** Goes through what the clean-up could not undo. True when nothing is left. */
export async function settleByHand(tools: UndoTools, kit: Kit, left: Left[]): Promise<boolean> {
  if (!kit.canAsk) reportLeft((text) => kit.say(text), left);
  else {
    for (const [i, item] of left.entries()) {
      const place = `${i + 1} of ${left.length}`;
      if (await isSettled(tools, kit, item, place)) tools.journal.remove(item.entry.key);
    }
  }
  return tools.journal.open.length === 0;
}
