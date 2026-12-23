import type { Kit, Spike } from "../kit";
import { pickCustomer } from "../pick";
import { SpikeStop } from "../target";

async function run(kit: Kit): Promise<void> {
  const customer = await pickCustomer(kit);
  kit.step("the groups");
  const { Groups } = kit.need(await kit.calls.read("user-groups/list_v2", {}), "read the groups");
  const old = Groups.find(({ GroupUuid }) => GroupUuid === customer.group);
  if (!old || old.IsPaid) {
    throw new SpikeStop(
      "The test customer is in no free group, so we could not put it back. Put it in a free " +
        "group in the ggLeap admin and run this again.",
    );
  }
  const free = Groups.filter(({ GroupUuid, IsPaid }) => !IsPaid && GroupUuid !== old.GroupUuid);
  // One with a discount shows more.
  const next = free.find(({ OfferDiscountRate }) => (OfferDiscountRate ?? 0) > 0) ?? free[0];
  if (!next) {
    throw new SpikeStop("There is no second free user group. Make one in the ggLeap admin first.");
  }
  await kit.mustConfirm(
    [
      `move ${customer.username} from the group "${old.Name}" to "${next.Name}", and back at the end`,
    ],
    { "user-groups/apply-free-group": 1 },
  );

  kit.step("in the new group");
  const { uuid } = customer;
  kit.need(await kit.tracked.applyGroup(uuid, old.GroupUuid, next.GroupUuid), "change the group");
  const answer = await kit.calls.read("users/user-details", { Uuid: uuid });
  const group = kit.need(answer, "read the test customer").User?.GroupUuid;
  kit.found(
    "GroupUuid in user-details after apply-free-group",
    group === next.GroupUuid
      ? "the new group, at once"
      : group === old.GroupUuid
        ? "STILL THE OLD GROUP"
        : "something else",
  );
  await kit.askChoice(
    "The price of a session in the new group",
    `Log ${customer.username} in on the test PC. Is the price lower, as "${next.Name}" ` +
      `(${next.OfferDiscountRate ?? 0} off offers) should be? Then log out.`,
    [
      "lower, by the discount of the group",
      "lower, but by another amount",
      "the same",
      "I cannot tell",
    ],
  );
}

export const s7: Spike = {
  name: "S7",
  question: "Does apply-free-group give a customer a level, with its prices?",
  changes: "the user group of the test customer, put back at the end",
  minutes: 5,
  run,
};
