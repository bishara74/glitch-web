import { z } from "zod";
import { SpikeStop, type Target } from "./target";

type Send = (request: Request) => Promise<Response>;

/** The control routes of the fake ggLeap: what staff and customers do there. */
export class FakeCenter {
  private ahead = 0;

  constructor(
    private readonly target: Target,
    private readonly send: Send,
  ) {
    if (!target.isLocal) throw new Error("Only for the fake ggLeap");
  }

  async control(route: string, body: unknown): Promise<unknown> {
    const url = `${this.target.url.replace(/\/+$/, "")}/__control/${route}`;
    const answer = await this.send(
      new Request(url, { method: "POST", body: JSON.stringify(body) }),
    );
    if (!answer.ok) throw new Error(`The fake refused the control route ${route}`);
    return answer.json();
  }

  /** Takes over the fake's time. An earlier run may have moved it. */
  async sync(): Promise<void> {
    try {
      const { now } = z.object({ now: z.string() }).parse(await this.control("clock", {}));
      this.ahead = Date.parse(now) - Date.now();
    } catch {
      throw new SpikeStop(
        `There is no fake ggLeap at ${this.target.host}. Start it in another terminal with \`pnpm fake:ggleap\`.`,
      );
    }
  }

  /** The fake's time, which runs ahead of ours after a `sleep`. */
  now = (): number => Date.now() + this.ahead;

  /** Moves the fake's clock instead of waiting. */
  sleep = async (ms: number): Promise<void> => {
    this.ahead += ms;
    await this.control("clock", { advanceSeconds: ms / 1000 });
  };
}
