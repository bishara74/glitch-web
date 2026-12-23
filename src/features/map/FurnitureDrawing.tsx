import { furniture, lineWidths, type Shape } from "./furniture";
import { plates, type Zone } from "./geometry";

/** Walls, tables, the café TV and the rest: drawn, never named or pressed. */
export function FurnitureDrawing({ floor }: { floor: Zone["floor"] }) {
  const { w, h } = plates[floor];
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      fill="none"
      className="map-furniture"
    >
      {furniture[floor].map(({ name, look, shapes }) => (
        <g key={name} data-look={look} strokeWidth={lineWidths[look]}>
          {shapes.map((shape, index) => (
            <Piece key={index} shape={shape} />
          ))}
        </g>
      ))}
    </svg>
  );
}

function Piece({ shape }: { shape: Shape }) {
  switch (shape.kind) {
    case "rect":
      return <rect x={shape.x} y={shape.y} width={shape.w} height={shape.h} />;
    case "path":
      return <path d={shape.d} />;
  }
}
