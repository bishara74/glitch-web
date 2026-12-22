import type { z } from "zod";
import { endpoints, type EndpointName } from "../../../src/server/ggleap/schemas";
import { schemaError } from "../errors";
import type { State } from "../state";

export type Context = { state: State; now: number };

type Input<N extends EndpointName> = z.output<(typeof endpoints)[N]["request"]>;
type Answer<N extends EndpointName> = z.input<(typeof endpoints)[N]["response"]>;

export type Runner = (rawInput: unknown, context: Context) => unknown;

/** Ties an endpoint to its shared schemas: the input is checked, the answer is typed. */
export function define<N extends EndpointName>(
  name: N,
  run: (input: Input<N>, context: Context) => Answer<N>,
): Record<N, Runner> {
  const runner: Runner = (rawInput, context) => {
    const parsed = endpoints[name].request.safeParse(rawInput);
    if (!parsed.success) throw schemaError(parsed.error);
    // TypeScript cannot link the parsed value to N by itself.
    return run(parsed.data as Input<N>, context);
  };
  return { [name]: runner } as Record<N, Runner>;
}

/** Fields the spec requires and GLITCH does not read. They are not in the shared schemas. */
export const alsoInSpec = <T extends object>(answer: T, unread: Record<string, unknown>): T => ({
  ...unread,
  ...answer,
});
