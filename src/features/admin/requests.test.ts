// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { requestsPageData } from "./requests";

const mocks = vi.hoisted(() => ({ liveAt: vi.fn() }));
const answer = (data: unknown) => ({ throwOnError: () => Promise.resolve({ data }) });

vi.mock("@/server/db/server", () => ({
  currentUser: () => Promise.resolve({ role: "staff" }),
  userClient: () =>
    Promise.resolve({
      rpc: () =>
        answer({
          as_of: "2026-12-27T12:00:00Z",
          utc_offset_minutes: null,
          waiting: [],
          recent: [],
        }),
      from: () => ({ select: () => ({ single: () => answer({ live_at: mocks.liveAt() }) }) }),
    }),
}));

describe("requestsPageData", () => {
  it.each(["2026-12-27T11:59:00+00:00", null])(
    "returns when ggLeap was last read: %s",
    async (at) => {
      mocks.liveAt.mockReturnValue(at);
      const result = await requestsPageData();
      expect(result).toMatchObject({ status: "ready", data: { liveAt: at, waiting: [] } });
    },
  );
});
