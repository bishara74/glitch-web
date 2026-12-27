"use client";

import { useEffect, useRef, useState } from "react";
import { checkDetails } from "./detailsRules";
import type { DetailsField, DetailsStart } from "./detailsTypes";
import { dropDraft, keepDraft, ownerOf, takeDraft } from "./draft";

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

/**
 * What the customer types, kept in the tab, and what is wrong with it. What a guest types goes on
 * through signing in; what is typed signed in is emptied when that account is no longer there.
 */
export function useDetailsForm({ signedIn, needsLogin }: DetailsStart) {
  const owner = ownerOf(signedIn?.label);
  const [typed, setTyped] = useState<Typed>(() => {
    const { name, phone, whatsapp, username } = takeDraft(owner);
    return {
      name: name || undefined,
      phone: phone || undefined,
      whatsapp,
      username,
      password: "",
    };
  });
  const [errors, setErrors] = useState<DetailsField[]>([]);
  const refs = useRef<Partial<Record<DetailsField, HTMLInputElement | null>>>({});

  const [seen, setSeen] = useState(owner);
  if (seen !== owner) {
    setSeen(owner);
    setErrors([]);
    // Signing in: what is still empty is filled in. Anything else empties the form.
    setTyped((now) =>
      seen === null
        ? { ...now, name: now.name || undefined, phone: now.phone || undefined }
        : nothing,
    );
  }
  const values: Values = {
    ...typed,
    name: typed.name ?? signedIn?.name ?? "",
    phone: typed.phone ?? signedIn?.phone ?? "",
  };

  /* Sent: what is on the screen stays there for now, and is never written to the tab again. */
  const spent = useRef(false);

  useEffect(() => {
    if (spent.current) return;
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
