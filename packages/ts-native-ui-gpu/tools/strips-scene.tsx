// The bars of the app behind what the system writes at the ends of a window, drawn by the GPU with a page of 64 x 64 between 16 px above and
// 8 px below. No window. `quad-strips.ts` is the program of it.
//   STRIPS <color of a pixel in each part, from above to below>
import { console } from "native:console";
import { mem } from "native:mem";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUTextureUsage, createDeviceSync } from "@meedwire/native-webgpu";
import { addReadyShader } from "@meedwire/native-webgpu/ready-shader";
import { AppBar, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { SHEET_WIDTH, clearCopies, colorHeight, copyCount, copyTable, sheetHeight, sheetTurn } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { gradientCount, gradientTable, gradientTurn } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { FILTER_STAGES } from "../src/generated/filter-spirv.ts";
import { QUAD_STAGES } from "../src/generated/quad-spirv.ts";
import { barStrips, type StrippedPage } from "../src/bar-strips.ts";
import { QuadRenderer } from "../src/quad-renderer.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../src/quad-shader.ts";

const SIDE = 64, ABOVE = 16, BELOW = 8, TALL = ABOVE + SIDE + BELOW, ROOM = 64;
const CSS = `
.page { display: flex; flex-direction: column; height: 100vh; background: #eeeeee; }
.top { height: 20px; background: #4c1d95; }
.foot { height: 12px; margin-top: auto; background: #ff8000; }
`;
const App = (): UINode => <div className="page"><AppBar className="top" /><AppBar side="bottom" className="foot" /></div>;
const hex = (value: number): string => (value < 16 ? "0" : "") + value.toString(16);

// False: there is no GPU.
export function drawStrips(): boolean {
  addReadyShader(QUAD_WGSL, QUAD_STAGES);
  addReadyShader(FILTER_WGSL, FILTER_STAGES);
  const device = createDeviceSync();
  if (device === null) return false;
  const quads = reserveRegion(ROOM * QUAD), renderer = new QuadRenderer(device, "rgba8unorm");
  const target = device.createTexture({ size: { width: SIDE, height: TALL }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const back = device.createBuffer({ size: SIDE * 4 * TALL, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const screen = new Screen(<App />, parse(CSS), SIDE, SIDE, 1), white = { r: 1, g: 1, b: 1, a: 1 };
  screen.frame(0);
  const page: StrippedPage = { top: ABOVE, width: SIDE, height: SIDE, outerWidth: SIDE, outerHeight: TALL, scale: 1, around: white, above: white, below: white };
  const count = screen.paint(quads, ROOM - 2), strips = barStrips(page, screen, quads + count * QUAD), encoder = device.createCommandEncoder();
  renderer.encode({
    width: SIDE, height: SIDE, left: 0, top: ABOVE, quads, count, spaces: spaceTable, spaceCount, matrices: matrixTable, matrixCount, gradients: gradientTable, gradientCount, gradientTurn, groups: groupTable, groupCount,
    layerCount, cuts: cutTable, cutCount, copies: copyTable, copyCount, sheetWidth: SHEET_WIDTH, sheetHeight, colorHeight, patches: patchTable, patchCount, sheetTurn, strips,
  }, target.createView(), white, encoder);
  encoder.copyTextureToBuffer({ texture: target }, { buffer: back, bytesPerRow: SIDE * 4 }, { width: SIDE, height: TALL });
  device.queue.submit([encoder.finish()]);
  clearCopies();
  void back.mapAsync(GPUMapMode.READ);
  const got = new Uint8Array(back.getMappedRange());
  let said = "STRIPS";
  for (const y of [0, ABOVE - 1, ABOVE + 10, ABOVE + 30, ABOVE + SIDE - 2, ABOVE + SIDE, TALL - 1]) {
    const left = y * SIDE * 4, right = left + (SIDE - 1) * 4;
    said += " " + hex(got[left]!) + hex(got[left + 1]!) + hex(got[left + 2]!);
    if (got[left] !== got[right] || got[left + 1] !== got[right + 1]) said += "!";
  }
  console.log(said);
  back.unmap();
  return true;
}
