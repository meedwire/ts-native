// The fonts of icons, from the stylesheet of an app to the letters on the screen.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { clearTree } from "@meedwire/ts-native-ui-engine/box-tree/compose";
import { clearCopies, copyCount, sheetHeight, SHEET_WIDTH } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { Q_BITS, Q_GLYPH, QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { fillSheet, rasterize } from "@meedwire/ts-native-ui-engine/box-tree/raster";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { showIconWords } from "@meedwire/ts-native-ui-engine/box-tree/icon-words";
import { fontExtraAdvanceCodepoints } from "@meedwire/ts-native-ui-engine/text/translit";
import type { AppFontBake } from "@meedwire/ts-native-ui-engine/text/app-font-types";
import { registerAppFontFace } from "@meedwire/ts-native-ui-engine/text/app-fonts";
import { openFace, rangePoints } from "./app-font-module.ts";
import { readStylesheets } from "./entry.ts";
import { bakeAppFont, bakeFont, defaultFallbackFontPath, iconNames } from "./font-bake/bake.ts";
import { openFont } from "./font-bake/font-file.ts";
import { rasterizeGlyph } from "./font-bake/raster.ts";
import { readTtf } from "./font-bake/ttf-reader.ts";
import { fontDeclarations, namedPoints, namedWords, unicodeRange } from "./font-faces.ts";

const FONTS = resolve(import.meta.dir, "../../../fixtures/screens/icon-fonts/assets/fonts"), folder = mkdtempSync(join(tmpdir(), "icons-"));
afterAll(() => { clearTree(); rmSync(folder, { recursive: true }); });
const read = (path: string): Uint8Array => new Uint8Array(readFileSync(path)), spare = read(defaultFallbackFontPath(400));
const ICONS = [0xe5d2, 0xe838, 0xe839, 0xe88a, 0xe8b6, 0xe8b8, 0xea09];

test("the three files of a font say the same", () => {
  const baked = ["ttf", "woff", "woff2"].map((end) => {
    const bake = bakeAppFont(openFont(read(resolve(FONTS, `icons.${end}`)), end), { fallbackTtf: spare, fallbackMaxCodepoint: 126, points: [...ICONS, 0xe900] });
    return { ...bake, metrics: { ...bake.metrics, family: "" } };
  });
  // Only what the font has.
  expect(baked[0]!.points).toEqual(ICONS);
  expect(baked[1]).toEqual(baked[0]!);
  expect(baked[2]).toEqual(baked[0]!);
  const cubic = new Uint8Array(16);
  cubic.set([0x4f, 0x54, 0x54, 0x4f]);
  expect(() => openFont(cubic, "a.otf")).toThrow("a.otf: its letters are in cubic curves (CFF)");
  expect(() => openFont(new Uint8Array(20), "a.txt")).toThrow("not a TTF, WOFF or WOFF2");
  expect(() => openFont(read(resolve(FONTS, "icons.woff2")).slice(0, 400), "half.woff2")).toThrow("half.woff2: the file is broken");
});

test("the file of a face is the first of its last `src` that is read and is there", () => {
  const file = (css: string): string | undefined => fontDeclarations(`@font-face { font-family: X; ${css} }`, [FONTS])[0]?.assetPath;
  expect(file("src: url('icons.eot?v=4'); src: url('icons.eot?#iefix&v=4') format('embedded-opentype'), url('icons.woff2?v=4') format('woff2'), url('icons.ttf#x') format('truetype')")).toBe("icons.woff2");
  expect(file("src: local(X), url(icons.svg#x) format('svg'), url(none.woff2) format(woff2), url(icons.woff) format(woff)")).toBe("icons.woff");
  expect(file("src: url(data:font/woff2;base64,AA==) format('woff2'), url(icons.ttf)")).toBe("icons.ttf");
  // None is there: the one the warning says.
  expect(file("src: url(none.woff2), url(none.ttf)")).toBe("none.woff2");
});

test("the letters an app names, and the icons of a library whose classes it has", () => {
  const css = `.fa-home::before { content: "\\e88a" } .fa-star:before,.fa-star-o:before{content:"\\e838 x"} .fa-gear { --fa: "\\e8b8"; } .mi::after { content: "" }
    [class^="icon-"]::before { content: "\\ea09" } .fa-none::before { content: "\\e5d2" }`;
  const named = (...sources: string[]): number[] => [...namedPoints(css, sources)].sort((a, b) => a - b);
  expect(named('<i className="fa fa-home" />')).toEqual([0xe88a, 0xea09]);
  expect(named('<i className={`fa fa-${name}`} />')).toEqual([0xe5d2, 0xe838, 0xe88a, 0xe8b8, 0xea09]);
  expect(named('"fa-" + name')).toEqual([0xe5d2, 0xe838, 0xe88a, 0xe8b8, 0xea09]);
  expect(named('"ł", "\\u0142\\ue5d2", "\\u{f0001}", "\\udb80\\udc02", <b>&#xe839;&#59574;</b>')).toEqual([0x142, 0xe5d2, 0xe839, 0xe8b6, 0xea09, 0xf0001, 0xf0002]);
  expect(named("const icons = { menu: 0xe5d2, star: 59448, n: 12345 }; String.fromCodePoint(icons.menu)")).toEqual([0xe5d2, 0xe838, 0xea09]);
  expect(named("const icons = { menu: 0xe5d2 }")).toEqual([0xea09]);
});

test("the names of icons of an app are the ligatures of the font that its words have", () => {
  const code = 'import home from "home"; const icon = open ? "menu" : "star_half"; <i>search home_</i>; <b>{`${n} star`}</b>; "homestar"';
  expect([...namedWords('.a::before { content: "settings" } .b { color: red }', [code, 'const c = "a";'])].sort()).toEqual(["a", "home_", "homestar", "menu", "search", "settings", "star", "star_half"]);
  for (const end of ["ttf", "woff2"]) {
    const font = readTtf(openFont(read(resolve(FONTS, `icons.${end}`)), end));
    expect(iconNames(font, () => new Set(["Home", "home_", "homes", "homestar", "home_work", "menu", "sta", "xsettings"])).sort()).toEqual(["home", "home_work", "menu", "star"]);
    expect(font.ligatures().required).toBe(end === "ttf");
  }
  // The ligatures of a font of text are not names.
  expect(iconNames(readTtf(spare), () => new Set(["fi", "ffi"]))).toEqual([]);
});

test("the files that `unicode-range` puts in one face are one font", () => {
  expect(unicodeRange("U+0000-00FF, u+131, U+4??")).toEqual([[0, 0xff], [0x131, 0x131], [0x400, 0x4ff]]);
  expect(unicodeRange("U+0-10FFFF")).toBeUndefined();
  const bake = (css: string): AppFontBake => {
    const faces = fontDeclarations(css.replace(/(\S+) (\S+);/g, "@font-face { font-family: X; src: url($1); unicode-range: $2 }"), [FONTS]), { font, digest, lacks } = openFace(faces[0]!, [FONTS]);
    expect([faces.length, lacks]).toEqual([1, []]);
    return bakeFont(font!, digest, { fallbackTtf: spare, fallbackMaxCodepoint: 126, points: [...ICONS, ...rangePoints(faces[0]!, font!)] });
  };
  const latin = bakeAppFont(read(resolve(FONTS, "text-latin.ttf")), { fallbackTtf: spare, fallbackMaxCodepoint: 126 }), ext = readTtf(openFont(read(resolve(FONTS, "text-latin-ext.woff2")), "ext"));
  // Every letter of the range, but of the private ones, that are icons, only what the app names. In any order of the rules.
  for (const css of ["text-latin.ttf U+0-FF; text-latin-ext.woff2 U+100-17F; icons.woff2 U+E000-F8FF;", "icons.woff2 U+E000-F8FF; text-latin-ext.woff2 U+100-17F; text-latin.ttf U+0-FF;"]) {
    const all = bake(css);
    const listed = new Set(fontExtraAdvanceCodepoints());
    expect(all.points).toEqual([...[...ext.cmap.keys()].filter((point) => !listed.has(point)).sort((a, b) => a - b), ...ICONS]);
    expect(all.points).toContain(0x142);
    expect([all.metrics.ascent, all.metrics.descent, all.metrics.baseSize]).toEqual([latin.metrics.ascent, latin.metrics.descent, 2048]);
    expect(all.metrics.advances.slice(0, 191)).toEqual(latin.metrics.advances.slice(0, 191));
    expect(all.metrics.kernMatrix).toEqual(latin.metrics.kernMatrix);
    // From 512 units to an em to the 2048 of the main one.
    expect(all.metrics.advances.slice(-ICONS.length - all.metrics.tabularAdvances.length).slice(0, ICONS.length)).toEqual(ICONS.map(() => 2048));
    expect(all.metrics.advances[all.metrics.advances.length - all.points.length + all.points.indexOf(0x142)]).toBe(ext.advances[ext.cmap.get(0x142)!]!);
  }
  // Without the range, its file has nothing out of it.
  expect(bake("icons.woff2 U+E000-E900;").points).toEqual(ICONS.filter((point) => point <= 0xe900));
  registerAppFontFace("One", 400, "normal", bake("text-latin.ttf U+0-FF; icons.woff2 U+E000-F8FF;"));
  registerAppFontFace("Icons", 400, "normal", bakeAppFont(openFont(read(resolve(FONTS, "icons.woff2")), "icons"), { fallbackTtf: spare, fallbackMaxCodepoint: 126, points: ICONS }));
  // The icon is the one it is alone, 4 px higher: the line is of the letters.
  expect(apart(shown("\ue88a", "font-family: One; margin-top: 4px").dark, shown("\ue88a", "font-family: Icons").dark)).toBeLessThan(0.01);
});

test("what the libraries write in their stylesheets is taken, and what is wrong in a rule of them counts for who uses it", () => {
  const library = join(folder, "node_modules/icons");
  mkdirSync(library, { recursive: true });
  writeFileSync(join(library, "icons.woff2"), read(resolve(FONTS, "icons.woff2")));
  writeFileSync(join(library, "all.css"), `@font-face { font-family: "Material Icons"; font-display: block; src: url("./icons.woff2?v=1") format("woff2"); }
    .material-icons { font-family: "Material Icons"; font-weight: normal; font-style: normal; font-size: 24px; line-height: 1; letter-spacing: normal; text-transform: none; display: inline-block;
      white-space: nowrap; word-wrap: normal; direction: ltr; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility; font-feature-settings: "liga"; -webkit-font-feature-settings: 'liga'; }
    .fa { display: inline-block; font: normal normal normal 14px/1 FontAwesome; font-size: inherit; text-rendering: auto; speak: none; font-variant: normal; }
    .fa-pull-left { float: left; }`);
  const css = (source: string): string => {
    writeFileSync(join(folder, "ui.tsx"), source);
    return readStylesheets(join(folder, "ui.tsx"), ["./node_modules/icons/all.css"], {}, folder).css;
  };
  expect(fontDeclarations(css('<i className="fa fa-star" />'), [folder])).toEqual([{ family: "Material Icons", assetPath: "node_modules/icons/icons.woff2", weight: 400, style: "normal" }]);
  expect(() => css('<i className="fa fa-pull-left" />')).toThrow("float: left");
});

// The letters of TEXT and what is on the screen: dark where it is.
const W = 160, H = 60, quads = reserveRegion(100 * QUAD);
let sheet = { width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) };
function shown(content: string, css: string): { at: number[]; dark: Uint8Array } {
  const screen = new Screen(jsx("div", { className: "t", children: content }), parse(`.t { position: absolute; left: 10px; top: 10px; font-size: 32px; line-height: 1; color: #000; ${css} }`), W, H, 1), at: number[] = [];
  screen.frame(16);
  const count = screen.paint(quads, 100);
  if (copyCount > 0) sheet = fillSheet(sheet);
  clearCopies();
  for (let i = 0; i < count; i++) if ((mem.readI32(quads + i * QUAD, Q_BITS) & 15) === Q_GLYPH) at.push(Math.round(mem.readF32(quads + i * QUAD, 0)));
  const pixels = rasterize(quads, count, W, H, sheet, [255, 255, 255]);
  return { at, dark: Uint8Array.from({ length: W * H }, (_, i) => 255 - pixels[i * 4]!) };
}
const apart = (a: Uint8Array, b: Uint8Array): number => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]!), 0) / a.reduce((sum, value) => sum + value, 1);

test("an icon is drawn from its own outline, and the letters after it stay as they were", () => {
  const before = shown("Home", "font-family: Roboto").dark, icons = openFont(read(resolve(FONTS, "icons.woff2")), "icons"), font = readTtf(icons);
  registerAppFontFace("Icons", 400, "normal", bakeAppFont(icons, { fallbackTtf: spare, fallbackMaxCodepoint: 126, points: ICONS }));
  for (const point of ICONS) {
    const glyph = rasterizeGlyph(font.glyphOutline(font.cmap.get(point)!)!, 32 / font.unitsPerEm)!, wanted = new Uint8Array(W * H);
    // An em over the baseline of a font with all of its em there.
    for (let y = 0; y < glyph.height; y++) for (let x = 0; x < glyph.width; x++) wanted[(42 + glyph.offsetY + y) * W + 10 + glyph.offsetX + x] = glyph.pixels[y * glyph.width + x]!;
    expect(apart(wanted, shown(String.fromCodePoint(point), "font-family: Icons").dark), point.toString(16)).toBeLessThan(0.05);
  }
  // Faces that were there before the font of icons came, and one after it.
  expect(shown("Home", "font-family: Roboto").dark).toEqual(before);
  expect(shown("\ue88a\ue838", "font-family: Icons").at.length).toBe(2);
  // A font without the icon.
  expect(shown("a\ue88ab", "font-family: Roboto").at.length).toBeGreaterThanOrEqual(2);
});

test("the name of an icon is one letter, as the style says of ligatures", () => {
  const names = ["home", "home_work", "menu", "star", "star_half"];
  for (const end of ["woff2", "ttf"]) registerAppFontFace(end, 400, "normal", bakeAppFont(openFont(read(resolve(FONTS, `icons.${end}`)), end), { fallbackTtf: spare, fallbackMaxCodepoint: 126, points: ICONS, words: names }));
  showIconWords();
  // How far the next letter goes, in ems, with `liga` (woff2) and with `rlig` (ttf). What Chrome gives.
  const ems = (text: string, css: string, family = "woff2"): number => Math.round((shown(text + "\ue88a", `font-size: 10px; font-family: ${family}; ${css}`).at.at(-1)! - shown("\ue88a", `font-size: 10px; font-family: ${family}`).at[0]!) / 10);
  for (const [css, liga, rlig] of [
    ["", 1, 1], ["letter-spacing: 0.1px", 4, 1], ["letter-spacing: 0.1px; font-feature-settings: 'liga'", 1, 1], ["letter-spacing: 0.1px; -webkit-font-feature-settings: 'liga' 1", 1, 1],
    ["letter-spacing: 0.1px; font-variant-ligatures: common-ligatures", 4, 1], ["font-variant-ligatures: none", 4, 1], ["font-variant-ligatures: no-common-ligatures", 4, 1], ["font-variant: none", 4, 1],
    ["font-variant-ligatures: no-discretionary-ligatures", 1, 1], ["font-feature-settings: 'liga' 0", 4, 1], ["font-feature-settings: 'liga' off", 4, 1], ["font-variant-ligatures: none; font-feature-settings: 'liga' 1", 1, 1],
    ["font-feature-settings: 'kern' 0", 1, 1],
  ] as const) expect([css, ems("home", css), ems("home", css, "ttf")]).toEqual([css, liga, rlig]);
  for (const [text, wide] of [["homehome", 2], ["home_work", 1], ["home_", 2], ["star_half", 1], ["star_ha", 4], ["sta", 3], ["menustar", 2]] as const) expect([text, ems(text, "")]).toEqual([text, wide]);
  expect(ems("HOME", "text-transform: lowercase")).toBe(1);
  // It is the drawing of the icon.
  expect(apart(shown("home", "font-family: woff2").dark, shown("\ue88a", "font-family: woff2").dark)).toBe(0);
  expect(shown("home", "font-family: Roboto").at.length).toBe(4);
});
