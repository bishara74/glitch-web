import { cut } from "@/ui/cut";
import { type Copy, usageOf } from "./copy";
import { brandColours } from "./design";
import { Value } from "./Value";

/* Sized by how much of the brand each colour is: charcoal carries the rest, amber is one seat. */
const blocks: Record<string, { box: string; paint: string }> = {
  night: { box: "basis-full lg:basis-0 lg:grow-[5]", paint: "bg-night" },
  metal: { box: "min-w-[4.5rem] flex-1 lg:grow-[3]", paint: "bg-metal" },
  white: { box: "min-w-[4.5rem] flex-1 lg:grow-[2]", paint: "bg-white" },
  amber: { box: "min-w-[4.5rem] flex-1 lg:flex-none lg:basis-28", paint: `bg-amber ${cut("md")}` },
};

function Caption({ name, hex, text }: { name: string; hex: string; text: Copy }) {
  return (
    <>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <Value strong>{name}</Value>
        <Value>{hex}</Value>
      </span>
      <span className="type-small block text-ink-muted">{usageOf(text, name)}</span>
    </>
  );
}

function Block({ name, text }: { name: string; text: Copy }) {
  const colour = brandColours.find((candidate) => candidate.name === name);
  const block = blocks[name];
  if (!colour || !block) return null;
  return (
    <li className={block.box}>
      <span aria-hidden="true" className={`mb-2 grid h-28 place-items-center ${block.paint}`}>
        {name === "amber" && (
          <span lang="en" className="type-display text-on-amber">
            07
          </span>
        )}
      </span>
      <Caption name={name} hex={colour.night} text={text} />
    </li>
  );
}

export function BrandPlate({ text }: { text: Copy }) {
  const charcoal = brandColours.find(({ name }) => name === "charcoal");
  return (
    <div className={`bg-charcoal p-4 pb-6 lg:p-8 ${cut("lg")}`}>
      <h1 className="type-display text-balance">{text.title}</h1>
      <p className="mt-2 max-w-[52ch] text-ink-muted">{text.intro}</p>
      <ul className="mt-12 flex flex-wrap gap-x-2 gap-y-6 lg:gap-x-3">
        {charcoal && (
          <li className="basis-full">
            <Caption name="charcoal" hex={charcoal.night} text={text} />
          </li>
        )}
        {Object.keys(blocks).map((name) => (
          <Block key={name} name={name} text={text} />
        ))}
      </ul>
    </div>
  );
}
