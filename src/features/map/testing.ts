import { readFileSync } from "node:fs";
import type { Box } from "./glyphs";

/* For tests only: runs the script inside the approved design, so our map can be held against it. */

export interface SourceZone {
  style: string;
  label: string;
  br: string;
  vipOn: boolean;
  barsOn: boolean;
  barsStyle: string;
  aria: string;
  locked: boolean;
}

export interface SourceStation {
  style: string;
  aria: string;
  num: string;
  vb: string;
  w: number;
  h: number;
  tv: Box;
  desk: Box;
  back: Box;
  armA: Box;
  armB: Box;
  seat: string;
  wheel: string;
  couch: string;
  seams: string;
  bean: string;
  beanFold: string;
  beam: string;
  beamOp: number;
  nx: number;
  ny: number;
  seatFill: string;
  tvFill: string;
  disabled: boolean;
  hasStatus: boolean;
  /** "gl-on" while the screen powers on, with its delay in `fx`. */
  fxCls: string;
  fx: string;
  status: string;
  pillStyle: string;
}

export interface SourceView {
  W: number;
  H: number;
  u: { lx: number; ly: number; x: number; y: number };
  scale: string;
  tx: string;
  ty: string;
  decorOp: number;
  groundZones: SourceZone[];
  upperZones: SourceZone[];
  groundStations: SourceStation[];
  upperStations: SourceStation[];
}

/** The settings of the design's map. PCs are picked by number, the others by name. */
export interface SourceSettings {
  lang?: "ar" | "en";
  device?: "" | "pc" | "ps5" | "race";
  tier?: "" | "regular" | "vip";
  focus?: boolean;
  floor?: "" | "g" | "u";
  day?: number;
  viewW?: number;
  viewH?: number;
  selected?: (number | string)[];
}

export const sourceHtml = readFileSync("docs/design/Map.dc.html", "utf8");

class Base {
  constructor(readonly props: object) {}
}

type SourceMap = new (props: object) => { renderVals(): SourceView };

const script = /data-dc-script[^>]*>([\s\S]*?)<\/script>/.exec(sourceHtml)?.[1];
const SourceComponent = (
  new Function("DCLogic", `${script}; return Component;`) as (base: typeof Base) => SourceMap
)(Base);

export function sourceView(settings: SourceSettings): SourceView {
  return new SourceComponent({ device: "", tier: "", ...settings }).renderVals();
}
