// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseLocalApiUrl, parseLocalDatabaseUrl } from "./local-address";

function messageFrom(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return String(error);
  }
  return "no error";
}

describe("the address the database tests may use", () => {
  it.each([
    ["postgresql://postgres:pass@127.0.0.1:54322/postgres", "127.0.0.1"],
    ["postgres://postgres:pass@localhost:54322/postgres", "localhost"],
    ["postgresql://postgres:pass@[::1]:54322/postgres", "::1"],
  ])("accepts %s", (address, host) => {
    expect(parseLocalDatabaseUrl(address)).toEqual({
      host,
      port: 54322,
      user: "postgres",
      password: "pass",
      database: "postgres",
    });
  });

  it("ignores a second host hidden in the query", () => {
    const parsed = parseLocalDatabaseUrl("postgresql://u:p@localhost/db?host=db.example.com");
    expect(parsed.host).toBe("localhost");
  });

  it.each([
    "postgresql://postgres:hunter2@db.example.com:5432/postgres",
    "postgresql://postgres:hunter2@localhost.example.com/postgres",
    "postgresql://localhost:hunter2@db.example.com/postgres",
    "postgresql://postgres:hunter2@127.0.0.2/postgres",
    "https://user:hunter2@localhost/postgres",
    "host=db.example.com password=hunter2",
  ])("refuses another address without printing it (%#)", (address) => {
    const message = messageFrom(() => parseLocalDatabaseUrl(address));
    expect(message).toMatch(/^Error: SUPABASE_DB_URL (must be on this computer|is not a Postgres)/);
    expect(message).not.toMatch(/hunter2|example|127/);
  });

  it("says so when the address is missing", () => {
    expect(messageFrom(() => parseLocalDatabaseUrl(undefined))).toContain("is missing");
  });

  it("holds the web address to the same rule", () => {
    expect(parseLocalApiUrl("http://127.0.0.1:54321")).toBe("http://127.0.0.1:54321");
    const message = messageFrom(() => parseLocalApiUrl("https://abc.example.com"));
    expect(message).toContain("on this computer");
    expect(message).not.toContain("example");
  });
});
