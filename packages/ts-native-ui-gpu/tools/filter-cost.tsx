// What a frame with filters takes, on a page of the size of a phone, against the same page without them. No window: it draws in a texture, and
// runs from the shell of a phone too. Each scene is FRAMES frames, one after the other, each until the GPU says it is done.
//   COST <scene> cpu <ms> frame <ms> draws <n> passes <n> remade <patches made again in the last frame> textures <px of all of them, in screens>
import { toolFail } from "@meedwire/native-webgpu/tools/platform-init";
import { toolNowMicros } from "@meedwire/native-webgpu/tools/tool-clock";
import { console } from "native:console";
import "native:string";
import { GPUBufferUsage, GPUMapMode, GPUTextureUsage, requestAdapter } from "@meedwire/native-webgpu";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { FONT_ATLAS_SANS_SERIF } from "@meedwire/ts-native-ui-engine/text/generated/font-atlas-sans-serif";
import { SHEET_WIDTH, clearCopies, colorHeight, copyCount, copyTable, setAtlas, sheetHeight, sheetTurn } from "@meedwire/ts-native-ui-engine/box-tree/ink";
import { gradientCount, gradientTable, gradientTurn } from "@meedwire/ts-native-ui-engine/box-tree/looks";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { QuadRenderer } from "../src/quad-renderer.ts";

const WIDTH = 1080, HEIGHT = 2400, SCALE = 2.75, FRAMES = 60, ROOM = 1 << 14;
const SCENES = ["none", "plain", "glass", "bar", "large", "still", "photo", "none"];
const scene = signal("none"), beat = signal(0);
const CSS = `
.page { width: 100%; height: 100%; overflow-y: auto; background: #f8fafc; }
.card { margin: 8px 12px; padding: 12px; border-radius: 12px; background: #ffffff; border: 1px solid #e2e8f0; height: 72px; }
.name { font-size: 16px; color: #0f172a; } .more { font-size: 13px; color: #64748b; }
.tag { width: 80px; height: 10px; border-radius: 5px; background: linear-gradient(90deg, #f97316, #7c3aed); }
.over { position: fixed; left: 0; right: 0; }
.sheet { bottom: 0; height: 50%; border-radius: 24px 24px 0 0; background: rgba(255, 255, 255, 0.5); }
.bar { top: 0; height: 64px; background: rgba(255, 255, 255, 0.6); }
.beat { position: fixed; top: 4px; left: 4px; width: 12px; height: 12px; background: #ef4444; }
.glass, .still { backdrop-filter: blur(20px); } .bar { backdrop-filter: blur(12px); } .large { backdrop-filter: blur(60px) saturate(1.8); }
.photo { position: fixed; left: 40px; top: 200px; width: 300px; height: 220px; filter: blur(8px); background: linear-gradient(45deg, #0ea5e9, #f43f5e); }
.row { padding: 16px; font-size: 18px; color: #0f172a; }
`;
const rows = Array.from({ length: 60 }, (_, i) => i);
function Over(): UINode {
  const now = scene.get();
  if (now === "none") return <></>;
  if (now === "bar") return <div className="over bar" />;
  if (now === "photo") return <div className="photo"><div className="row">Photo</div></div>;
  return <div className={"over sheet " + now}><div className="row">Sheet</div></div>;
}
function App(): UINode {
  return (
    <div className="page">
      {rows.map((i) => <div key={i} className="card"><div className="name">Order number {i}</div><div className="more">Two items, paid at the counter</div><div className="tag" /></div>)}
      <div className="beat" style={{ opacity: beat.get() % 2 === 0 ? 1 : 0.5 }} />
      <Over />
    </div>
  );
}

async function main(): Promise<void> {
  const adapter = await requestAdapter();
  if (adapter === null) { console.log("NO_ADAPTER"); return; }
  const device = await adapter.requestDevice();
  setAtlas(0, FONT_ATLAS_SANS_SERIF);
  // The letters are whatever is there: their cost is the same.
  const letters = reserveRegion(FONT_ATLAS_SANS_SERIF.atlasWidth * FONT_ATLAS_SANS_SERIF.atlasHeight), quads = reserveRegion(ROOM * QUAD);
  const renderer = new QuadRenderer(device, "rgba8unorm", (_face) => ({ address: letters, width: FONT_ATLAS_SANS_SERIF.atlasWidth, height: FONT_ATLAS_SANS_SERIF.atlasHeight }));
  const target = device.createTexture({ size: { width: WIDTH, height: HEIGHT }, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }), view = target.createView();
  const back = device.createBuffer({ size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }), page = { r: 1, g: 1, b: 1, a: 1 };
  const screen = new Screen(<App />, parse(CSS), WIDTH / SCALE, HEIGHT / SCALE, SCALE);
  let now = 0;
  const one = async (): Promise<number> => {
    now += 16;
    const start = toolNowMicros();
    screen.frame(now);
    const count = screen.paint(quads, ROOM), encoder = device.createCommandEncoder();
    renderer.encode({
      width: WIDTH, height: HEIGHT, left: 0, top: 0, quads, count, spaces: spaceTable, spaceCount, matrices: matrixTable, matrixCount, gradients: gradientTable, gradientCount, gradientTurn, groups: groupTable, groupCount,
      layerCount, cuts: cutTable, cutCount, copies: copyTable, copyCount, sheetWidth: SHEET_WIDTH, sheetHeight, colorHeight, patches: patchTable, patchCount, sheetTurn,
    }, view, page, encoder);
    clearCopies();
    encoder.copyTextureToBuffer({ texture: target }, { buffer: back, bytesPerRow: 256 }, { width: 1, height: 1 });
    device.queue.submit([encoder.finish()]);
    const spent = toolNowMicros() - start;
    await back.mapAsync(GPUMapMode.READ);
    back.unmap();
    return spent;
  };
  for (const name of SCENES) {
    scene.set(name);
    for (let i = 0; i < 5; i++) await one();
    let cpu = 0;
    const start = toolNowMicros();
    for (let i = 0; i < FRAMES; i++) {
      if (name === "still") beat.set(beat.get() + 1); else screen.wheel(WIDTH / SCALE / 2, 200, 0, i < FRAMES / 2 ? 7 : -7);
      cpu += await one();
    }
    const all = toolNowMicros() - start;
    let area = 0;
    for (const drawn of renderer.filters?.pool ?? []) area += drawn.width * drawn.height;
    console.log("COST " + name + " cpu " + Math.round(cpu / FRAMES) / 1000 + " frame " + Math.round(all / FRAMES) / 1000 + " draws " + renderer.draws + " passes " + renderer.passes
      + " remade " + (patchCount === 0 ? 0 : renderer.filters?.remade ?? 0) + " textures " + Math.round(area / (WIDTH * HEIGHT) * 100) / 100);
  }
  console.log("FILTER_DONE");
}
async function run(): Promise<void> {
  try { await main(); } catch (e) { console.log("FILTER_COST_ERROR " + (e instanceof Error ? e.message : "?")); toolFail(); }
}
run();
