import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readText } from "../../src/server/ggleap/read-text";
import type { EndpointName } from "../../src/server/ggleap/schemas";
import { SIGN_IN } from "../../src/server/ggleap/send";

export type Recorded = {
  endpoint: EndpointName;
  /** What the spike was doing. Our own words. */
  step: string;
  ms: number;
  status: number | "no answer";
  headers: Record<string, string>;
  request: unknown;
  response: unknown;
};

const usefulHeader = /^(retry-after|content-type|(x-)?rate-?limit[\w-]*)$/i;
const secretField = /password|token$|otp/i;

function parse(text: string): unknown {
  try {
    return text === "" ? null : JSON.parse(text);
  } catch {
    return text;
  }
}

function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      secretField.test(key) && key !== "PaginationToken" ? "[hidden]" : withoutSecrets(item),
    ]),
  );
}

/**
 * Sits between the client and the network and keeps every answer as it came. Each one is on the
 * disk at once, in the folder that git ignores. The sign-in is left out: its answer is the token.
 */
export class Recorder {
  readonly calls: Recorded[] = [];
  step = "start";
  private readonly secrets: string[];
  private readonly notes: { question: string; text: string }[] = [];

  constructor(
    private readonly options: {
      send: (request: Request) => Promise<Response>;
      now: () => number;
      baseUrl: string;
      authToken: string;
      /** Null: keep the answers in memory only. */
      folder: string | null;
    },
  ) {
    this.secrets = [options.authToken];
  }

  /** Hides a value everywhere, also in the raw files. */
  addSecret(value: string): void {
    if (value) this.secrets.push(value);
  }

  fetch = async (request: Request): Promise<Response> => {
    const { baseUrl, now, send } = this.options;
    const url = new URL(request.url);
    const base = new URL(baseUrl).pathname.replace(/\/+$/, "");
    const endpoint = url.pathname.slice(base.length + 1) as EndpointName;
    if (endpoint === SIGN_IN) return send(request);

    const body = request.method === "POST" ? await request.clone().text() : null;
    const recorded: Recorded = {
      endpoint,
      step: this.step,
      ms: 0,
      status: "no answer",
      headers: {},
      request: withoutSecrets(body === null ? Object.fromEntries(url.searchParams) : parse(body)),
      response: null,
    };
    const start = now();
    try {
      const response = await send(request);
      const text = await readText(response);
      if (text === null) throw new Error("The answer is larger than 5 MB");
      recorded.status = response.status;
      recorded.headers = Object.fromEntries(
        [...response.headers].filter(([name]) => usefulHeader.test(name)),
      );
      recorded.response = parse(this.clean(text));
      const { status, headers } = response;
      return new Response(text === "" ? null : text, { status, headers });
    } finally {
      recorded.ms = Math.round(now() - start);
      this.calls.push(recorded);
      this.save(recorded);
    }
  };

  /** Keeps a text beside the raw answers, in `notes.json`. */
  addNote(question: string, text: string): void {
    this.notes.push({ question, text: this.clean(text) });
    const { folder } = this.options;
    if (!folder) return;
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "notes.json"), `${JSON.stringify(this.notes, null, 2)}\n`);
  }

  private clean(text: string): string {
    return this.secrets.reduce((left, secret) => left.replaceAll(secret, "[hidden]"), text);
  }

  private save(recorded: Recorded): void {
    const { folder } = this.options;
    if (!folder) return;
    mkdirSync(folder, { recursive: true });
    const name = fileName(this.calls.length, recorded);
    writeFileSync(join(folder, name), `${this.clean(JSON.stringify(recorded, null, 2))}\n`);
  }
}

/** "03-bookings-create.json" */
export const fileName = (number: number, { endpoint }: Recorded): string =>
  `${String(number).padStart(2, "0")}-${endpoint.replaceAll("/", "-")}.json`;
