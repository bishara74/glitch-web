import type { Kit, Spike } from "../kit";

/** Whether group prices fit "5 means 5 percent" or "0.05 means 5 percent". */
export function discountForm(price: number, groupPrice: number, rate: number): string | null {
  if (!(price > 0) || !(rate > 0)) return null;
  const near = (wanted: number) => Math.abs(groupPrice - wanted) <= 0.011;
  if (near(price * (1 - rate / 100))) return "percent (5 means 5%)";
  if (near(price * (1 - rate))) return "a fraction (0.05 means 5%)";
  return `neither percent nor fraction: rate ${rate}, price ${price}, group price ${groupPrice}`;
}

async function run(kit: Kit): Promise<void> {
  kit.step("price list");
  const list = kit.need(await kit.calls.read("pos/products/get-all", {}), "read the prices");
  const { Products, Offers } = list;
  kit.say("\n  Offers (game passes):");
  Offers.forEach(({ Name, Price, Seconds }) =>
    kit.say(`    ${Name ?? "?"}: ${Price}${Seconds ? `, ${Seconds / 3600} h` : ""}`),
  );
  kit.say("  Products:");
  Products.forEach(({ Name, Price }) => kit.say(`    ${Name ?? "?"}: ${Price}`));
  kit.found("Prices readable", `${Offers.length} offers and ${Products.length} products`);

  kit.step("level discounts");
  const { Groups } = kit.need(await kit.calls.read("user-groups/list_v2", {}), "read the groups");
  const forms = new Set<string>();
  for (const group of Groups) {
    for (const { Price, UserGroupPrices } of Offers) {
      const groupPrice = UserGroupPrices?.[group.GroupUuid];
      if (groupPrice === undefined) continue;
      const form = discountForm(Price, groupPrice, group.OfferDiscountRate ?? 0);
      if (form) forms.add(form);
    }
  }
  if (forms.size > 0) kit.found("The discount of a group is", [...forms].join("; "));
  else {
    kit.stillOpen(
      "The discount of a group is",
      "No group has a discount on offers. Set one in the admin and run this again.",
    );
  }

  await kit.askChoice("Tax and currency", "Compare one price above with the ggLeap admin.", [
    "shekels, tax included",
    "shekels, tax NOT included",
    "another currency",
    "the price is not the same as in the admin",
    "I cannot tell",
  ]);
  await kit.askChoice(
    "Price for each controller",
    "In the admin, look at the console prices and offers. Can a console cost more with a second controller?",
    ["yes", "no", "I cannot tell"],
  );
  await kit.askForNotes("How a controller is priced", "If yes, how? If no, press Enter.");
}

export const s5: Spike = {
  name: "S5",
  question: "Can ggLeap bill for each controller, and can we read the prices?",
  changes: "nothing. It only reads",
  minutes: 5,
  run,
};
