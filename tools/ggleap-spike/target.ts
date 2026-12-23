/** Where the calls go. */
export type Target = { url: string; isLocal: boolean; host: string; authToken: string };

/** Stops a run with a text for the developer. Nothing is wrong with the program. */
export class SpikeStop extends Error {
  override name = "SpikeStop";
}

const REAL_HOST = "api.ggleap.com";
const FILE = "the file .env.local, in the project folder";

/** Reads the two settings. No message ever holds a value. */
export function readTarget(env: Record<string, string | undefined>): Target {
  const address = env.GGLEAP_BASE_URL?.trim();
  const authToken = env.GGLEAP_AUTH_TOKEN?.trim();
  if (!address) {
    throw new SpikeStop(
      `The address of ggLeap is missing. Add this line to ${FILE}:\n\n` +
        `  GGLEAP_BASE_URL=https://${REAL_HOST}/production\n`,
    );
  }
  if (!authToken) {
    throw new SpikeStop(
      `The ggLeap token is missing. Add this line to ${FILE}, with the token from the ggLeap ` +
        `admin after the = sign:\n\n  GGLEAP_AUTH_TOKEN=\n\nDo not send the token to anyone.`,
    );
  }
  if (!URL.canParse(address)) {
    throw new SpikeStop(`GGLEAP_BASE_URL in ${FILE} is not a full address.`);
  }
  const { hostname, host, protocol } = new URL(address);
  const isLocal = ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
  // The token travels there, so a typing mistake must not send it to somebody else.
  if (!isLocal && (hostname !== REAL_HOST || protocol !== "https:")) {
    throw new SpikeStop(
      `GGLEAP_BASE_URL in ${FILE} must start with https://${REAL_HOST}/ (or be the fake ggLeap ` +
        `on this computer). Nothing was sent.`,
    );
  }
  return { url: address, isLocal, host, authToken };
}
