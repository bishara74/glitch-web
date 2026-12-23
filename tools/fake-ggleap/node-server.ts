import { createServer, type IncomingMessage, type Server } from "node:http";
import { unexpected } from "./errors";
import { createFakeGgleap, DroppedResponseError, type FakeGgleap } from "./handler";

async function toRequest(message: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = [];
  for await (const chunk of message) chunks.push(Buffer.from(chunk));
  const headers = new Headers();
  for (const [name, value] of Object.entries(message.headers)) {
    if (value !== undefined) headers.set(name, [value].flat().join(", "));
  }
  const { method = "GET", url = "/" } = message;
  const body = chunks.length > 0 && method !== "GET" ? Buffer.concat(chunks) : undefined;
  return new Request(new URL(url, "http://localhost"), { method, headers, body });
}

/** Puts the fake behind a real HTTP server. A dropped response cuts the connection. */
export function createFakeServer(fake: FakeGgleap = createFakeGgleap()): Server {
  return createServer(async (message, response) => {
    try {
      const answer = await fake.fetch(await toRequest(message));
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(Buffer.from(await answer.arrayBuffer()));
    } catch (error) {
      if (error instanceof DroppedResponseError || response.headersSent) {
        message.socket.destroy();
        return;
      }
      const answer = unexpected(error);
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(await answer.text());
    }
  });
}
