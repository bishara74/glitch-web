// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { offBrandIn } from "./offBrand";

const files = readdirSync("src", { recursive: true, encoding: "utf8" })
  .map((file) => path.posix.join("src", file.replaceAll("\\", "/")))
  .filter((file) => /\.(tsx?|css)$/.test(file) && !/\.test\.tsx?$/.test(file))
  // The one home of raw values, and the list of what to look for.
  .filter((file) => file !== "src/styles/tokens.css" && file !== "src/styles/offBrand.ts");

/** globals.css names the rounded-full classes to switch them off. */
function read(file: string): string {
  return readFileSync(file, "utf8").replace(/^@source not .*$/gm, "");
}

describe("source code stays on brand", () => {
  it("looks at the whole app", () => {
    expect(files).toContain("src/app/[locale]/layout.tsx");
    expect(files).toContain("src/styles/cut.css");
  });

  it.each(files)("%s", (file) => {
    expect(offBrandIn(read(file))).toEqual([]);
  });

  it.each([
    ...["rounded-full", "md:rounded-full", "hover:rounded-full", "rounded-full!"],
    ...["!rounded-full", "focus-visible:rounded-t-full", "rtl:rounded-ss-full"],
    ...["rounded-[8px]", "lg:rounded-bl-[1rem]", "rounded-(--x)"],
    ...["bg-[#f00]", "hover:text-[#fdad07]", "shadow-[0_0_4px_#000]", "bg-[rgb(1,2,3)]"],
    ...["bg-[rgba(0,0,0,0.5)]", "border-[oklch(1_0_0)]", "bg-[red]", "text-[color:red]"],
    ...["text-[13px]", "sm:text-[1.2rem]"],
    ...["[--color-bg:red]", "--cut-md: 12px", '"--spacing": "5px"', "--sheet: none"],
    ...['style={{ color: "#fff" }}', "color: #ffffff;", "background: rgb(0 0 0);"],
  ])("catches %s", (sample) => {
    expect(offBrandIn(sample)).not.toEqual([]);
  });

  it.each([
    "rounded-1 rounded-0 bg-surface text-ink inset-ring-line type-headline",
    "bg-[repeating-linear-gradient(135deg,var(--color-hatch)_0_2px,transparent_2px_5px)]",
    'href="#cuts" variable: "--font-chakra-petch", --cut: var(--cut-sm);',
    "min-w-[9rem] shadow-sheet inset-ring-[1.5px]",
  ])("lets %s through", (sample) => {
    expect(offBrandIn(sample)).toEqual([]);
  });
});
