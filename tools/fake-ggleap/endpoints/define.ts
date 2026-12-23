import type { z } from "zod";
import { endpoints, type EndpointName } from "../../../src/server/ggleap/schemas";
import { schemaError } from "../errors";
import type { State } from "../state";

export type Context = { state: State; now: number };

type Input<N extends EndpointName> = z.output<(typeof endpoints)[N]["request"]>;
type Answer<N extends EndpointName> = z.input<(typeof endpoints)[N]["response"]>;

/** Checks the input, or throws. What it returns runs the endpoint. */
export type Runner = (rawInput: unknown) => { input: unknown; run: (context: Context) => unknown };

/** Ties an endpoint to its shared schemas: the input is checked, the answer is typed. */
export function define<N extends EndpointName>(
  name: N,
  run: (input: Input<N>, context: Context) => Answer<N>,
): Record<N, Runner> {
  const runner: Runner = (rawInput) => {
    const parsed = endpoints[name].request.safeParse(rawInput);
    if (!parsed.success) throw schemaError(parsed.error);
    // TypeScript cannot link the parsed value to N by itself.
    const input = parsed.data as Input<N>;
    return { input, run: (context) => run(input, context) };
  };
  return { [name]: runner } as Record<N, Runner>;
}

/** Fields the spec requires and GLITCH does not read. They are not in the shared schemas. */
export const alsoInSpec = <T extends object>(answer: T, unread: Record<string, unknown>): T => ({
  ...unread,
  ...answer,
});
