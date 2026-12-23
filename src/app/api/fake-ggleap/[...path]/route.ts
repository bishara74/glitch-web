import { serverEnv } from "@/lib/env";
import {
  createFakeGgleap,
  DroppedResponseError,
  type FakeGgleap,
} from "../../../../../tools/fake-ggleap/handler";

const MOUNT = "/api/fake-ggleap";

let fake: FakeGgleap | undefined;

/** The fake ggLeap for Preview deployments. `env.ts` refuses the flag in production. */
async function handle(request: Request): Promise<Response> {
  if (serverEnv().FAKE_GGLEAP !== "1") return new Response(null, { status: 404 });

  const url = new URL(request.url);
  url.pathname = url.pathname.slice(MOUNT.length);
  fake ??= createFakeGgleap();
  try {
    return await fake.fetch(
      new Request(url, {
        method: request.method,
        headers: request.headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : await request.text(),
      }),
    );
  } catch (error) {
    if (!(error instanceof DroppedResponseError)) throw error;
    // A body that fails at once makes Next.js cut the connection. It also logs the error.
    return new Response(new ReadableStream({ start: (body) => body.error(error) }));
  }
}

// Every method, so that with the flag off nothing shows that the route exists.
export {
  handle as DELETE,
  handle as GET,
  handle as HEAD,
  handle as OPTIONS,
  handle as PATCH,
  handle as POST,
  handle as PUT,
};
