import type { ReactNode } from "react";
import { type Copy, usageOf } from "./copy";
import { type Colour, roleColours } from "./design";
import { Value } from "./Value";

const HATCH =
  "bg-[repeating-linear-gradient(135deg,var(--color-hatch)_0_2px,transparent_2px_5px)] inset-ring inset-ring-hatch";

/** Each colour doing its own job, not a bare square. */
function samples(word: string): Record<string, { ground: string; content: ReactNode }> {
  const inner = "h-8 w-10";
  return {
    bg: { ground: "bg-bg inset-ring inset-ring-line-quiet", content: null },
    surface: { ground: "bg-bg", content: <span className={`${inner} bg-surface`} /> },
    "surface-raised": {
      ground: "bg-surface",
      content: <span className={`${inner} bg-surface-raised`} />,
    },
    ink: { ground: "bg-surface text-ink", content: word },
    "ink-muted": { ground: "bg-surface text-ink-muted", content: word },
    "on-amber": { ground: "bg-amber text-on-amber", content: word },
    line: {
      ground: "bg-surface",
      content: <span className={`${inner} inset-ring-[1.5px] inset-ring-line`} />,
    },
    "line-quiet": { ground: "bg-surface", content: <span className="h-px w-12 bg-line-quiet" /> },
    hatch: { ground: "bg-surface", content: <span className={`${inner} ${HATCH}`} /> },
    danger: { ground: "bg-bg text-danger", content: word },
  };
}

function Swatch({ hex, day, name, word }: { hex: string; day?: true; name: string; word: string }) {
  const sample = samples(word)[name];
  return (
    <span className="block w-16">
      <span
        aria-hidden="true"
        data-theme={day && "day"}
        className={`type-small grid h-14 w-16 place-items-center overflow-hidden ${sample?.ground}`}
      >
        {sample?.content}
      </span>
      <Value>{hex}</Value>
    </span>
  );
}

function Role({ colour, text }: { colour: Colour; text: Copy }) {
  return (
    <li className="flex flex-wrap gap-3">
      <span className="flex">
        <Swatch name={colour.name} hex={colour.night} word={text.word} />
        <Swatch day name={colour.name} hex={colour.day} word={text.word} />
      </span>
      <span className="min-w-[9rem] flex-1">
        <Value strong>{colour.name}</Value>
        <span className="type-small block text-ink-muted">{usageOf(text, colour.name)}</span>
      </span>
    </li>
  );
}

export function RoleColours({ text }: { text: Copy }) {
  return (
    <ul className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-5">
      {roleColours.map((colour) => (
        <Role key={colour.name} colour={colour} text={text} />
      ))}
    </ul>
  );
}
