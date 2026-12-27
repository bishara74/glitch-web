import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { serverEnv } from "@/lib/env";

/*
 * The PC password a customer chose, while it waits for staff's yes. The database holds only this
 * text, and the key is not in the database. A new JOB_SECRET makes the waiting ones unreadable.
 */

const VERSION = "v1";
const NONCE = 12;
const TAG = 16;

const key = () =>
  Buffer.from(hkdfSync("sha256", serverEnv().JOB_SECRET, "", "glitch pc login password v1", 32));

/** Bound to its booking, so that it can't be read as the password of another one. */
export function lockPassword(password: string, idempotencyKey: string): string {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce, { authTagLength: TAG });
  cipher.setAAD(Buffer.from(idempotencyKey.toLowerCase()));
  const locked = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return `${VERSION}.${Buffer.concat([nonce, locked, cipher.getAuthTag()]).toString("base64url")}`;
}

/** Null when it was locked with another key, for another booking, or changed. */
export function openPassword(text: string, idempotencyKey: string): string | null {
  const [version, body, ...rest] = text.split(".");
  const bytes = Buffer.from(body ?? "", "base64url");
  if (version !== VERSION || rest.length > 0 || bytes.length <= NONCE + TAG) return null;
  try {
    const cipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, NONCE), {
      authTagLength: TAG,
    });
    cipher.setAAD(Buffer.from(idempotencyKey.toLowerCase()));
    cipher.setAuthTag(bytes.subarray(-TAG));
    const opened = [cipher.update(bytes.subarray(NONCE, -TAG)), cipher.final()];
    return Buffer.concat(opened).toString("utf8");
  } catch {
    return null;
  }
}
