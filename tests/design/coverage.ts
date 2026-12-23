import { readdirSync } from "node:fs";
import { designFolder, mapFolder } from "./pictures";
import { type Screen, screens } from "./screens";

/** What the list leaves out, by picture: * stands for the language, as in the list itself. */
export function findGaps(files: string[], list: Pick<Screen, "picture" | "crop">[]) {
  const pictures = new Set(
    files
      .filter((file) => file.endsWith(".png"))
      .map((file) => file.replace(".png", "").replace(/-(?:ar|en)-/, "-*-")),
  );
  const whole = new Set<string>(list.filter(({ crop }) => !crop).map(({ picture }) => picture));
  const listed = new Set<string>(list.map(({ picture }) => picture));
  return {
    missing: [...pictures].filter((picture) => !listed.has(picture)).sort(),
    onlyPart: [...pictures].filter((name) => listed.has(name) && !whole.has(name)).sort(),
  };
}

/** Playwright calls this when a run ends, also when the run was only for some of the pictures. */
export default function printGaps(): void {
  const { missing, onlyPart } = findGaps(
    [designFolder, mapFolder].flatMap((folder) => readdirSync(folder)),
    screens,
  );
  const print = (title: string, names: string[]) => {
    if (names.length > 0) console.log([`\n${title}: ${names.length}`, ...names].join("\n  "));
  };
  print("Pictures with no entry in screens.ts, each in ar and en", missing);
  print("Pictures compared only in part, each in ar and en", onlyPart);
}
