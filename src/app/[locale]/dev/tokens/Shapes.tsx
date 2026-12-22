import { cut } from "@/ui/cut";
import { type Copy, usageOf } from "./copy";
import { cuts, shadows, spacing } from "./design";
import { Value } from "./Value";

const width: Record<string, string> = {
  "space-1": "w-1",
  "space-2": "w-2",
  "space-3": "w-3",
  "space-4": "w-4",
  "space-6": "w-6",
  "space-8": "w-8",
  "space-12": "w-12",
};

function Label({ name, value, text }: { name: string; value: string; text: Copy }) {
  return (
    <span className="block">
      <span className="flex flex-wrap items-baseline gap-x-3">
        <Value strong>{name}</Value>
        <Value>{value}</Value>
      </span>
      <span className="type-small block text-ink-muted">{usageOf(text, name)}</span>
    </span>
  );
}

export function Spacing({ text }: { text: Copy }) {
  return (
    <ul className="grid gap-3">
      {spacing.map(({ name, value }) => (
        <li key={name} className="flex items-center gap-4">
          <span aria-hidden="true" className="flex w-16 flex-none">
            <span data-space={name} className={`h-8 bg-white ${width[name]}`} />
          </span>
          <Label name={name} value={value} text={text} />
        </li>
      ))}
    </ul>
  );
}

const cutSample: Record<string, string> = {
  "cut-sm": `bg-surface-raised font-ui font-semibold px-6 min-h-11 ${cut("sm")}`,
  "cut-md": `bg-amber text-on-amber w-full min-h-13 px-4 font-semibold ${cut("md")}`,
  "cut-lg": `bg-surface w-full min-h-32 px-4 ${cut("lg")}`,
};

function Field({ text }: { text: Copy }) {
  return (
    <li>
      <label className="type-note grid gap-2 font-semibold">
        {text.name}
        <span
          data-cut-field
          className={`block bg-surface inset-ring inset-ring-line ${cut("md", { ring: "within" })}`}
        >
          <input
            type="text"
            placeholder={text.nameExample}
            className="type-ui min-h-13 w-full px-3.5 placeholder:text-ink-muted"
          />
        </span>
      </label>
    </li>
  );
}

/** Links and a field, so the focus ring can be tried with the keyboard. */
export function Cuts({ text }: { text: Copy }) {
  const label: Record<string, string> = {
    "cut-sm": "PC",
    "cut-md": text.bookButton,
    "cut-lg": text.zone,
  };
  return (
    <ul className="grid gap-6">
      {cuts.map(({ name, value }) => (
        <li key={name} className="grid justify-items-start gap-3">
          <a href="#cuts" className={`inline-grid place-items-center ${cutSample[name]}`}>
            {label[name]}
          </a>
          <Label name={name} value={value} text={text} />
        </li>
      ))}
      <Field text={text} />
    </ul>
  );
}

function Glow({ text }: { text: Copy }) {
  return (
    <div className="p-6">
      <div className="type-small min-h-28 bg-bg p-2 font-semibold shadow-glow-zone">
        {text.zone}
      </div>
    </div>
  );
}

function SheetLift({ text }: { text: Copy }) {
  return (
    <div className="flex min-h-40 items-end overflow-hidden bg-surface-raised pt-16">
      <div className="type-title min-h-24 w-full bg-surface p-4 shadow-sheet">
        {text.sheetTitle}
      </div>
    </div>
  );
}

export function Shadows({ text }: { text: Copy }) {
  return (
    <ul className="grid gap-6">
      {shadows.map(({ name, value }) => (
        <li key={name} className="grid gap-3">
          {name === "glow-zone" ? <Glow text={text} /> : <SheetLift text={text} />}
          <Label name={name} value={value.night} text={text} />
        </li>
      ))}
    </ul>
  );
}
