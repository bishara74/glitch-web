import type { Box, Glyph } from "./glyphs";
import type { StationLook } from "./looks";

interface StationDrawingProps {
  glyph: Glyph;
  beam: StationLook["beam"];
  isHatched: boolean;
}

export function StationDrawing({ glyph, beam, isHatched }: StationDrawingProps) {
  const { w, h } = glyph;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {glyph.desk && <Rect box={glyph.desk} className="map-desk" />}
      {beam && <polygon points={glyph.beam} className="map-beam" data-beam={beam} />}
      <Rect box={glyph.screen} className="map-screen" />
      <Rect box={glyph.back} className="map-frame" />
      <Rect box={glyph.armA} className="map-frame" />
      <Rect box={glyph.armB} className="map-frame" />
      <polygon
        points={glyph.seat}
        className="map-seat"
        strokeWidth="1.5"
        fill={isHatched ? "url(#map-hatch)" : undefined}
      />
    </svg>
  );
}

function Rect({ box: { x, y, w, h }, className }: { box: Box; className: string }) {
  return <rect x={x} y={y} width={w} height={h} className={className} />;
}
