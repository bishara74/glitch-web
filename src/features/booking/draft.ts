/* What the details screen keeps in the tab, to survive Google, a reload and the language switch. */
import { z } from "zod";
import type { KeyStore } from "./useBookingRequest";

/*
 * Only what the customer typed, never what came from the account. The password has no place here,
 * so that it can't be kept by mistake.
 */
const schema = z.object({
  /** Who typed it: `ownerOf` the account that was signed in, or null for a guest. */
  owner: z.string().nullable(),
  name: z.string(),
  phone: z.string(),
  whatsapp: z.boolean(),
  username: z.string(),
  /** The idempotency key of each choice that was pressed. */
  keys: z.record(z.string(), z.string()),
});
export type Draft = z.output<typeof schema>;

const storageName = "glitch.details-draft";
const empty: Draft = {
  owner: null,
  name: "",
  phone: "",
  whatsapp: true,
  username: "",
  keys: {},
};

/** A short mark of an account, so that its address or number is not kept in the tab. */
export function ownerOf(label: string | undefined): string | null {
  if (label === undefined) return null;
  let mark = 2166136261;
  for (const letter of label) mark = Math.imul(mark ^ (letter.codePointAt(0) ?? 0), 16777619);
  return (mark >>> 0).toString(36);
}

/** A guest's draft goes on with whoever signs in; an account's is for that account alone. */
const isFor = (draft: Draft, owner: string | null) => draft.owner === null || draft.owner === owner;

/* Storage can be switched off or full. The page then knows only what it has in memory. */
export function readDraft(): Draft {
  try {
    return schema.parse(JSON.parse(window.sessionStorage.getItem(storageName) ?? "null"));
  } catch {
    return { ...empty, keys: {} };
  }
}

function write(draft: Draft): void {
  try {
    window.sessionStorage.setItem(storageName, JSON.stringify(draft));
  } catch {
    // Nothing to do: see above.
  }
}

/** The draft, if it is for this owner; somebody else's is dropped. */
export function takeDraft(owner: string | null): Draft {
  const draft = readDraft();
  if (isFor(draft, owner)) return draft;
  dropDraft();
  return { ...empty, keys: {} };
}

export function keepDraft(values: Omit<Draft, "keys">): void {
  const before = readDraft();
  const keys = isFor(before, values.owner) ? before.keys : {};
  const { name, phone, username, whatsapp } = values;
  // Nothing typed and nothing pressed: there is no draft.
  if (!name && !phone && !username && whatsapp && Object.keys(keys).length === 0) dropDraft();
  else write({ ...values, keys });
}

export function dropDraft(): void {
  try {
    window.sessionStorage.removeItem(storageName);
  } catch {
    // Nothing to do: see above.
  }
}

/** Keys in the draft, and in memory for a browser that keeps nothing. */
export function draftKeys(): KeyStore {
  const memory = new Map<string, string>();
  const change = (act: (keys: Record<string, string>) => void) => {
    const draft = readDraft();
    act(draft.keys);
    write(draft);
  };
  return {
    get: (signature) => memory.get(signature) ?? readDraft().keys[signature],
    set(signature, key) {
      memory.set(signature, key);
      change((keys) => {
        keys[signature] = key;
      });
    },
    delete(signature) {
      memory.delete(signature);
      change((keys) => {
        delete keys[signature];
      });
    },
    clear() {
      memory.clear();
      change((keys) => {
        for (const signature of Object.keys(keys)) delete keys[signature];
      });
    },
  };
}
