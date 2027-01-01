// What the filters of a page cost while it scrolls, drawn in a texture, without a window. Each frame is drawn twice: by a renderer that has the
// pictures of the last one, and by one that has none.
//   KEPT <scene> made <patches made in each frame, the first one first> apart <the most levels of 255 that a byte of one is from the other, and how many bytes are not the same>
import { toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { console } from "native:console";
import { mem } from "native:mem";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUTextureUsage, createDeviceSync } from "@meedwire/native-webgpu";
import { addReadyShader } from "@meedwire/native-webgpu/ready-shader";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { SHEET_WIDTH, clearCopies, colorHeight, copyCount, copyTable, sheetHeight, sheetTurn } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { gradientCount, gradientTable, gradientTurn } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { FILTER_STAGES } from "../src/generated/filter-spirv.ts";
import { QUAD_STAGES } from "../src/generated/quad-spirv.ts";
import { QuadRenderer } from "../src/quad-renderer.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../src/quad-shader.ts";

const WIDTH = 256, HEIGHT = 480, SCALE = 2, ROOM = 1 << 12;
const CSS = `
.page { width: 100%; height: 100%; overflow-y: auto; background: #f1f5f9; }
.space { height: 60px; } .tail { height: 400px; }
.card { margin: 6px 12px; height: 40px; border-radius: 10px; background: linear-gradient(90deg, #f97316, #7c3aed); box-shadow: 0 3px 8px rgba(0, 0, 0, 0.4); }
.blur { filter: blur(2px); } .drop { background: #0ea5e9; filter: drop-shadow(2px 3px 2px #000000); } .warm { filter: saturate(1.4) brightness(1.1); }
.glass { height: 16px; margin: 0 20px; background: rgba(255, 255, 255, 0.4); backdrop-filter: blur(3px); }
.round { margin: 6px 12px; height: 40px; border-radius: 14px; overflow: hidden; background: #22c55e; }
.bar { position: fixed; left: 0; right: 0; top: 0; height: 24px; backdrop-filter: blur(4px); }
`;
const bar = signal(false);
const App = (): UINode => (
  <div className="page">
    <div className="space" />
    <div className="card blur" />
    <div className="card drop"><div className="glass" /></div>
    <div className="round"><div className="card warm"><div className="glass" /></div></div>
    <div className="tail" />
    {bar.get() ? <div className="bar" /> : <></>}
  </div>
);

function main(): void {
  addReadyShader(QUAD_WGSL, QUAD_STAGES);
  addReadyShader(FILTER_WGSL, FILTER_STAGES);
  const device = createDeviceSync();
  if (device === null) { console.log("NO_ADAPTER"); return; }
  const quads = reserveRegion(ROOM * QUAD), keeps = new QuadRenderer(device, "rgba8unorm"), makes = new QuadRenderer(device, "rgba8unorm"), white = { r: 1, g: 1, b: 1, a: 1 };
  const draw = (renderer: QuadRenderer, count: number): Uint8Array => {
    const target = device.createTexture({ size: { width: WIDTH, height: HEIGHT }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const back = device.createBuffer({ size: WIDTH * 4 * HEIGHT, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), encoder = device.createCommandEncoder();
    renderer.encode({
      width: WIDTH, height: HEIGHT, left: 0, top: 0, quads, count, spaces: spaceTable, spaceCount, matrices: matrixTable, matrixCount, gradients: gradientTable, gradientCount, gradientTurn, groups: groupTable, groupCount,
      layerCount, cuts: cutTable, cutCount, copies: copyTable, copyCount, sheetWidth: SHEET_WIDTH, sheetHeight, colorHeight, patches: patchTable, patchCount, sheetTurn,
    }, target.createView(), white, encoder);
    encoder.copyTextureToBuffer({ texture: target }, { buffer: back, bytesPerRow: WIDTH * 4 }, { width: WIDTH, height: HEIGHT });
    device.queue.submit([encoder.finish()]);
    void back.mapAsync(GPUMapMode.READ);
    const got = new Uint8Array(back.getMappedRange()).slice();
    back.unmap();
    back.destroy();
    target.destroy();
    return got;
  };
  const screen = new Screen(<App />, parse(CSS), WIDTH / SCALE, HEIGHT / SCALE, SCALE);
  let now = 0;
  const run = (name: string, frames: number, by: number): void => {
    let made = "", most = 0, different = 0;
    for (let i = 0; i < frames; i++) {
      now += 16;
      if (i > 0) screen.wheel(WIDTH / SCALE / 2, HEIGHT / SCALE / 2, 0, by);
      screen.frame(now);
      const count = screen.paint(quads, ROOM), kept = draw(keeps, count), other = draw(makes, count);
      clearCopies();
      made += " " + (keeps.filters?.remade ?? 0);
      makes.filters?.rest();
      for (let at = 0; at < kept.length; at++) if (kept[at] !== other[at]) { different += 1; most = Math.max(most, Math.abs(kept[at]! - other[at]!)); }
    }
    console.log("KEPT " + name + " made" + made + " apart " + most + " " + different);
  };
  run("scrolls", 6, 5);
  run("leaves", 30, 7);
  for (let i = 0; i < 30; i++) screen.wheel(WIDTH / SCALE / 2, HEIGHT / SCALE / 2, 0, -7);
  bar.set(true);
  run("below", 6, 5);
  mem.fill(quads, 0, QUAD);
}
try { main(); } catch (e) { console.log("KEPT_ERROR " + (e instanceof Error ? e.message : "?")); toolFail(); }
