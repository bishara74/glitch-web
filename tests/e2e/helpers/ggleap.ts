import { DroppedResponseError, createFakeGgleap } from "../../../tools/fake-ggleap/handler";
import { createFakeServer } from "../../../tools/fake-ggleap/node-server";
import type { Server } from "node:http";
import { testEnv } from "../test-env";

/** The one address where the tests' server looks for ggLeap. Waits while another spec's fake has it. */
export async function listenAsGgleap(server: Server): Promise<void> {
  const { hostname, port } = new URL(testEnv.GGLEAP_BASE_URL);
  for (;;) {
    const error = await new Promise<NodeJS.ErrnoException | undefined>((resolve) => {
      const listening = () => resolve(undefined);
      server.once("listening", listening);
      server.once("error", (failed) => {
        server.off("listening", listening);
        resolve(failed);
      });
      server.listen(Number(port), hostname);
    });
    if (!error) return;
    if (error.code !== "EADDRINUSE") throw error;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

/**
 * The fake ggLeap where the tests' server looks for ggLeap, for one machine alone. Other specs run
 * beside it and count on ggLeap not answering: whatever is not about this machine's booking is cut,
 * and so is every other question (the live state, one booking by itself).
 */
export async function startGgleap(machine: string) {
  const fake = createFakeGgleap();
  const passes = async (request: Request) => {
    const { pathname } = new URL(request.url);
    if (/\/(auth|bookings\/get-bookings|bookings\/delete)$/.test(pathname)) return true;
    if (!pathname.endsWith("/bookings/create")) return false;
    const { Booking } = (await request.clone().json()) as { Booking: { Machines: string[] } };
    return Booking.Machines.length === 1 && Booking.Machines[0] === machine;
  };
  const server = createFakeServer({
    ...fake,
    async fetch(request) {
      if (!(await passes(request))) throw new DroppedResponseError();
      return fake.fetch(request);
    },
  });
  await listenAsGgleap(server);
  return {
    /** The bookings that are there now. */
    async bookings(): Promise<unknown[]> {
      const address = "http://fake.test/__control/list-bookings";
      const answer = await fake.fetch(new Request(address, { method: "POST", body: "{}" }));
      const { bookings } = (await answer.json()) as { bookings: { deleted: boolean }[] };
      return bookings.filter(({ deleted }) => !deleted);
    },
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
