import { endpoints, type EndpointName } from "../../src/server/ggleap/schemas";
import { ApiError, DroppedResponseError } from "./errors";

type Fault = { left: number; endpoint?: EndpointName };

const isWrite = (name: EndpointName) => endpoints[name].kind === "write";

function consume(fault: Fault | null, name: EndpointName): boolean {
  if (!fault || fault.left <= 0) return false;
  if (fault.endpoint && fault.endpoint !== name) return false;
  fault.left -= 1;
  return true;
}

/** The trouble ordered through the control routes. */
export class Faults {
  failure: (Fault & { status: number; afterWrite: boolean }) | null = null;
  drop: Fault | null = null;
  latency: (Fault & { ms: number; lost: boolean }) | null = null;

  /** Before the call runs: throws when it was told to fail. Nothing is applied then. */
  before(name: EndpointName): void {
    if (this.failure && !this.failure.afterWrite) this.fail(this.failure, name);
  }

  /**
   * After a call that worked: loses its answer when told to. A write counts only when it
   * changed something. A read counts only when the rule names its endpoint.
   */
  after(name: EndpointName, changedSomething: boolean): void {
    const counts = (fault: Fault | null) =>
      isWrite(name) ? changedSomething : fault?.endpoint === name;
    if (counts(this.drop) && consume(this.drop, name)) throw new DroppedResponseError();
    if (this.failure?.afterWrite && counts(this.failure)) this.fail(this.failure, name);
  }

  takeLatency(name: EndpointName): { ms: number; lost: boolean } {
    if (!this.latency || !consume(this.latency, name)) return { ms: 0, lost: false };
    return { ms: this.latency.ms, lost: this.latency.lost };
  }

  private fail(failure: Fault & { status: number }, name: EndpointName): void {
    if (!consume(failure, name)) return;
    throw new ApiError(failure.status, "ForcedFailure", `Told to fail with ${failure.status}`);
  }
}
