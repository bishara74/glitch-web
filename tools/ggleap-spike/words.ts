import { isKnownField } from "../../src/server/ggleap/field-names";
import type { Recorded } from "./recorder";

/**
 * ggLeap's own sentences, in a fixture or on the screen. A sentence can hold a customer's name, so
 * only words from this list are shown. The full text is in the raw files.
 */
const plain = new Set(
  `adjust awarded canceled coins generic guest offer payment play prize reset sale show spent
  a about above access after again ago all allowed already an and another any api are as at available
  back balance be been before below between body book booked booking bookings both by call calls can
  cannot cash card cart center change changed character characters closed code console consoles
  contain contains could create created customer daily date day days delete deleted denied device
  devices did different digits disabled do does duplicate duration each either email employee empty
  end error errors exceed exceeded exist exists expected expired failed field fields for format found
  free from future get given greater group groups has have hour hours id ids if in internal invalid is
  it item items least length less limit limits local locked long longer look lower machine machines
  many match maximum may method minimum minute minutes missing must name need needs negative no none
  not nothing null number numbers of off offline on one only online open or other out over overlap
  overlapping overlaps parameter password past pc pcs per permission permissions phone plan please
  positive present product products property quantity quota range rate reached reason refund refunded
  request requested requests require required retry round rounded same seconds selected server session
  sessions set short should size some something start started state status such support supported taken
  than that the their there this time timeout times to today token too transaction transactions try two
  type unable unauthorized unavailable unexpected unique unknown until update updated upper use used
  user username users valid validation value values was wait went were when which while will with within
  without wrong year you your zero`.split(/\s+/),
);

export function plainWords(text: string): string {
  return text.slice(0, 500).replace(/[\p{L}\p{M}\p{N}_@.+%-]+/gu, (found) => {
    const [, word = "", end = ""] = /^(.*?)([.]*)$/u.exec(found) ?? [];
    const isShort = /^\d{1,4}(\.\d{1,2})?$/.test(word);
    return isShort || plain.has(word.toLowerCase()) ? found : `[word]${end}`;
  });
}

/** A word of ggLeap's, like "NoShow". It is shown when it is made of plain words only. */
export function plainName(text: string): string {
  const parts = text.split(/(?=[A-Z])/);
  return parts.every((part) => plain.has(part.toLowerCase())) ? text : plainWords(text);
}

/** How ggLeap said no: the status, and the texts in the body. */
export function describeRefusal(
  refused: Pick<Recorded, "status" | "headers" | "response">,
): string {
  const { status, headers, response } = refused;
  const fields = typeof response === "object" && response !== null ? Object.entries(response) : [];
  const texts = fields
    .filter((field): field is [string, string] => typeof field[1] === "string")
    .map(([name, value]) => {
      const isCode = name === "ErrorCode" && /^\w{1,40}$/.test(value);
      return `${isKnownField(name) ? name : "<field>"} "${isCode ? value : plainWords(value)}"`;
    });
  const wait = headers["retry-after"];
  if (wait && /^\d{1,6}$/.test(wait)) texts.push(`Retry-After ${wait}`);
  return [`status ${status}`, ...texts].join(", ");
}
