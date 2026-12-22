import { createHmac, timingSafeEqual } from "node:crypto";

export const JWT_LIFE_SECONDS = 600;

// Not a secret: it only signs tokens for this fake. A fixed key lets every copy of the
// fake (Preview runs several) accept the others' tokens.
const FAKE_KEY = "fake-ggleap-signing-key";

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const sign = (text: string) => createHmac("sha256", FAKE_KEY).update(text).digest("base64url");

export function issueJwt(now: number): string {
  const iat = Math.floor(now / 1000);
  const text = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ iat, exp: iat + JWT_LIFE_SECONDS })}`;
  return `${text}.${sign(text)}`;
}

/** Checks an `Authorization` header: "Bearer " and a JWT that this fake signed and is not expired. */
export function isAuthorized(header: string | null, now: number): boolean {
  const [, payload, text, signature] =
    /^Bearer (?=[\w-]+\.([\w-]+)\.)([\w-]+\.[\w-]+)\.([\w-]+)$/.exec(header ?? "") ?? [];
  if (!payload || !text || !signature) return false;
  const expected = Buffer.from(sign(text));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { exp: number };
  return now < exp * 1000;
}
