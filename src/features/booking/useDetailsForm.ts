"use client";

import { useEffect, useRef, useState } from "react";
import { checkDetails } from "./detailsRules";
import type { DetailsField, DetailsStart } from "./detailsTypes";
import { keepDraft, readDraft } from "./draft";

type Values = {
  name: string;
  phone: string;
  username: string;
  password: string;
  whatsapp: boolean;
};

/** What the customer types, kept in the tab, and what is wrong with it. */
export function useDetailsForm({ signedIn, needsLogin }: DetailsStart) {
  const [values, setValues] = useState<Values>(() => {
    const { name, phone, whatsapp, username } = readDraft();
    return {
      name: name || (signedIn?.name ?? ""),
      phone: phone || (signedIn?.phone ?? ""),
      whatsapp,
      username,
      password: "",
    };
  });
  const [errors, setErrors] = useState<DetailsField[]>([]);
  const refs = useRef<Partial<Record<DetailsField, HTMLInputElement | null>>>({});

  /* Signed in on this screen: what is still empty is filled in. */
  const [seen, setSeen] = useState(signedIn?.label);
  if (seen !== signedIn?.label) {
    setSeen(signedIn?.label);
    setValues((now) => ({
      ...now,
      name: now.name || (signedIn?.name ?? ""),
      phone: now.phone || (signedIn?.phone ?? ""),
    }));
  }

  useEffect(() => {
    const { name, phone, whatsapp, username } = values;
    keepDraft({ name, phone, whatsapp, username });
  }, [values]);

  /** Marks the fields and takes the keyboard to the first. */
  function refuse(fields: DetailsField[]) {
    setErrors(fields);
    const [first] = fields;
    if (first) refs.current[first]?.focus();
  }

  /** Signed out: the account's name and phone go, unless they were changed. */
  function leaveAccount(account: { name: string | null; phone: string | null }) {
    setValues((now) => ({
      ...now,
      name: now.name === account.name ? "" : now.name,
      phone: now.phone === account.phone ? "" : now.phone,
    }));
  }

  return {
    values,
    leaveAccount,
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
      setValues((now) => ({ ...now, [field]: value }));
      setErrors((now) => now.filter((each) => each !== field));
    },
  };
}

export type DetailsFormState = ReturnType<typeof useDetailsForm>;
