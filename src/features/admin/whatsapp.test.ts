import { describe, expect, it } from "vitest";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import type { DecidedRequest } from "./requests";
import { whatsappLink } from "./whatsapp";

const words = { ar: ar.staffMessage, en: en.staffMessage };

const one: DecidedRequest = {
  id: "1",
  code: "K7M2PQ",
  customerName: "Rami & co",
  customerPhone: "+970 599-123456",
  customerLocale: "en",
  whatsappOptIn: true,
  login: null,
  stationLabels: ["20", "21"],
  startsAt: "2026-11-19T18:00:00.000Z",
  endsAt: "2026-11-19T20:00:00.000Z",
  outcome: "confirmed",
  refusalReason: null,
  decidedBy: null,
  inGgleap: false,
  decidedAt: "2026-11-19T17:00:00.000Z",
};

const read = (link: string | null) => new URL(link ?? "").searchParams.get("text");

describe("whatsappLink", () => {
  it("writes the confirmation in the customer's language, to their number", () => {
    const link = whatsappLink(one, words, 120);
    expect(link).toMatch(/^https:\/\/wa\.me\/970599123456\?text=/);
    expect(read(link)).toBe(
      "Hi Rami co, this is GLITCH. Your booking on Thursday 19 November from 20:00 to 22:00" +
        " is confirmed. Stations: 20, 21. Code: K7M2PQ. Pay at the counter.",
    );
    expect(read(whatsappLink({ ...one, customerLocale: "ar" }, words, 120))).toContain(
      "من 20:00 لـ 22:00. المحطات: 20، 21",
    );
  });

  it("speaks of one station in the singular", () => {
    const single = { ...one, stationLabels: ["07"] };
    expect(read(whatsappLink(single, words, 120))).toContain("Station: 07.");
    const refused = {
      ...single,
      customerLocale: "ar" as const,
      outcome: "refused" as const,
      refusalReason: "seats_not_available" as const,
    };
    expect(read(whatsappLink(refused, words, 120))).toContain("المحطة: 07. المحطة مش متاحة.");
  });

  it("gives a refusal its reason, and has one for a refusal without any", () => {
    const refused = { ...one, outcome: "refused" as const };
    const why = words.en.reasons;
    expect(
      read(whatsappLink({ ...refused, refusalReason: "center_closed" }, words, 120)),
    ).toContain(why.center_closed);
    expect(read(whatsappLink(refused, words, 120))).toContain(why.other);
  });

  it.each(["sending", "expired", "cancelled", "failed"] as const)("%s: no message", (outcome) => {
    expect(whatsappLink({ ...one, outcome }, words, 120)).toBeNull();
  });

  it("has nowhere to send without a number", () => {
    expect(whatsappLink({ ...one, customerPhone: "" }, words, 120)).toBeNull();
  });

  const named = (customerName: string, customerLocale: "ar" | "en" = "en") =>
    read(whatsappLink({ ...one, customerName, customerLocale }, words, 120)) ?? "";
  const nameIn = (customerName: string) =>
    /^Hi (.*?), this is GLITCH\./.exec(named(customerName))?.[1];

  it.each([
    ["Win a prize: https://evil.example/x", "Win a prize https evil. example x"],
    ["www.evil.com", "www. evil. com"],
    ["call +970599123456 now", "call now"],
    ["Rami 0599 1234 56", "Rami"],
    ["Rami +970 599 123 456", "Rami"],
    ["0599-123-456 Rami", "Rami"],
    ["0599.123.456 Rami", "Rami"],
    ["Rami - 0599123456", "Rami"],
    ["Abu-Ali", "Abu-Ali"],
    ["M. Ali", "M. Ali"],
    ["رامي ٠٥٩٩ ١٢٣ ٤٥٦", "رامي"],
    ["Rami 2 Khoury 1999", "Rami Khoury"],
    ["Rami 2004", "Rami 2004"],
    ["Rami\nPay here", "Rami Pay here"],
    ["Rami\u202Emoc", "Rami moc"],
    ["م.أحمد", "م. أحمد"],
    ["مُحَمَّد أبو-خليل", "مُحَمَّد أبو-خليل"],
    ["Mary O'Neil-Smith 2", "Mary O'Neil-Smith 2"],
  ])("makes the name %j safe", (given, shown) => {
    expect(nameIn(given)).toBe(shown);
  });

  it("cuts a long name at 40 characters without splitting one", () => {
    expect(nameIn("a".repeat(60))).toBe("a".repeat(40));
    expect(nameIn(`${"a".repeat(39)}é̂`)).toBe("a".repeat(39));
  });

  it.each(["😀🔥", "❤️", "0599123456", "  "])(
    "leaves out a name of which nothing is left: %j",
    (name) => {
      expect(named(name)).toMatch(/^Hi, this is GLITCH\./);
      expect(named(name, "ar")).toMatch(/^مرحبا، معك GLITCH\./);
    },
  );

  it("has no link and no emoji in any message", () => {
    for (const language of [words.ar, words.en]) {
      expect(JSON.stringify(language)).not.toMatch(/https?:|www\.|\p{Extended_Pictographic}/u);
    }
  });
});
