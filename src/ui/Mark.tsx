import mark from "./logo/glitch-mark.svg";

/** The mark alone, as a picture that says nothing: the words beside it do. */
export function Mark({ className }: { className: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a local SVG, shown as it is
    <img src={mark.src} width={mark.width} height={mark.height} alt="" className={className} />
  );
}
