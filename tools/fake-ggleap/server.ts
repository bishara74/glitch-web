/** `pnpm fake:ggleap`: the fake ggLeap on this computer only. */
import { createFakeServer } from "./node-server";

const port = Number(process.env.FAKE_GGLEAP_PORT ?? 4010);

createFakeServer().listen(port, "127.0.0.1", () => {
  console.log(`Fake ggLeap: http://localhost:${port} (set GGLEAP_BASE_URL to this)`);
});
