import type { ComponentProps } from "react";
import { cut } from "./cut";

interface CutCardProps extends ComponentProps<"div"> {
  /** The element that fits the content. Give a section or aside a name with aria-labelledby. */
  as?: "div" | "section" | "aside" | "article" | "li";
}

/** A charcoal panel with the large cut. Fields inside it turn night by themselves. */
export function CutCard({ as = "div", className = "", ...rest }: CutCardProps) {
  // The props all five share; the element decides nothing else here.
  const Element = as as "div";
  return (
    <Element
      {...rest}
      data-surface=""
      className={`min-w-0 bg-surface p-4 lg:px-6 lg:py-5.5 ${cut("lg")} ${className}`}
    />
  );
}
