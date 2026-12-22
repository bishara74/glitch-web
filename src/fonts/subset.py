"""Rebuilds the WOFF2 files in this folder. Run only when a character is missing.

The sources are the @fontsource packages 5.3.1 (SIL Open Font License), which ship each font cut
into script slices. This joins the Arabic and Latin slices back into one file per weight, then
keeps only the characters the app needs.

    pip install fonttools brotli
    npm pack @fontsource/chakra-petch@5.3.1        (and noto-kufi-arabic, ibm-plex-sans-arabic)
    python src/fonts/subset.py <folder holding chakra-petch/package, noto-kufi-arabic/package, ...>
"""

import sys
import tempfile
from pathlib import Path

from fontTools import merge, subset
from fontTools.ttLib import TTFont

HERE = Path(__file__).parent

LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x100), 0x131, 0x152, 0x153]
PUNCTUATION = [0x2010, 0x2013, 0x2014, 0x2018, 0x2019, 0x201A, 0x201C, 0x201D, 0x201E, 0x2022, 0x2026,
               0x2039, 0x203A, 0x2212]
SHEKEL_AND_ARROWS = [0x20AA, *range(0x2190, 0x2194)]
# Letters, vowel marks and punctuation, plus the four letters Arabic borrows for foreign sounds.
ARABIC = [0x60C, 0x61B, 0x61F, *range(0x621, 0x63B), *range(0x640, 0x656), 0x66A, 0x66B, 0x66C, 0x670,
          0x671, 0x67E, 0x686, 0x6A4, 0x6AF]
INVISIBLE = [*range(0x200C, 0x2010), *range(0x2066, 0x206A)]
KEEP = [*LATIN, *PUNCTUATION, *SHEKEL_AND_ARROWS, *ARABIC, *INVISIBLE]

# family folder: (slices to join, {output name: weight and style in the package's file names})
FAMILIES = {
    "chakra-petch": (["latin"], {
        "ChakraPetchMedium": "500-normal",
        "ChakraPetchSemiBold": "600-normal",
        "ChakraPetchBold": "700-normal",
        "ChakraPetchBoldItalic": "700-italic",
    }),
    "noto-kufi-arabic": (["arabic", "latin"], {"NotoKufiArabicBold": "700-normal"}),
    "ibm-plex-sans-arabic": (["arabic", "latin", "latin-ext"], {
        "IBMPlexSansArabicRegular": "400-normal",
        "IBMPlexSansArabicMedium": "500-normal",
        "IBMPlexSansArabicSemiBold": "600-normal",
    }),
}


def cut_down(font: TTFont, characters: list[int]) -> TTFont:
    options = subset.Options()
    options.hinting = False
    options.name_IDs = ["*"]  # keeps the copyright and licence entries
    options.notdef_outline = True
    cutter = subset.Subsetter(options)
    cutter.populate(unicodes=characters)
    cutter.subset(font)
    return font


def build(package: Path, family: str, slices: list[str], variant: str, out: Path) -> None:
    taken: set[int] = set()
    with tempfile.TemporaryDirectory() as tmp:
        parts = []
        for name in slices:
            font = TTFont(package / "files" / f"{family}-{name}-{variant}.woff2")
            mine = [c for c in KEEP if c in font.getBestCmap() and c not in taken]
            taken.update(mine)
            cut_down(font, mine).flavor = None
            part = Path(tmp) / f"{name}.ttf"
            font.save(part)
            parts.append(str(part))
        font = merge.Merger().merge(parts) if len(parts) > 1 else TTFont(parts[0])
        font.flavor = "woff2"
        font.save(out)
    print(f"{out.relative_to(HERE)}  {out.stat().st_size / 1024:.1f} KB  {len(taken)} characters")


def main() -> None:
    source = Path(sys.argv[1])
    for family, (slices, outputs) in FAMILIES.items():
        for name, variant in outputs.items():
            out = HERE / family / f"{name}.woff2"
            build(source / family / "package", family, slices, variant, out)


main()
