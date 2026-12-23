/*
 * Finds what Tailwind cannot be told to leave out. offBrand.test.ts runs it over src/. Class names
 * put together from pieces escape it and are left to review.
 */

const COLOUR_NAMES = `
aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen
`;

// Not inside a longer word or a token: --color-white is fine, white is not.
const NAMED = new RegExp(
  `(?<![\\w-])(?:${COLOUR_NAMES.trim().split(/\s+/).join("|")})(?![\\w-])`,
  "i",
);

const EDGE = "(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee))?";
const QUOTED = `"[^"]*"|'[^']*'|\`[^\`]*\``;

/** A property in CSS, an inline style, an SVG attribute or [property:value]. */
function property(name: string): RegExp {
  return new RegExp(`(?<![\\w-])(?:${name})["']?\\s*[:=]\\s*\\{?\\s*(${QUOTED}|[^;}\\]\\n]*)`, "g");
}

const SHAPE_OR_TYPE = property(
  "border-(?:[a-z]+-){0,2}radius|border[A-Za-z]*Radius|font-size|fontSize|font-family|fontFamily",
);
const TOKEN_VALUE =
  /^["'`]?(?:var\(--(?:radius|type|font)[\w-]*\)|inherit)["'`]?\s*(?:!important)?,?$/;

/* A square corner needs no token. */
const SQUARE =
  /^(?:border[\w-]*radius|r[xy])["']?\s*[:=]\s*\{?\s*["'`]?0(?:px)?["'`]?\s*(?:!important)?,?$/i;

/** Rounds an SVG shape. Written as an attribute or a property, so a variable called rx is fine. */
const SVG_CORNER = new RegExp(
  `(?<![\\w-])r[xy](?:=(?=["'{])|["']?\\s*:)\\s*\\{?\\s*(${QUOTED}|[^;,}\\]\\s]*)`,
  "g",
);

const COLOURED = property(
  "[a-z-]*color|[a-zA-Z]*Color|background|background-image|backgroundImage|fill|stroke|outline|" +
    "border(?:-[a-z]+)*|border(?:Top|Right|Bottom|Left|Inline|Block)[A-Za-z]*|" +
    "box-shadow|boxShadow|text-shadow|textShadow|filter|text-decoration|textDecoration",
);

const patterns: [reason: string, pattern: RegExp][] = [
  // With any variant in front and any "!" around it.
  ["round corner", new RegExp(`\\brounded${EDGE}-full\\b`, "g")],
  ["arbitrary corner", new RegExp(`\\brounded${EDGE}-[[(][^\\s"'\`]*`, "g")],
  ["arbitrary text size", /\btext-\[[^\]\s]*\d(?:px|r?em|pt|%|v[whib]|cq\w+|ch|lh)[^\s"'`]*/g],
  ["arbitrary font", /(?<![\w-])font-[[(][^\s"'`]*/g],
  ["font shorthand", /(?<![\w-])font["']?\s*:\s*["'`]?[^;,\n]*\d(?:px|r?em|pt|%)/g],
  ["raw colour", /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi],
  ["raw colour", /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/gi],
  ["raw colour", /(?<![\w-])color\(\s*(?:srgb|display-p3|a98|prophoto|rec2020|xyz)/gi],
  [
    "token set outside tokens.css",
    /--(?:(?:color|radius|shadow|text-shadow|font|text|type|cut)-[\w-]+|spacing|glow-zone|sheet)["'`]?\]?\s*:/g,
  ],
];

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
}

/** Every off-brand piece of a source file, as "reason: text". */
export function offBrandIn(source: string): string[] {
  const code = withoutComments(source);
  const found = patterns.flatMap(([reason, pattern]) =>
    [...code.matchAll(pattern)].map((match) => `${reason}: ${match[0]}`),
  );
  for (const [text, value = ""] of [
    ...code.matchAll(SHAPE_OR_TYPE),
    ...code.matchAll(SVG_CORNER),
  ]) {
    if (TOKEN_VALUE.test(value.trim()) || SQUARE.test(text.trim())) continue;
    found.push(`value that is not a token: ${text}`);
  }
  for (const [text, value = ""] of code.matchAll(COLOURED)) {
    if (NAMED.test(value)) found.push(`named colour: ${text}`);
  }
  // Inside any arbitrary class value: bg-[red], shadow-[0_0_4px_red], from-[White].
  for (const [text] of code.matchAll(/-\[[^\]\s"'`]*\]/g)) {
    if (NAMED.test(text.slice(2).replaceAll("_", " "))) found.push(`named colour: ${text}`);
  }
  return found;
}
