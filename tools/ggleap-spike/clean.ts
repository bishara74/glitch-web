import { isKnownField, isUuid, shownKeys } from "../../src/server/ggleap/field-names";
import type { Recorded } from "./recorder";
import { plainWords } from "./words";

/** The names of the bookings and customers that the spikes make. */
export const ourCode = /^glitch[-_]spike[-_][a-z0-9_-]{1,24}$/i;

const listOfIds = /^(Machines|SelectedMachines|Consoles|Users|Guests)$/;
const idKey = /(Uuids?|^TransactionId)(\[\])?$/;
const dateKey = /^(Date|DateTime|Start|End|\w+Local|\w+Update|\w+At|\w+DateTime|LastSeen)$/;
const date = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
/** Fields that hold one word from a list of ggLeap's. */
const wordKey =
  /^(State|Type|DeviceType|ProductType|PredefinedProductType|Status|Source|Action|Actions\[\]|Reason|DeleteReason|PaymentMethod|RefundSource|CreatedFromClient|ErrorCode|PropertyName|Error|TimeFrameType|Period)$/;
/** The fields that are numbers in ggLeap's spec. A phone or a name can come as a number too. */
const numberKey =
  /^(Duration|Days|Limit|PageSize|PageOffset|PeriodOffset|ExpiresInMinutes|Quantity|Balances?|Amount|TimeRemaining|Total|TotalGross|TotalCoins|TotalQuantity|GrossTotalValue|Seconds|QuestCoins|ChallengeCoins|TimesAwarded|UserCount|ProductDiscountRate|OfferDiscountRate|Price|UserGroupPrices)$/;
const word = /^[A-Za-z][A-Za-z0-9.]{0,39}$/;
const sentenceKey = /^(Message|Errors)$/;
const nameKey = /name$/i;
/** Text written by us, with values that say nothing about anybody. */
const ourText = /^(controllers|spike)$/;

/**
 * Makes an answer fit for git. Everything is replaced unless a rule lets it through, and the same
 * value gets the same replacement in the whole run, so a fixture still shows what belongs together.
 */
export class Cleaner {
  private readonly replaced = new Map<string, Map<string, string>>();

  clean(recorded: Recorded): Omit<Recorded, "ms"> {
    const { endpoint, step, status } = recorded;
    return {
      endpoint,
      step,
      status,
      headers: this.headers(recorded.headers),
      request: this.value(recorded.request, "", true),
      response: this.value(recorded.response, "", true),
    };
  }

  private replace(kind: string, value: string, make: (n: number) => string): string {
    const known = this.replaced.get(kind) ?? new Map<string, string>();
    this.replaced.set(kind, known);
    const before = known.get(value.toLowerCase());
    if (before !== undefined) return before;
    const made = make(known.size + 1);
    known.set(value.toLowerCase(), made);
    return made;
  }

  private id(value: string): string {
    if (value === "") return "";
    return isUuid(value)
      ? this.replace("uuid", value, (n) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`)
      : this.replace("id", value, (n) => `id-${n}`);
  }

  private headers(headers: Record<string, string>): Record<string, string> {
    return Object.fromEntries(
      Object.entries(headers).map(([name, value]) => {
        const isPlain =
          /^[\d.,;= ]{1,40}$/.test(value) ||
          /^application\/[\w.+-]+(; charset=utf-8)?$/i.test(value);
        return [name, isPlain ? value : "<text>"];
      }),
    );
  }

  private text(value: string, key: string, isKnown: boolean): string {
    if (value === "" || value === "[hidden]" || ourCode.test(value)) return value;
    if (key === "PaginationToken") return this.replace("page", value, (n) => `page-${n}`);
    if (idKey.test(key) || listOfIds.test(key)) return this.id(value);
    if (!isKnown) return /^-?\d{1,6}(\.\d{1,2})?$/.test(value) ? value : "<text>";
    if (dateKey.test(key) && date.test(value)) return value;
    if (wordKey.test(key) && word.test(value)) return value;
    if (sentenceKey.test(key)) return plainWords(value);
    if (key === "Color" && /^#[0-9a-f]{6}$/i.test(value)) return value;
    if (ourText.test(key) && /^\w{1,12}$/.test(value)) return value;
    if (/email/i.test(key)) {
      return this.replace("email", value, (n) => `person${n}@example.test`);
    }
    if (/phone/i.test(key)) {
      // No country has the code 999.
      return this.replace("phone", value, (n) => `+999${String(n).padStart(9, "0")}`);
    }
    if (nameKey.test(key)) return this.replace("name", value, (n) => `Name ${n}`);
    return this.replace("text", value, (n) => `Text ${n}`);
  }

  private value(value: unknown, key: string, isKnown: boolean): unknown {
    if (value === null || value === undefined) return value;
    if (typeof value === "string") return this.text(value, key, isKnown);
    if (typeof value === "boolean") return isKnown ? value : "<boolean>";
    if (typeof value === "number") return numberKey.test(key) ? value : "<number>";
    if (typeof value !== "object") return `<${typeof value}>`;
    if (Array.isArray(value)) return value.map((item) => this.value(item, key, isKnown));
    const keys = Object.keys(value);
    const isShown = shownKeys(keys);
    return Object.fromEntries(
      Object.entries(value).map(([name, item]) => {
        // A map from an id to a value belongs to the field above it.
        if (isUuid(name)) return [this.id(name), this.value(item, key, isKnown)];
        const known = isKnownField(name) || ourText.test(name);
        if (known || isShown(name)) return [name, this.value(item, name, known)];
        return [this.replace("key", name, (n) => `key-${n}`), this.value(item, name, false)];
      }),
    );
  }
}
