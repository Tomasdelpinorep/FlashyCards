"""
Regenerates the name in the logo (src/client/components/Logo.tsx, `WORD`): "FlashyCards"
handwritten in Caveat Bold (SIL Open Font License) as one SVG path, so the app loads no font for
it. See docs/DECISIONS.md "Logo".

Not part of the build. One-off use, in a throwaway Python environment:

    python -m venv .venv-logo && .venv-logo/Scripts/pip install fonttools brotli
    npm i --no-save @fontsource/caveat
    .venv-logo/Scripts/python scripts/logo-path.py \
      node_modules/@fontsource/caveat/files/caveat-latin-700-normal.woff2

and paste the printed path into Logo.tsx. Letter positions use the font's advances plus its
kerning (GPOS pair adjustments are applied by the browser; the values below were measured in
Chromium at 1000 px = 1000 units, font-kerning normal). A variable font is first fixed at AXES.
"""
import io
import re
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

TEXT = "FlashyCards"
AXES = {}  # e.g. {"wght": 700} for a variable font; Caveat 700 is a static font
# x of each letter in font units (measured, see above).
XS = [0, 486, 664, 1110, 1460, 1923, 2264, 2755, 3165, 3525, 3927]
# Cap height, left x and baseline in the logo's 336 x 64 viewBox (caps centred on the 64-unit mark).
CAP, X0, BASE = 36, 76, 50

font = TTFont(sys.argv[1])
if "fvar" in font:
    font = instancer.instantiateVariableFont(font, AXES)
    # Save and reload, as a static font file would be: glyph coordinates round to whole units.
    buf = io.BytesIO()
    font.flavor = None
    font.save(buf)
    buf.seek(0)
    font = TTFont(buf)
glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
scale = CAP / font["OS/2"].sCapHeight
pen = SVGPathPen(glyphs, ntos=lambda v: ("%.1f" % v).rstrip("0").rstrip("."))
for ch, x in zip(TEXT, XS):
    glyphs[cmap[ord(ch)]].draw(TransformPen(pen, (scale, 0, 0, -scale, X0 + x * scale, BASE)))
print(re.sub(r"(\d)\s+([MLQCZ])", r"\1\2", pen.getCommands()))
