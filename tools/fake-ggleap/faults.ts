import { endpoints, type EndpointName } from "../../src/server/ggleap/schemas";
import { ApiError } from "./errors";

type Fault = { left: number; endpoint?: EndpointName };

/** POST endpoints that change something. */
const isWrite = (name: EndpointName) =>
  endpoints[name].method === "POST" &&
  name !== "authorization/public-api/auth" &&
  name !== "bookings/get-available-machines";

function consume(fault: Fault | null, name: EndpointName): boolean {
  if (!fault || fault.left <= 0) return false;
  if (fault.endpoint && fault.endpoint !== name) return false;
  fault.left -= 1;
  return true;
}

/** The trouble ordered through the control routes. */
export class Faults {
  failure: (Fault & { status: number }) | null = null;
  drop: Fault | null = null;
  latency: (Fault & { ms: number }) | null = null;

  /** Throws when this call was told to fail. Nothing is applied then. */
  failIfTold(name: EndpointName): void {
    if (this.failure && consume(this.failure, name)) {
      const { status } = this.failure;
      throw new ApiError(status, "ForcedFailure", `Told to fail with ${status}`);
    }
  }

  /** Without an endpoint, only writes use up a drop. */
  takeDrop(name: EndpointName): boolean {
    return (this.drop?.endpoint !== undefined || isWrite(name)) && consume(this.drop, name);
  }

  takeLatency(name: EndpointName): number {
    return this.latency && consume(this.latency, name) ? this.latency.ms : 0;
  }
}
