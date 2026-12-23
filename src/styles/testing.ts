import { readFile } from "node:fs/promises";
import path from "node:path";
import { compile } from "tailwindcss";

/** For tests: the CSS that the app's own stylesheet builds for a list of class names. */
export async function cssFor(classes: string[]): Promise<string> {
  const entry = path.resolve("src/app/globals.css");
  const { build } = await compile(await readFile(entry, "utf8"), {
    base: path.dirname(entry),
    loadStylesheet: async (id, base) => {
      const file =
        id === "tailwindcss"
          ? path.resolve("node_modules/tailwindcss/index.css")
          : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  return build(classes);
}
