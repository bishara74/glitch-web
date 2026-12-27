// @vitest-environment node
import { describe, expect, it } from "vitest";
import { checkDetails, cleanName } from "./detailsRules";

const good = {
  name: "لينا خوري",
  phone: "0591234567",
  login: { username: "lina_99", password: "secret" },
};
const withName = (name: string) => checkDetails({ ...good, name }, true);
const withPhone = (phone: string) => checkDetails({ ...good, phone }, true);
const withLogin = (login: Partial<typeof good.login>) =>
  checkDetails({ ...good, login: { ...good.login, ...login } }, true);

describe("cleanName", () => {
  it("turns line breaks, tabs and control characters into one space", () => {
    const between = [
      "\n",
      "\r\n",
      "\t",
      "\0",
      "\x1b",
      "\x7f",
      "\x85",
      "\u2028",
      "\u2029",
      "\u00a0",
      "   ",
    ];
    for (const each of between) {
      expect(cleanName(`${each}Lina${each} ${each}Khoury${each}`)).toBe("Lina Khoury");
    }
  });

  it("removes what changes the direction or can't be seen", () => {
    const removed = [
      ..."\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069\u200e\u200f\u061c\ufeff\u200b",
    ];
    expect(removed).toHaveLength(14);
    for (const each of removed)
      expect(cleanName(`${each}لي${each}نا${each} ${each}K`)).toBe("لينا K");
  });

  it("leaves real names as they are, also with joiners, marks and emoji", () => {
    for (const name of [
      "Rami Khoury",
      "علی\u200cرضا",
      "क्\u200dष",
      "لِينَا",
      "Zoë O'Neil-Å",
      "👨\u200d👩\u200d👧",
    ]) {
      expect(cleanName(name)).toBe(name);
    }
    // Half a character stays, so that `checkDetails` refuses it.
    expect(cleanName("Lina\ud83c")).toBe("Lina\ud83c");
  });
});

describe("checkDetails", () => {
  it("finds nothing wrong with good details", () => {
    expect(checkDetails(good, true)).toEqual([]);
  });

  it("names every field with a mistake, in the order of the screen", () => {
    const empty = { name: " ", phone: "", login: { username: "", password: "" } };
    expect(checkDetails(empty, true)).toEqual(["name", "phone", "username", "password"]);
    expect(checkDetails({ ...empty, login: null }, true)).toHaveLength(4);
  });

  it("asks for no PC login where none is needed", () => {
    expect(checkDetails({ ...good, login: null }, false)).toEqual([]);
    expect(checkDetails({ ...good, login: { username: "", password: "" } }, false)).toEqual([]);
  });

  it("a name has 1 to 100 characters after trimming", () => {
    expect(withName(` ${"x".repeat(100)} `)).toEqual([]);
    expect(withName("🎮".repeat(100))).toEqual([]);
    for (const name of ["", " \n ", "x".repeat(101), "Lina\ud83c"]) {
      expect(withName(name)).toEqual(["name"]);
    }
  });

  it("a name is measured as it is kept", () => {
    expect(withName(`\u202e${"x\u200f".repeat(100)}\ufeff\n\0`)).toEqual([]);
    for (const name of [
      "\u202e\u2066",
      "\ufeff\u200b \0\t",
      "\u200d\u200c",
      "\u3164\u00ad\ufe0f",
    ]) {
      expect(withName(name)).toEqual(["name"]);
    }
  });

  it("a phone may be typed as people type it", () => {
    for (const phone of ["059-123 4567", "٠٥٩١٢٣٤٥٦٧", "00970591234567", "+1 (212) 555-0100"]) {
      expect(withPhone(phone)).toEqual([]);
    }
    for (const phone of ["1234567", "059123456", "+0591234567", "+1234567890123456", "lina"]) {
      expect(withPhone(phone)).toEqual(["phone"]);
    }
  });

  it("a username has 3 to 20 letters, digits, dots and underscores", () => {
    for (const username of ["abc", "A.b_9", "x".repeat(20)]) {
      expect(withLogin({ username })).toEqual([]);
    }
    for (const username of ["ab", "x".repeat(21), "li na", "لينا", "lina!", "lina\n"]) {
      expect(withLogin({ username })).toEqual(["username"]);
    }
  });

  it("a password has 6 to 128 characters and is not trimmed", () => {
    for (const password of ["      ", "x".repeat(128), "a\nb\nc\n"]) {
      expect(withLogin({ password })).toEqual([]);
    }
    for (const password of ["12345", "x".repeat(129)]) {
      expect(withLogin({ password })).toEqual(["password"]);
    }
  });
});
