// What a filter leaves for the GPU: nothing where the color of a quad is enough, and only the part of the screen it covers where it is not.
import { afterAll, expect, test } from "bun:test";
import { clearTree } from "./compose";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { reserveRegion } from "./memory";
import { PATCH, PATCH_BEHIND, PATCH_FILTERED, PT_BOX, PT_KIND, QUAD, cutCount, groupCount, layerCount, patchCount, patchTable } from "./paint";
import { Screen } from "./screen";

// A page left open would show styles that another test starts over.
afterAll(() => { clearTree(); });

const quads = reserveRegion(200 * QUAD);
function painted(css: string, scale = 1): { quads: number; groups: number; layers: number; cuts: number; patches: { kind: number; box: number[] }[] } {
  const screen = new Screen(jsx("div", { className: "page", children: [jsx("div", { className: "a", children: jsx("div", { className: "b" }) }), jsx("div", { className: "c" })] }),
    parse(`.page { width: 200px; height: 200px; background: #fff; } .a { width: 50px; height: 50px; background: #f00; } ${css}`), 200, 200, scale);
  screen.frame(16);
  const count = screen.paint(quads, 200), patches: { kind: number; box: number[] }[] = [];
  for (let i = 0; i < patchCount; i++) patches.push({ kind: mem.readI32(patchTable + i * PATCH, PT_KIND), box: [0, 4, 8, 12].map((k) => mem.readI32(patchTable + i * PATCH, PT_BOX + k)) });
  return { quads: count, groups: groupCount, layers: layerCount, cuts: cutCount, patches };
}

test("a page without filters leaves what it always left", () => {
  const plain = painted("");
  expect(plain.patches).toEqual([]);
  expect(painted(".a { filter: none; backdrop-filter: none; }")).toEqual(plain);
});
test("functions of color on one color are done by the painter", () => {
  expect(painted(".a { filter: grayscale(0.4) invert(1) sepia(0.3) hue-rotate(40deg); }")).toEqual(painted(""));
});
test("a blur takes its box and what it spreads to, and no more than the screen", () => {
  const { patches } = painted(".a { position: absolute; left: 60px; top: 70px; filter: blur(4px); }");
  expect(patches.length).toBe(1);
  expect(patches[0]!.kind).toBe(PATCH_FILTERED);
  const [l, t, w, h] = patches[0]!.box;
  expect(l! <= 48 && l! >= 40 && t! <= 58 && t! >= 50 && w! >= 74 && w! <= 90 && h! >= 74 && h! <= 90).toBe(true);
  // Out of the screen there is nothing to blur.
  expect(painted(".a { position: absolute; left: 400px; filter: blur(4px); }").patches).toEqual([]);
});
test("what is behind is read only inside the box, cut by what cuts it", () => {
  const { patches } = painted(".c { position: absolute; left: 20px; top: 30px; width: 100px; height: 60px; backdrop-filter: blur(20px); }", 2);
  expect(patches).toEqual([{ kind: PATCH_BEHIND, box: [40, 60, 200, 120] }]);
  expect(painted(".c { position: absolute; left: 150px; top: 30px; width: 100px; height: 60px; backdrop-filter: blur(20px); }").patches).toEqual([{ kind: PATCH_BEHIND, box: [150, 30, 50, 60] }]);
});
