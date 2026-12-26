#!/usr/bin/env python3
"""Adds to the bundled Roboto files the symbols they do not have (keys, marks, arrows), drawn by DejaVu Sans.

The engine and Chrome read the same file, so what the engine measures and draws stays what Chrome does. Needs fontTools and a folder with
DejaVuSans.ttf and DejaVuSans-Bold.ttf. A point the file already has is left as it is: running it twice changes nothing.

    python3 scripts/generate/add-symbols-to-roboto.py <folder of the DejaVu files>
    bun run scripts/generate/gen-font-metrics.ts

The points must also be in FONT_EXTRA_POINTS (packages/ts-native-ui-engine/src/text/translit.ts) and in kNtuiExtraCodepoints
(scripts/generate/text-oracle/font_manager.c). The licence of the drawings is packages/ts-native-ui-app/fonts/LICENSE-DejaVu.txt.
"""
import os
import sys

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

SYMBOLS = "⌘⌥⇧⌃⏎⌫✓✕⋮⋯★☆●○▶◀☰♥∞←↑→↓↔■▲▼"
FONTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "packages", "ts-native-ui-engine", "fonts")
PAIRS = [("Roboto-Regular.ttf", "DejaVuSans.ttf"), ("Roboto-Bold.ttf", "DejaVuSans-Bold.ttf")]

for target_name, source_name in PAIRS:
    path = os.path.join(FONTS, target_name)
    # The dates stay: the same input gives the same file.
    target, source = TTFont(path, recalcTimestamp=False), TTFont(os.path.join(sys.argv[1], source_name))
    if target["head"].unitsPerEm != source["head"].unitsPerEm:
        sys.exit(f"{target_name}: another number of units per em")
    have, theirs, glyphs = target.getBestCmap(), source.getBestCmap(), source.getGlyphSet()
    missing = [ord(symbol) for symbol in SYMBOLS if ord(symbol) not in have]
    if not missing:
        print(f"{target_name}: nothing to add")
        continue
    # The line box comes from these: the new glyphs must not move it.
    line = [(table, name, getattr(target[table], name)) for table, name in
            [("hhea", "ascent"), ("hhea", "descent"), ("hhea", "lineGap"), ("OS/2", "usWinAscent"), ("OS/2", "usWinDescent")]]
    for point in missing:
        name = f"uni{point:04X}"
        drawing, pen = DecomposingRecordingPen(glyphs), TTGlyphPen(None)
        glyphs[theirs[point]].draw(drawing)
        drawing.replay(pen)
        glyph = pen.glyph()
        glyph.recalcBounds(target["glyf"])
        target.setGlyphOrder([*target.getGlyphOrder(), name])
        target["glyf"].glyphs[name] = glyph
        target["hmtx"].metrics[name] = (source["hmtx"][theirs[point]][0], getattr(glyph, "xMin", 0))
        for table in target["cmap"].tables:
            if table.isUnicode():
                table.cmap[point] = name
    # Per glyph data of the hinting of the old glyphs, and the signature of the old file.
    for table in ("hdmx", "LTSH", "VDMX", "DSIG"):
        if table in target:
            del target[table]
    for table, name, value in line:
        setattr(target[table], name, value)
    target.save(path)
    print(f"{target_name}: {len(missing)} added")
