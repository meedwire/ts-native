/**
 * What a filter takes on the GPU of a phone: pages of 1080x2400 with a list and, over it, a bar or a sheet that blurs what is behind it.
 * The frames are made here, and drawn there by `packages/ts-native-ui-gpu/tools/quad-page.ts`, in a texture: nothing is installed or shown.
 *
 *   bun --preload ./scripts/dev/bun-engine-preload.ts scripts/filter-cost.ts              # this Mac
 *   bun --preload ./scripts/dev/bun-engine-preload.ts scripts/filter-cost.ts <serial>     # an Android device on adb
 *
 * `changing`: what is under the filter is another in each frame, as in a scroll; `still`: nothing changed. In ms, until the GPU is done.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { FONT_ATLAS_SANS_SERIF } from "@meedwire/ts-native-ui-engine/text/generated/font-atlas-sans-serif";
import { SHEET_WIDTH, setAtlas, sheetHeight } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { GRADIENT, gradientCount, gradientTable } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { CUT, GROUP, MATRIX, PATCH, QUAD, SPACE, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { adb, buildAndroidExecutable } from "./android/native-android-device.ts";

const WORK = resolve(import.meta.dir, "../.cache/filter-cost"), SOURCE = "packages/ts-native-ui-gpu/tools/quad-page.ts", ROOM = 4000, TIMES = "120";
const PAGES: Record<string, string> = {
  "no filter": ".over { bottom: 0; height: 50%; }",
  "bar, blur(12px)": ".over { top: 0; height: 64px; backdrop-filter: blur(12px); }",
  "half sheet, blur(4px)": ".over { bottom: 0; height: 50%; backdrop-filter: blur(4px); }",
  "half sheet, blur(20px)": ".over { bottom: 0; height: 50%; backdrop-filter: blur(20px); }",
  "whole screen, blur(20px)": ".over { top: 0; bottom: 0; backdrop-filter: blur(20px); }",
};
const CSS = `
.page { width: 100%; height: 100%; background: #f8fafc; overflow: hidden; }
.card { margin: 8px 12px; padding: 12px; border-radius: 12px; background: #ffffff; border: 1px solid #e2e8f0; height: 72px; }
.name { font-size: 16px; color: #0f172a; } .more { font-size: 13px; color: #64748b; }
.over { position: fixed; left: 0; right: 0; border-radius: 24px 24px 0 0; background: rgba(255, 255, 255, 0.5); }
`;
setAtlas(0, FONT_ATLAS_SANS_SERIF);
const quads = reserveRegion(ROOM * QUAD), table = (address: number, bytes: number): Buffer => Buffer.from(Array.from({ length: bytes }, (_, i) => mem.readU8(address, i)));
function frameOf(css: string): Buffer {
  const cards = Array.from({ length: 12 }, (_, i) => jsx("div", { className: "card", children: [jsx("div", { className: "name", children: `Order number ${i}` }), jsx("div", { className: "more", children: "Two items, paid at the counter" })] }));
  const screen = new Screen(jsx("div", { className: "page", children: [...cards, jsx("div", { className: "over" })] }), parse(CSS + css), 1080 / 2.75, 2400 / 2.75, 2.75), head = Buffer.alloc(56);
  screen.frame(16);
  const count = screen.paint(quads, ROOM);
  [1080, 2400, count, spaceCount, matrixCount, gradientCount, groupCount, layerCount, cutCount, SHEET_WIDTH, sheetHeight, 0, patchCount, 0].forEach((v, i) => head.writeInt32LE(v, i * 4));
  // The letters are blank: that costs the same.
  return Buffer.concat([
    head, table(quads, count * QUAD), table(spaceTable, spaceCount * SPACE), table(matrixTable, matrixCount * MATRIX), table(gradientTable, gradientCount * GRADIENT), table(groupTable, groupCount * GROUP),
    table(cutTable, cutCount * CUT), table(patchTable, patchCount * PATCH), Buffer.alloc(SHEET_WIDTH * sheetHeight),
  ]);
}

const phone = process.argv[2], tool = resolve(WORK, "quad-page"), there = "/data/local/tmp/ntui-filter-cost";
mkdirSync(WORK, { recursive: true });
if (phone !== undefined) buildAndroidExecutable(SOURCE, tool, "arm64");
else {
  const built = spawnSync("bun", ["run", "cli.ts", "compile", SOURCE, "-o", tool, "--platform=darwin", "--format=macho", "-O2"], { cwd: resolve(import.meta.dir, ".."), encoding: "utf8" });
  if (built.status !== 0) throw new Error(built.stderr + built.stdout);
}
if (phone !== undefined) {
  adb(phone, ["shell", `mkdir -p ${there}`]);
  if (adb(phone, ["push", tool, `${there}/quad-page`]).status !== 0) throw new Error(`nothing goes to ${phone}`);
}
for (const [name, css] of Object.entries(PAGES)) {
  const file = resolve(WORK, "page.in");
  writeFileSync(file, frameOf(css));
  if (phone !== undefined) adb(phone, ["push", file, `${there}/page.in`]);
  const said = phone === undefined ? spawnSync(tool, [file, `${file}.out`, TIMES], { encoding: "utf8" }).stdout
    : adb(phone, ["shell", `cd ${there} && chmod 755 quad-page && ./quad-page page.in page.out ${TIMES}`]).stdout;
  console.log(name.padEnd(26) + (said.includes("QUAD_PAGE_DONE") ? said.split("\n").filter((line) => line.startsWith("COST")).map((line) => line.slice(5)).join("  |  ") : said));
}
if (phone !== undefined) adb(phone, ["shell", `rm -r ${there}`]);
rmSync(WORK, { recursive: true, force: true });
