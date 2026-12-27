"use client";

import { useEffect, useRef, useState } from "react";
import { checkDetails } from "./detailsRules";
import type { DetailsField, DetailsStart } from "./detailsTypes";
import { dropDraft, keepDraft, takeDraft } from "./draft";

type Values = {
  name: string;
  phone: string;
  username: string;
  password: string;
  whatsapp: boolean;
};

/** What was typed. Without a name or a phone here, the account's own shows. */
type Typed = Omit<Values, "name" | "phone"> & { name?: string; phone?: string };

const nothing: Typed = { username: "", password: "", whatsapp: true };

/** What is still untouched comes from the draft. */
function fromDraft(typed: Typed, owner: string | null | undefined): Typed {
  const draft = takeDraft(owner);
  return {
    name: typed.name ?? (draft.name || undefined),
    phone: typed.phone ?? (draft.phone || undefined),
    username: typed.username || draft.username,
    password: typed.password,
    whatsapp: typed.whatsapp && draft.whatsapp,
  };
}

/**
 * What the customer types, kept in the tab, and what is wrong with it. What a guest types goes on
 * through signing in; what is typed signed in is emptied when that account is no longer there.
 */
export function useDetailsForm({ signedIn, needsLogin, unsure }: DetailsStart) {
  /* Undefined: it is not known who is here, so no draft is written and none is dropped. */
  const owner = unsure ? undefined : (signedIn?.id ?? null);
  const [typed, setTyped] = useState<Typed>(() => fromDraft(nothing, owner));
  const [errors, setErrors] = useState<DetailsField[]>([]);
  const refs = useRef<Partial<Record<DetailsField, HTMLInputElement | null>>>({});

  /* The last owner that was known. */
  const [seen, setSeen] = useState(owner);
  if (owner !== undefined && seen !== owner) {
    setSeen(owner);
    setErrors([]);
    // Now it is known who is here: the draft is theirs, or a guest's, or gone.
    if (seen === undefined) setTyped(fromDraft(typed, owner));
    // Signing in: what is still empty is filled in. Anything else empties the form.
    else if (seen === null) {
      setTyped({ ...typed, name: typed.name || undefined, phone: typed.phone || undefined });
    } else setTyped(nothing);
  }
  const values: Values = {
    ...typed,
    name: typed.name ?? signedIn?.name ?? "",
    phone: typed.phone ?? signedIn?.phone ?? "",
  };

  /* Sent: what is on the screen stays there for now, and is never written to the tab again. */
  const spent = useRef(false);

  useEffect(() => {
    if (spent.current || owner === undefined) return;
    const { name = "", phone = "", whatsapp, username } = typed;
    keepDraft({ owner, name, phone, whatsapp, username });
  }, [typed, owner]);

  function spend() {
    spent.current = true;
    dropDraft();
  }

  /** Empties every field and drops the draft. */
  function clear() {
    spent.current = false;
    setTyped(nothing);
    setErrors([]);
    dropDraft();
  }

  /** Marks the fields and takes the keyboard to the first. */
  function refuse(fields: DetailsField[]) {
    setErrors(fields);
    const [first] = fields;
    if (first) refs.current[first]?.focus();
  }

  return {
    values,
    /** The last account that was known here: null for nobody, undefined when never known. */
    account: seen,
    clear,
    spend,
    errors,
    /** For the field's `ref`, so that a mistake can take the keyboard there. */
    attach: (field: DetailsField) => (input: HTMLInputElement | null) => {
      refs.current[field] = input;
    },
    refuse,
    /** True when nothing is wrong. */
    check() {
      const { name, phone, username, password } = values;
      const login = needsLogin ? { username, password } : null;
      const wrong = checkDetails({ name, phone, login }, needsLogin);
      refuse(wrong);
      return wrong.length === 0;
    },
    set<Key extends keyof Values>(field: Key, value: Values[Key]) {
      setTyped((now) => ({ ...now, [field]: value }));
      setErrors((now) => now.filter((each) => each !== field));
    },
  };
}

export type DetailsFormState = ReturnType<typeof useDetailsForm>;
