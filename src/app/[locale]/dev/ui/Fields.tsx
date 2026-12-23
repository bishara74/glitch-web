"use client";

import { useState } from "react";
import { CutCard } from "@/ui/CutCard";
import { Field } from "@/ui/Field";
import type { Copy } from "./copy";

export function Fields({ text }: { text: Copy["field"] }) {
  const [wrong, setWrong] = useState(true);
  return (
    <div className="grid gap-3.5">
      <Field label={text.name} placeholder={text.nameExample} autoComplete="off" />
      <Field
        label={text.phone}
        type="tel"
        leftToRight
        defaultValue="059912"
        autoComplete="off"
        error={wrong ? text.phoneError : undefined}
        onInput={() => setWrong(false)}
        onBlur={(event) => setWrong(event.target.value.length < 10)}
      />
    </div>
  );
}

export function LoginCard({ text }: { text: Copy["field"] }) {
  const [short, setShort] = useState(true);
  return (
    <CutCard as="section" aria-labelledby="pc-login" className="grid gap-3.5">
      <div>
        <h3 id="pc-login" className="type-subheading">
          {text.pcTitle}
        </h3>
        <p className="type-note text-ink-muted">{text.pcIntro}</p>
      </div>
      <Field label={text.username} leftToRight brandFont placeholder="rami_k" autoComplete="off" />
      <Field
        label={text.password}
        error={short ? text.passwordError : undefined}
        hint={short ? undefined : text.passwordHint}
        onInput={() => setShort(false)}
        type="password"
        leftToRight
        autoComplete="off"
      />
    </CutCard>
  );
}
