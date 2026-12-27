// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { decideRequest } from "./requestActions";

const mocks = vi.hoisted(() => ({
  currentUser: vi.fn(),
  userClient: vi.fn(),
  refresh: vi.fn(),
  headers: vi.fn(),
  lookForRequest: vi.fn(),
  sendBookingNow: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/server/db/server", () => ({
  currentUser: mocks.currentUser,
  userClient: mocks.userClient,
}));
vi.mock("next/cache", () => ({ refresh: mocks.refresh }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@/server/booking/look", () => ({ lookForRequest: mocks.lookForRequest }));
vi.mock("@/server/booking/send", () => ({ sendBookingNow: mocks.sendBookingNow }));

const bookingId = "3f0c8a52-6f0e-4d7a-9a51-0d5b1b1f7c11";
function form(fields: Record<string, string> = {}) {
  const data = new FormData();
  for (const [name, value] of Object.entries({ bookingId, decision: "confirm", ...fields })) {
    data.set(name, value);
  }
  return data;
}
const answers = (data: unknown) =>
  mocks.rpc.mockReturnValue({ throwOnError: vi.fn().mockResolvedValue({ data }) });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.currentUser.mockResolvedValue({ role: "staff" });
  mocks.userClient.mockResolvedValue({ rpc: mocks.rpc });
  mocks.headers.mockResolvedValue(new Headers());
  answers("approved");
});

describe("who may decide", () => {
  it.each([null, { role: "customer" }])("%o may not, and costs ggLeap nothing", async (user) => {
    mocks.currentUser.mockResolvedValue(user);
    expect(await decideRequest(null, form())).toBe("forbidden");
    expect(mocks.lookForRequest).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});

describe("what is sent", () => {
  it.each<Record<string, string>>([
    { bookingId: "pc-01" },
    { decision: "approve" },
    { decision: "refuse" },
    { decision: "refuse", reason: "because" },
    { decision: "same" },
    { decision: "different", ggleapBooking: "that one" },
  ])("%o is invalid", async (fields) => {
    expect(await decideRequest(null, form(fields))).toBe("invalid");
    expect(mocks.lookForRequest).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("looks in ggLeap first, and decides as the person, from their address and device", async () => {
    answers("refused");
    mocks.headers.mockResolvedValue(
      new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1", "user-agent": "Tablet" }),
    );
    const sent = form({ decision: "refuse", reason: "center_closed", actor: "somebody" });
    expect(await decideRequest(null, sent)).toBe("refused");
    expect(mocks.rpc).toHaveBeenCalledWith("decide_request", {
      p_booking_id: bookingId,
      p_decision: "refuse",
      p_reason: "center_closed",
      p_ggleap_booking: undefined,
      p_ip: "203.0.113.9",
      p_user_agent: "Tablet",
    });
    const [look] = mocks.lookForRequest.mock.invocationCallOrder;
    const [decision] = mocks.rpc.mock.invocationCallOrder;
    expect(look).toBeLessThan(decision ?? 0);
    expect(mocks.sendBookingNow).not.toHaveBeenCalled();
  });

  it.each(["same", "different"])(
    "%s goes with the booking of ggLeap it is about",
    async (decision) => {
      answers(decision === "same" ? "confirmed" : "noted");
      const ggleapBooking = "7d3a52f0-1111-4222-8333-944455556666";
      const result = await decideRequest(null, form({ decision, ggleapBooking }));
      expect(result).toBe(decision === "same" ? "confirmed" : "noted");
      expect(mocks.rpc).toHaveBeenCalledWith(
        "decide_request",
        expect.objectContaining({ p_decision: decision, p_ggleap_booking: ggleapBooking }),
      );
      expect(mocks.sendBookingNow).not.toHaveBeenCalled();
    },
  );

  it("leaves out an address that is none", async () => {
    mocks.sendBookingNow.mockResolvedValue({ status: "confirmed" });
    mocks.headers.mockResolvedValue(new Headers({ "x-real-ip": "'; drop table" }));
    await decideRequest(null, form());
    expect(mocks.rpc).toHaveBeenCalledWith(
      "decide_request",
      expect.objectContaining({ p_ip: undefined }),
    );
  });
});

describe("the answer", () => {
  it.each([
    [{ status: "confirmed" }, "confirmed"],
    [{ status: "pending_sync" }, "sending"],
    [{ status: "requested" }, "needs_answer"],
    [{ status: "failed", stations: [] }, "failed"],
  ])("approved, and ggLeap says %o: %s", async (outcome, result) => {
    mocks.sendBookingNow.mockResolvedValue(outcome);
    expect(await decideRequest(null, form())).toBe(result);
    expect(mocks.sendBookingNow).toHaveBeenCalledWith(bookingId);
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it.each([
    "confirmed",
    "in_ggleap",
    "already_decided",
    "expired",
    "clash",
    "needs_answer",
    "changed",
    "forbidden",
  ])("%s is passed on, and nothing is sent", async (answer) => {
    answers(answer);
    expect(await decideRequest(null, form())).toBe(answer);
    expect(mocks.sendBookingNow).not.toHaveBeenCalled();
  });

  it("is unavailable when the database can't be reached or says something else", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    answers("perhaps");
    expect(await decideRequest(null, form())).toBe("unavailable");
    mocks.currentUser.mockRejectedValue(new Error("down"));
    expect(await decideRequest(null, form())).toBe("unavailable");
    logged.mockRestore();
  });
});
