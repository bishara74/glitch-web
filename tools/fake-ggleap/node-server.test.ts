// @vitest-environment node
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFakeServer } from "./node-server";

const server = createFakeServer();
let base = "";

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

const post = (path: string, body: object, headers: Record<string, string> = {}) =>
  fetch(`${base}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("the Node server", () => {
  it("serves the fake over HTTP and cuts the connection for a dropped response", async () => {
    const auth = await post("authorization/public-api/auth", { AuthToken: "a-token" });
    const { Jwt } = (await auth.json()) as { Jwt: string };
    const headers = { authorization: `Bearer ${Jwt}`, "x-correlation-id": "k1" };
    const balances = () => fetch(`${base}/coins/all-balances`, { headers });
    expect((await balances()).status).toBe(200);

    await post("__control/drop-response", {});
    const newUser = { User: { Username: "over_http", Password: "xy" } };
    await expect(post("users/create", newUser, headers)).rejects.toThrow("fetch failed");

    const exists = await fetch(`${base}/users/check-username?Username=over_http`, { headers });
    expect(await exists.json()).toEqual({ Exists: true });
  });
});
