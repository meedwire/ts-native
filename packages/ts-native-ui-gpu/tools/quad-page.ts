// Draws a frame of quads kept in a file (`scripts/ui-chrome.ts --gpu`) and writes the picture as rgba8. With a third argument it draws the frame
// that many times and says what each took (`scripts/filter-cost.ts`): with what is under its filters another each time, and with nothing changed.
import { toolArgument, toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { toolNowMicros } from "@meedwire/native-webgpu/tools/tool-clock";
import { console } from "native:console";
import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { GPUBufferUsage, GPUMapMode, GPUTextureUsage, requestAdapter } from "@meedwire/native-webgpu";
import { sheetCovers } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { arenaAllocate } from "../src/arena.ts";
import { QuadRenderer } from "../src/quad-renderer.ts";
import type { QuadFrame } from "../src/quad-frame.ts";

const pageLibc = foreign.lib("c");
const pageOpen = pageLibc.fn<(path: utf8, flags: i32) => i32>("open");
const pageCreate = pageLibc.fn<(path: utf8, mode: i32) => i32>("creat");
const pageRead = pageLibc.fn<(fd: i32, buffer: ptr, count: usize) => i32>("read");
const pageWrite = pageLibc.fn<(fd: i32, buffer: ptr, count: usize) => i32>("write");
const pageClose = pageLibc.fn<(fd: i32) => i32>("close");
const ROOM = 1 << 24;
// The page is not at the corner of what it is drawn to: a window has the bars of the system around it.
const LEFT = 7, TOP = 5;

async function main(): Promise<void> {
  const data = mem.addr(arenaAllocate(ROOM)), file = pageOpen(toolArgument(0), 0);
  let have = 0;
  while (file >= 0) {
    const n = pageRead(file, data + have, ROOM - have);
    if (n <= 0) break;
    have += n;
  }
  pageClose(file);
  const adapter = await requestAdapter();
  if (adapter === null) { console.log("NO_ADAPTER"); return; }
  const device = await adapter.requestDevice(), at = (i: number): number => mem.readI32(data, i * 4);
  const width = at(0), height = at(1), quads = data + 56, spaces = quads + at(2) * 40, matrices = spaces + at(3) * 64, gradients = matrices + at(4) * 48, groups = gradients + at(5) * 112;
  const cuts = groups + at(6) * 32, patches = cuts + at(8) * 12, sheet = patches + at(12) * 544, copies = mem.addr(arenaAllocate(4096));
  // The whole sheet is one picture.
  sheetCovers.push({ width: 0, height: 0, ink: 0, address: sheet, room: 0, image: 0, count: 0, marks: 0, across: at(9), down: at(10), apart: false, source: 0, placed: 0, left: 0, top: 0 });
  mem.writeI32(copies, 0, -1);
  mem.writeI32(copies, 12, at(9));
  mem.writeI32(copies, 16, at(10));
  const frame: QuadFrame = {
    width, height, left: LEFT, top: TOP, quads, count: at(2), spaces, spaceCount: at(3), matrices, matrixCount: at(4), gradients, gradientCount: at(5), gradientTurn: 1, groups, groupCount: at(6), layerCount: at(7),
    cuts, cutCount: at(8), copies, copyCount: 1, sheetWidth: at(9), sheetHeight: at(10), colorHeight: 0, patches, patchCount: at(12), sheetTurn: 1,
  };
  const renderer = new QuadRenderer(device, "rgba8unorm");
  for (let i = 0, image = sheet + at(9) * at(10); i < at(11); i++) {
    const wide = mem.readI32(image, 4), tall = mem.readI32(image, 8);
    let solid = true;
    for (let at = 0; solid && at < wide * tall; at++) solid = mem.readU8(image, 15 + at * 4) === 255;
    renderer.setImage(mem.readI32(image, 0), wide, tall, image + 12, solid);
    image += 12 + wide * tall * 4;
  }
  const target = device.createTexture({ size: { width: width + LEFT + 2, height: height + TOP + 3 }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  // The color of the window, white without one.
  const window = at(13);
  renderer.render(frame, target.createView(), { r: (window & 255) / 255, g: ((window >> 8) & 255) / 255, b: ((window >> 16) & 255) / 255, a: 1 });
  // A row of the copy is a multiple of 256 bytes.
  const row = (width * 4 + 255) & ~255, back = device.createBuffer({ size: row * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture: target, origin: { x: LEFT, y: TOP } }, { buffer: back, bytesPerRow: row }, { width, height });
  device.queue.submit([encoder.finish()]);
  await back.mapAsync(GPUMapMode.READ);
  const bytes = new Uint8Array(back.getMappedRange()), size = width * height * 4, out = mem.addr(arenaAllocate(size));
  for (let y = 0; y < height; y++) for (let i = 0; i < width * 4; i++) mem.writeU8(out, y * width * 4 + i, bytes[y * row + i]!);
  back.unmap();
  const made = pageCreate(toolArgument(1), 420);
  let sent = 0;
  while (sent < size) {
    const n = pageWrite(made, out + sent, size - sent);
    if (n <= 0) break;
    sent += n;
  }
  pageClose(made);
  const times = Number(toolArgument(2)), wait = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  frame.copyCount = 0;
  for (const changes of times > 0 ? [true, false] : []) {
    let spent = 0;
    const start = toolNowMicros();
    for (let i = 0; i < times; i++) {
      if (changes) frame.sheetTurn += 1;
      const from = toolNowMicros(), commands = device.createCommandEncoder();
      renderer.encode(frame, target.createView(), { r: 1, g: 1, b: 1, a: 1 }, commands);
      commands.copyTextureToBuffer({ texture: target }, { buffer: wait, bytesPerRow: 256 }, { width: 1, height: 1 });
      device.queue.submit([commands.finish()]);
      spent += toolNowMicros() - from;
      await wait.mapAsync(GPUMapMode.READ);
      wait.unmap();
    }
    console.log("COST " + (changes ? "changing" : "still") + " cpu " + Math.round(spent / times) / 1000 + " frame " + Math.round((toolNowMicros() - start) / times) / 1000 + " passes " + renderer.passes);
  }
  console.log("QUAD_PAGE_DONE draws=" + renderer.draws + " passes=" + renderer.passes);
}
async function run(): Promise<void> {
  try {
    await main();
  } catch (e) {
    console.log("QUAD_PAGE_ERROR " + (e instanceof Error ? e.message : "?"));
    toolFail();
  }
}
run();
