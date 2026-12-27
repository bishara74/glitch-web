/* What the details screen keeps in the tab, to survive Google, a reload and the language switch. */
import { z } from "zod";
import type { KeyStore } from "./useBookingRequest";

/* The password has no place here, so that it can't be kept by mistake. */
const schema = z.object({
  name: z.string(),
  phone: z.string(),
  whatsapp: z.boolean(),
  username: z.string(),
  /** The idempotency key of each choice that was pressed. */
  keys: z.record(z.string(), z.string()),
});
export type Draft = z.output<typeof schema>;

const storageName = "glitch.details-draft";
const empty: Draft = { name: "", phone: "", whatsapp: true, username: "", keys: {} };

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

export function keepDraft(values: Omit<Draft, "keys">): void {
  write({ ...values, keys: readDraft().keys });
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
