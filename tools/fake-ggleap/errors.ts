import type { z } from "zod";
import type { errorResponseSchema } from "../../src/server/ggleap/schemas";

/**
 * A refused call. The status codes and bodies are guesses: the spec shows only 200 and 204
 * (spikes S2, S8 and S9 settle them).
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly failures: { PropertyName: string; Message: string }[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }

  toResponse(): Response {
    const body: z.input<typeof errorResponseSchema> = {
      Message: this.message,
      ErrorCode: this.code,
      ValidationFailures: this.failures,
    };
    return Response.json(body, { status: this.status });
  }
}

export const invalid = (property: string, message: string) =>
  new ApiError(400, "ValidationFailed", message, [{ PropertyName: property, Message: message }]);

/** Something the fake did not expect. Real servers answer 500 then, and so does this one. */
export function unexpected(error: unknown): Response {
  console.error("Fake ggLeap:", error);
  return new ApiError(500, "InternalError", "The fake ggLeap failed").toResponse();
}

export const notFound = (what: string) => new ApiError(404, "NotFound", `${what} was not found`);

export function schemaError(error: z.ZodError): ApiError {
  const failures = error.issues.map((issue) => ({
    PropertyName: issue.path.join("."),
    Message: issue.message,
  }));
  return new ApiError(400, "ValidationFailed", "The request is not valid", failures);
}

/** The call was applied and its answer got lost, as in a timeout or a cut connection. */
export class DroppedResponseError extends Error {
  constructor() {
    super("The fake ggLeap dropped this response");
    this.name = "DroppedResponseError";
  }
}
