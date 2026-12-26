// Letters in color, drawn by the GPU and by `box-tree/raster.ts`, which is what the tests of scenes look at: plain, faded, with a shadow, cut by
// round corners, turned, in a group and through filters. At the end, on a sheet that is as tall as it gets and starts again. No window. `quad-emoji.ts` is
// the program of it, and `quad-emoji-art.ts` the library that a Java machine of Android loads.
//   EMOJI <scene> colored <quads> apart <values more than LEVELS from the other> worst <by how much>
import { console } from "native:console";
import { mem } from "native:mem";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUTextureUsage, createDeviceSync } from "@meedwire/native-webgpu";
import { addReadyShader } from "@meedwire/native-webgpu/vulkan/ready-shader";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { FONT_ATLAS_SANS_SERIF } from "@meedwire/ts-native-ui-engine/text/generated/font-atlas-sans-serif";
import { COLOR_SOURCE, SHEET_MOST, SHEET_WIDTH, clearCopies, colorHeight, copyCount, copyTable, growSheet, setAtlas, sheetHeight, sheetTurn } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { gradientCount, gradientTable, gradientTurn } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD, Q_BITS, Q_EMOJI, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { fillSheet, rasterize, type Coverage } from "@meedwire/ts-native-ui-engine/box-tree/raster";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { CANVAS_WIDTH, PEN_X, PEN_Y, SYSTEM_HEIGHT, SYSTEM_SIZE, SYSTEM_WIDTH, setSystemLetters, systemColors, systemMasks } from "@meedwire/ts-native-ui-engine/box-tree/system-letters";
import { FILTER_STAGES } from "../src/generated/filter-spirv.ts";
import { QUAD_STAGES } from "../src/generated/quad-spirv.ts";
import { QuadRenderer } from "../src/quad-renderer.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../src/quad-shader.ts";

const WIDTH = 256, HEIGHT = 120, ROOM = 400, LEVELS = 3;
const SCENES = ["none", "plain", "faded", "shadow", "soft", "cut", "turned", "group", "gray", "blur", "soft", "turned"], AGAIN = 10;
const scene = signal("none");
const CSS = `
.page { width: 100%; height: 100%; background: #f8fafc; }
.t { position: absolute; left: 20px; top: 20px; padding: 4px; font-size: 41px; line-height: 60px; color: #dc2626; white-space: nowrap; }
.faded { color: rgba(0, 0, 0, 0.4); }
.shadow { text-shadow: 7px 9px 0 #2563eb; }
.soft { text-shadow: 7px 9px 6px #2563eb; }
.cut { border-radius: 30px; overflow: hidden; width: 90px; background: #fde68a; }
.turned { transform: rotate(20deg); }
.group { opacity: 0.5; background: #fde68a; }
.gray { filter: grayscale(1); }
.blur { filter: blur(3px); }
`;
// Every letter is a square of half the font size. The emoji is in color: from red to blue across, and half there in its lower half.
setSystemLetters({
  measure: (): number => 0.7,
  draw: (_bytes: number, count: number, _bold: boolean, canvas: number): number => {
    const side = SYSTEM_SIZE / 2;
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const at = (PEN_Y - side + y) * CANVAS_WIDTH + PEN_X + x, alpha = y < side / 2 ? 255 : 128;
      if (count < 4) { mem.writeU8(canvas, at, 255); continue; }
      mem.writeU8(canvas, at * 4, Math.round(alpha * (side - 1 - x) / (side - 1)));
      mem.writeU8(canvas, at * 4 + 2, Math.round(alpha * x / (side - 1)));
      mem.writeU8(canvas, at * 4 + 3, alpha);
    }
    return count < 4 ? 1 : 2;
  },
});

const App = (): UINode => <div className="page">{scene.get() === "none" ? <></> : <div className={"t " + scene.get()}>ж🙂ж🙂</div>}</div>;

// False: there is no GPU.
export function drawEmojiScenes(): boolean {
  // What an app on Android draws with; Metal and Direct3D have no use for it.
  addReadyShader(QUAD_WGSL, QUAD_STAGES);
  addReadyShader(FILTER_WGSL, FILTER_STAGES);
  const device = createDeviceSync();
  if (device === null) return false;
  const quads = reserveRegion(ROOM * QUAD), nothing: Coverage = { width: 1, height: 1, data: new Uint8Array(1) };
  setAtlas(0, FONT_ATLAS_SANS_SERIF);
  const renderer = new QuadRenderer(device, "rgba8unorm", (face) => ({ address: face === COLOR_SOURCE ? systemColors : systemMasks, width: SYSTEM_WIDTH, height: SYSTEM_HEIGHT }));
  const target = device.createTexture({ size: { width: WIDTH, height: HEIGHT }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }), view = target.createView();
  const back = device.createBuffer({ size: WIDTH * 4 * HEIGHT, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const screen = new Screen(<App />, parse(CSS), WIDTH, HEIGHT, 1);
  let sheet: Coverage = { width: SHEET_WIDTH, height: sheetHeight, data: new Uint8Array(SHEET_WIDTH * sheetHeight) }, now = 0;
  for (let turn = 0; turn < SCENES.length; turn++) {
    const name = SCENES[turn]!;
    if (turn === AGAIN) while (sheetHeight < SHEET_MOST) growSheet();
    if (turn > AGAIN) growSheet();
    scene.set(name);
    now += 16;
    screen.frame(now);
    const count = screen.paint(quads, ROOM), encoder = device.createCommandEncoder();
    renderer.encode({
      width: WIDTH, height: HEIGHT, left: 0, top: 0, quads, count, spaces: spaceTable, spaceCount, matrices: matrixTable, matrixCount, gradients: gradientTable, gradientCount, gradientTurn, groups: groupTable, groupCount,
      layerCount, cuts: cutTable, cutCount, copies: copyTable, copyCount, sheetWidth: SHEET_WIDTH, sheetHeight, colorHeight, patches: patchTable, patchCount, sheetTurn,
    }, view, { r: 1, g: 1, b: 1, a: 1 }, encoder);
    encoder.copyTextureToBuffer({ texture: target }, { buffer: back, bytesPerRow: WIDTH * 4 }, { width: WIDTH, height: HEIGHT });
    device.queue.submit([encoder.finish()]);
    sheet = fillSheet(sheet, () => nothing);
    clearCopies();
    const wanted = rasterize(quads, count, WIDTH, HEIGHT, sheet, [255, 255, 255]);
    // It has the pixels when it comes back: a library has no turn to wait in.
    void back.mapAsync(GPUMapMode.READ);
    const got = new Uint8Array(back.getMappedRange());
    let colored = 0, apart = 0, worst = 0;
    for (let i = 0; i < count; i++) if ((mem.readI32(quads, i * QUAD + Q_BITS) & 15) === Q_EMOJI) colored += 1;
    for (let i = 0; i < wanted.length; i++) {
      const by = Math.abs(got[i]! - wanted[i]!);
      if (by > LEVELS) apart += 1;
      if (by > worst) worst = by;
    }
    back.unmap();
    console.log("EMOJI " + name + " colored " + colored + " apart " + apart + " worst " + worst + (renderer.colors === null ? " no sheet" : ""));
  }
  console.log("PROGRAMS " + renderer.pipelines.length);
  return true;
}
