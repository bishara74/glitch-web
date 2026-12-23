import { z } from "zod";
import { explain } from "../calls";
import type { Kit, Spike } from "../kit";
import { plainWords } from "../words";

const contact = { email: z.email().max(256), phone: z.string().regex(/^\+\d{7,15}$/) };

async function tryCustomer(
  kit: Kit,
  question: string,
  username: string,
  more: { Password: string; Email?: string; Phone?: string },
): Promise<string | null> {
  kit.step(question);
  kit.recorder.addSecret(more.Password.length > 3 ? more.Password : "");
  const answer = await kit.tracked.createCustomer(username, more);
  if (!answer.ok) {
    kit.wasRefused(question, answer.error);
    return null;
  }
  const { id, errors } = answer.data;
  kit.found(
    question,
    id ? "accepted" : `refused with status 200 and Errors: ${errors.map(plainWords).join(" / ")}`,
  );
  return id || null;
}

async function readContact(kit: Kit): Promise<{ Email?: string; Phone?: string }> {
  const email = await kit.ask("YOUR OWN email address, to see what ggLeap sends (or press Enter):");
  const phone = await kit.ask("YOUR OWN phone, like +970591234567 (or press Enter):");
  const Email = contact.email.safeParse(email);
  const Phone = contact.phone.safeParse(phone);
  if (email && !Email.success) kit.say("  That is not an email address, so it is left out.");
  if (phone && !Phone.success) kit.say("  That is not a full phone number, so it is left out.");
  return {
    ...(Email.success && { Email: Email.data }),
    ...(Phone.success && { Phone: Phone.data }),
  };
}

async function askAboutMessage(kit: Kit, question: string): Promise<void> {
  const channels = ["no", "an email", "an SMS", "a WhatsApp message", "more than one"];
  await kit.askChoice(question, "Did a message arrive?", channels);
  await kit.askForNotes(`${question}: its text`, "What does it say?");
}

async function run(kit: Kit): Promise<void> {
  const username = `glitch_spike_${crypto.randomUUID().slice(0, 8)}`;
  const person = await readContact(kit);
  const sent = [person.Email && "your email", person.Phone && "your phone"].filter(Boolean);
  await kit.mustConfirm(
    [
      `make a customer "${username}"${sent.length ? ` with ${sent.join(" and ")}` : ""}`,
      ...(sent.length ? ["ggLeap may send you a REAL message about it"] : []),
      "try to make 2 more that ggLeap should refuse: the same username, and a 1-letter password",
      "delete all of them at the end (ggLeap keeps deleted customers in a list)",
    ],
    { "users/create": 3 },
  );
  const Password = `Spike-${crypto.randomUUID()}`;
  const id = await tryCustomer(kit, "A new customer", username, { Password, ...person });
  // Without a clear first one, nobody could tell later whose customer has the name.
  if (!id) return;
  const other = { Password: `Spike-${crypto.randomUUID()}` };
  await tryCustomer(kit, "The same username again", username, other);
  await tryCustomer(kit, "A password of 1 letter", `${username}_b`, { Password: "x" });

  kit.step("a customer that does not exist");
  const nobody = await kit.calls.read("users/user-details", { Username: `${username}_none` });
  kit.found(
    "user-details of an unknown customer",
    nobody.ok
      ? `status 200, ${nobody.data.User ? "WITH" : "without"} a User`
      : explain(nobody.error),
  );
  if (sent.length) {
    await askAboutMessage(kit, "Message after the sign-up");
  }

  const isYes = await kit.confirm(
    [
      `set a temporary password for "${username}", for 5 minutes`,
      sent.length
        ? "ggLeap may send you a REAL message about it"
        : "no message, there is no contact",
    ],
    { "users/reset-password": 1 },
  );
  if (!isYes) kit.stillOpen("Password reset", "No yes, so it was not tried.");
  else {
    kit.step("password reset");
    const TemporaryPassword = `Spike-${crypto.randomUUID()}`;
    kit.recorder.addSecret(TemporaryPassword);
    const input = { Uuid: id, TemporaryPassword, ExpiresInMinutes: 5 };
    const reset = await kit.calls.write("users/reset-password", input);
    const error = reset.ok ? reset.data.Error : null;
    if (reset.ok) kit.found("Password reset", error ?? "accepted");
    else kit.wasRefused("Password reset", reset.error);
    if (sent.length) {
      await askAboutMessage(kit, "Message after the reset");
    }
  }

  kit.step("after a delete");
  kit.need(await kit.calls.write("users/delete", { Uuid: id }), "delete the customer");
  const name = await kit.calls.read("users/check-username", { Username: username });
  const isTaken = kit.need(name, "check the username").Exists;
  kit.found("The username after a delete", isTaken ? "still taken" : "free again");
  const details = await kit.calls.read("users/user-details", { Uuid: id });
  const user = details.ok ? details.data.User : null;
  kit.found(
    "user-details after a delete",
    user ? `found, Deleted is ${user.Deleted}` : "not found",
  );
}

export const s9: Spike = {
  name: "S9",
  question: "What does a sign-up need, and what does a password reset send?",
  changes: "makes a customer of its own, with your phone and email if you like, and deletes it",
  minutes: 6,
  run,
};
