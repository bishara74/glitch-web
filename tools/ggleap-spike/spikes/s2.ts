import type { Kit, Spike } from "../kit";
import { describeRefusal } from "../words";

const READS = 25;

async function run(kit: Kit): Promise<void> {
  const where = "Open the ggLeap admin: Settings > API > API rate limits.";
  await kit.askNumber("Calls a minute in Settings", `${where} How many calls a minute?`);
  await kit.askNumber("Calls a day in Settings", "How many calls a day?");
  const { unlimited } = kit.calls as typeof kit.calls & { unlimited: Kit["calls"] };

  kit.step("one minute without calls");
  await kit.wait(1.1, "so that the count starts at zero");
  // Signs in, which also counts as a call.
  kit.need(await kit.calls.read("machines/get-all", {}), "read the PCs");

  kit.step(`${READS} reads in a row`);
  const start = kit.recorder.calls.length;
  const begin = kit.time.now();
  for (let i = 0; i < READS; i++) {
    kit.stopIfAsked();
    await unlimited.read("consoles/get-all", {});
  }
  const seconds = Math.round((kit.time.now() - begin) / 1000);
  const calls = kit.recorder.calls.slice(start);
  const refused = calls.filter(({ status }) => status === 429);
  const good = calls.filter(({ status }) => status === 200).length;
  const firstNo = calls.findIndex(({ status }) => status === 429);
  kit.found(
    "Calls in one minute",
    `${good} of ${READS} answered in ${seconds} s, after the sign-in and one read. ` +
      (firstNo < 0 ? "No limit was reached" : `The first refusal was number ${firstNo + 1}`),
  );
  kit.found("A refused call", refused[0] ? describeRefusal(refused[0]) : "none was refused");

  if (refused.length > 0) {
    kit.step("when it opens again");
    let waited = 0;
    let isOpen = false;
    while (!isOpen && waited < 150) {
      await kit.wait(0.25, "then one more read");
      waited += 15;
      isOpen = (await unlimited.read("consoles/get-all", {})).ok;
    }
    if (isOpen) kit.found("Open again after", `about ${waited} s, with a try every 15 s`);
    else kit.stillOpen("Open again after", `It was still closed after ${waited} s.`);
  }

  kit.step("pages of customers");
  const page = kit.need(await kit.calls.read("users/summaries", {}), "read the customers");
  const more = page.PaginationToken ? "and there is a next page" : "and that is all of them";
  kit.found("Customers on the first page", `${page.Users.length}, ${more}`);
  kit.stillOpen("How the daily limit is worded", "It takes 10,000 calls, so nobody tries it.");
}

export const s2: Spike = {
  name: "S2",
  question: "How many calls a minute are allowed, and what does a refused call look like?",
  changes: "nothing. It only reads, but the API is closed for everybody for about a minute",
  minutes: 5,
  run,
};
