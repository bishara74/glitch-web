import type { BrowserCopy } from "./signInCopy";

export function BrowserSteps({ copy }: { copy: BrowserCopy }) {
  return (
    <ol className="type-body grid list-decimal gap-3 ps-5 text-ink">
      <li>{copy.browserMenu}</li>
      <li>{copy.browserChoose}</li>
      <li>{copy.browserCopy}</li>
    </ol>
  );
}
