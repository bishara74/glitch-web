"use client";

import { useTranslations } from "next-intl";
import { Field } from "@/ui/Field";
import type { DetailsFormState } from "./useDetailsForm";

/** Name, mobile and the WhatsApp box. */
export function ContactFields({ form }: { form: DetailsFormState }) {
  const t = useTranslations("details.signup");
  const { values, errors, refs, set } = form;
  return (
    <div className="grid gap-3.5">
      <Field
        ref={(input) => void (refs.current.name = input)}
        label={t("name")}
        placeholder={t("namePlaceholder")}
        autoComplete="name"
        required
        maxLength={100}
        value={values.name}
        error={errors.includes("name") ? t("nameError") : undefined}
        onChange={(event) => set("name", event.target.value)}
      />
      <Field
        ref={(input) => void (refs.current.phone = input)}
        label={t("phone")}
        placeholder="+970 5X XXX XXXX"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        leftToRight
        required
        maxLength={32}
        value={values.phone}
        error={errors.includes("phone") ? t("phoneError") : undefined}
        onChange={(event) => set("phone", event.target.value)}
      />
      <label className="type-note-strong flex min-h-11 cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          checked={values.whatsapp}
          onChange={(event) => set("whatsapp", event.target.checked)}
          className="m-0 size-5.5 flex-none accent-amber"
        />
        {t("whatsapp")}
      </label>
    </div>
  );
}

/** The username and password for the PCs at the center. */
export function PcLogin({ form }: { form: DetailsFormState }) {
  const t = useTranslations("details.signup");
  const { values, errors, refs, set } = form;
  return (
    <section aria-labelledby="pc-login" className="cut cut-lg grid gap-3.5 bg-surface p-4">
      <div data-surface="">
        <h2 id="pc-login" className="type-subheading">
          {t("pcTitle")}
        </h2>
        <p className="type-note text-ink-muted">{t("pcLead")}</p>
      </div>
      <div data-surface="" className="grid gap-3.5">
        <Field
          ref={(input) => void (refs.current.username = input)}
          label={t("username")}
          placeholder="rami_k"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          leftToRight
          brandFont
          required
          maxLength={20}
          value={values.username}
          error={errors.includes("username") ? t("usernameError") : undefined}
          onChange={(event) => set("username", event.target.value)}
        />
        <Field
          ref={(input) => void (refs.current.password = input)}
          label={t("password")}
          hint={t("passwordHint")}
          hintFirst
          type="password"
          autoComplete="new-password"
          leftToRight
          required
          maxLength={128}
          value={values.password}
          error={errors.includes("password") ? t("passwordError") : undefined}
          onChange={(event) => set("password", event.target.value)}
        />
      </div>
    </section>
  );
}
