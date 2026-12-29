// A picture that leaves the page, gives its texture back and comes back, drawn by the GPU, next to one that stays. No window. `quad-away.ts` is the
// program of it, and `quad-away-art.ts` the library that a Java machine of Android loads.
//   AWAY <scene> left <color> right <color> textures <those of the renderer> reads <files opened>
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
import { pictureUploads } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { PICTURE_SOLID } from "@meedwire/ts-native-ui-engine/box-tree/solid";
import { FILTER_STAGES } from "../src/generated/filter-spirv.ts";
import { QUAD_STAGES } from "../src/generated/quad-spirv.ts";
import { PictureReader } from "../src/quad-pictures.ts";
import { QuadRenderer } from "../src/quad-renderer.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../src/quad-shader.ts";

const WIDTH = 128, HEIGHT = 64, ROOM = 64, SMALL = 64, LARGE = 1100;
const CSS = `
.page { width: 100%; height: 100%; background: #ffffff; }
.p { position: absolute; top: 0; width: 64px; height: 64px; }
.left { left: 0; }
.right { left: 64px; }
`;
const there = signal(true);
const App = (): UINode => <div className="page">{there.get() ? <img className="p left" src="large.png" /> : <div className="p left" />}<img className="p right" src="small.png" /></div>;
const hex = (value: number): string => (value < 16 ? "0" : "") + value.toString(16);

// False: there is no GPU.
export function drawAwayScenes(): boolean {
  addReadyShader(QUAD_WGSL, QUAD_STAGES);
  addReadyShader(FILTER_WGSL, FILTER_STAGES);
  const device = createDeviceSync();
  if (device === null) return false;
  let reads = 0;
  // The large one is orange and the small one is blue.
  const reader = new PictureReader({
    open: (source: string) => {
      reads += 1;
      const large = source === "large.png", side = large ? LARGE : SMALL, room = side * side * 4, address = reserveRegion(room);
      for (let at = 0; at < room; at += 4) mem.writeI32(address, at, large ? 0xff0080ff | 0 : 0xffff4000 | 0);
      return { width: side, height: side, across: side, down: side, address, room, job: 0 };
    },
    state: () => PICTURE_SOLID, close: () => {},
  });
  const quads = reserveRegion(ROOM * QUAD), renderer = new QuadRenderer(device, "rgba8unorm");
  const target = device.createTexture({ size: { width: WIDTH, height: HEIGHT }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }), view = target.createView();
  const back = device.createBuffer({ size: WIDTH * 4 * HEIGHT, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const screen = new Screen(<App />, parse(CSS), WIDTH, HEIGHT, 1);
  let now = 0;
  const show = (name: string): void => {
    // The size, the texels and the painting with them.
    for (let turn = 0; turn < 4; turn++) {
      now += 16;
      reader.look(screen);
      screen.frame(now);
      const count = screen.paint(quads, ROOM), encoder = device.createCommandEncoder();
      for (const up of pictureUploads.splice(0)) {
        if (up.drops !== 0) renderer.dropImage(up.drops);
        renderer.setImage(up.image, up.width, up.height, up.address, up.solid);
      }
      reader.uploaded();
      renderer.encode({
        width: WIDTH, height: HEIGHT, left: 0, top: 0, quads, count, spaces: spaceTable, spaceCount, matrices: matrixTable, matrixCount, gradients: gradientTable, gradientCount, gradientTurn, groups: groupTable, groupCount,
        layerCount, cuts: cutTable, cutCount, copies: copyTable, copyCount, sheetWidth: SHEET_WIDTH, sheetHeight, colorHeight, patches: patchTable, patchCount, sheetTurn,
      }, view, { r: 1, g: 1, b: 1, a: 1 }, encoder);
      encoder.copyTextureToBuffer({ texture: target }, { buffer: back, bytesPerRow: WIDTH * 4 }, { width: WIDTH, height: HEIGHT });
      device.queue.submit([encoder.finish()]);
      clearCopies();
      void back.mapAsync(GPUMapMode.READ);
      if (turn === 3) {
        const got = new Uint8Array(back.getMappedRange());
        const color = (x: number): string => { const at = (32 * WIDTH + x) * 4; return hex(got[at]!) + hex(got[at + 1]!) + hex(got[at + 2]!); };
        console.log(`AWAY ${name} left ${color(32)} right ${color(96)} textures ${renderer.images.length} reads ${reads}`);
      }
      back.unmap();
    }
  };
  const rest = (after: number): void => { now += after; reader.leave(now, (image): void => renderer.dropImage(image)); };
  show("both");
  rest(60000);
  show("rested");
  there.set(false);
  show("one");
  rest(0);
  rest(31000);
  show("given");
  for (let time = 0; time < 20; time++) {
    there.set(true);
    show(time === 19 ? "again" : "turn");
    there.set(false);
    show(time === 19 ? "last" : "turn");
    rest(0);
    rest(31000);
  }
  return true;
}
