const HIDDEN = "[hidden]";

const secretKey = /password|authorization|token|jwt|secret|otp$|api-?key/i;
const personalKey = /email|firstname|lastname|fullname|guestname|username|birthdate|notes/i;
const phoneKey = /phone|whatsapp/i;

const jwtText = /eyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g;
const bearerText = /bearer\s+[^\s"',]+/gi;
const emailText = /[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi;
/** Nine to fifteen digits, with or without separators. */
const phoneText = /(?<![\w-])\+?\d(?:[\s().-]{0,2}\d){8,14}(?!\w)/g;

/** "+970 599 123 456" becomes "...456". */
function hidePhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length > 3 ? `...${digits.slice(-3)}` : HIDDEN;
}

function redactText(text: string, secrets: readonly string[]): string {
  return secrets
    .filter(Boolean)
    .reduce((left, secret) => left.replaceAll(secret, HIDDEN), text)
    .replace(jwtText, HIDDEN)
    .replace(bearerText, HIDDEN)
    .replace(emailText, HIDDEN)
    .replace(phoneText, hidePhone);
}

/**
 * A copy that is safe to log: no secrets, no names or addresses, and only the last three digits of
 * a phone. `secrets` are values to hide wherever they appear, for an answer that repeats one.
 * Lists are cut to three items, so a refused answer never writes every customer to the log.
 */
export function redact(value: unknown, secrets: readonly string[] = []): unknown {
  if (typeof value === "string") return redactText(value, secrets);
  if (typeof value === "number") {
    const text = String(value);
    const safe = redactText(text, secrets);
    return safe === text ? value : safe;
  }
  if (Array.isArray(value)) {
    const items = value.slice(0, 3).map((item) => redact(item, secrets));
    return value.length > 3 ? [...items, `and ${value.length - 3} more`] : items;
  }
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]: [string, unknown]) => {
      if (item === null || item === undefined) return [key, item];
      if (secretKey.test(key) || personalKey.test(key)) return [key, HIDDEN];
      if (phoneKey.test(key) && ["string", "number"].includes(typeof item)) {
        return [key, hidePhone(String(item))];
      }
      return [redactText(key, secrets), redact(item, secrets)];
    }),
  );
}

/** The password and token values inside a request, so that an answer quoting one is hidden too. */
export function secretsIn(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, item]: [string, unknown]) =>
    typeof item === "string" ? (secretKey.test(key) ? [item] : []) : secretsIn(item),
  );
}
