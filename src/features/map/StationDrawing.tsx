import type { Box, Glyph } from "./glyphs";
import type { StationLook } from "./looks";

interface StationDrawingProps {
  glyph: Glyph;
  beam: StationLook["beam"];
  isHatched: boolean;
}

export function StationDrawing({ glyph, beam, isHatched }: StationDrawingProps) {
  const { w, h } = glyph;
  const seat = {
    className: "map-seat",
    strokeWidth: "1.5",
    fill: isHatched ? "url(#map-hatch)" : undefined,
  };
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {glyph.desk && <Rect box={glyph.desk} className="map-desk" />}
      {/* Always there, unseen until a pick: so a pick does not start the power-on again. */}
      <polygon points={glyph.beam} className="map-beam" data-beam={beam ?? undefined} />
      <Rect box={glyph.screen} className="map-screen" />
      {glyph.frame.map((box, index) => (
        <Rect key={index} box={box} className="map-frame" />
      ))}
      {glyph.room && <path d={glyph.room.couch} className="map-frame" />}
      <polygon points={glyph.seat} {...seat} />
      {glyph.wheel && <path d={glyph.wheel} className="map-wheel" strokeWidth="2.5" fill="none" />}
      {glyph.room && (
        <>
          <path d={glyph.room.seams} className="map-fold" strokeWidth="1.5" fill="none" />
          <path d={glyph.room.bean} {...seat} />
          <path d={glyph.room.beanFold} className="map-fold" strokeWidth="2" fill="none" />
        </>
      )}
    </svg>
  );
}

function Rect({ box: { x, y, w, h }, className }: { box: Box; className: string }) {
  return <rect x={x} y={y} width={w} height={h} className={className} />;
}
