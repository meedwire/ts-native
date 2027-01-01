// What `captureWindow` takes of a page, without a window: a page with a bar, a hole for a component of the system and words, in a window where the
// system covers 20 px above. `window-capture.ts` is the program of it.
//   CAPTURE <size> <color above the page, of the bar, of the page, of a box> words <yes|no> then <size when it has to be 600 px wide>, and 200
import { Buffer } from "native:buffer";
import { console } from "native:console";
import "native:string";
import { createDeviceSync } from "@meedwire/native-webgpu";
import { addReadyShader } from "@meedwire/native-webgpu/ready-shader";
import { decodeImage, type Image } from "@meedwire/native-image";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { FILTER_STAGES } from "../src/generated/filter-spirv.ts";
import { QUAD_STAGES } from "../src/generated/quad-spirv.ts";
import { FILTER_WGSL, QUAD_WGSL } from "../src/quad-shader.ts";
import { QuadWindow } from "../src/quad-window.ts";
import { captureOf } from "../src/window-capture.ts";

const SCALE = 2, WIDE = 500, TALL = 300, ABOVE = 20;
const CSS = `
.page { height: 100vh; background: #eeeeee; }
.bar { height: 40px; background: #4c1d95; }
.box { margin: 20px; width: 60px; height: 60px; background: #ff8000; }
.words { margin: 20px; font-size: 20px; color: #000000; }
`;
const App = (): UINode => <div className="page"><div className="bar" /><div className="box" /><div className="words">Pedidos</div></div>;

const image = (url: string): Image => decodeImage(Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
function near({ width, pixels }: Image, x: number, y: number, color: number): boolean {
  const at = (Math.round(y) * width + Math.round(x)) * 4;
  return [color >> 16, (color >> 8) & 255, color & 255].every((byte, i) => Math.abs((pixels[at + i] ?? 0) - byte) <= 6);
}
function colors(one: Image, px: number): string {
  const places: [number, number, number][] = [[250, 10, 0xeeeeee], [250, 40, 0x4c1d95], [250, 290, 0xeeeeee], [50, 110, 0xff8000]];
  return places.map(([x, y, color]) => near(one, x * px, y * px, color) ? "ok" : "wrong").join(" ");
}
export async function takeScene(): Promise<void> {
  addReadyShader(QUAD_WGSL, QUAD_STAGES);
  addReadyShader(FILTER_WGSL, FILTER_STAGES);
  const device = createDeviceSync();
  if (device === null) { console.log("NO_ADAPTER"); return; }
  const page = new QuadWindow(App, parse(CSS));
  page.resize(WIDE * SCALE, TALL * SCALE, SCALE, 0, ABOVE * SCALE);
  page.frame(0);
  const taken = await captureOf(page, device, {}), whole = image(taken.url);
  // The words are under the box: something there is dark.
  let words = false;
  for (let y = 165 * SCALE; y < 210 * SCALE && !words; y++) for (let x = 20 * SCALE; x < 90 * SCALE; x++) if ((whole.pixels[(y * whole.width + x) * 4 + 1] ?? 255) < 60) words = true;
  // Twice at once: each has its own pixels.
  const [half, other] = await Promise.all([captureOf(page, device, { maxWidth: 600, quality: 0.9 }), captureOf(page, device, {})]), small = image(half.url);
  // More than four times smaller: in two passes.
  const least = image((await captureOf(page, device, { maxWidth: 200, quality: 0.9 })).url);
  console.log("CAPTURE " + [taken.width, taken.height].join("x"), colors(whole, SCALE), "words", words ? "yes" : "no", "then", [small.width, small.height].join("x"), colors(small, 1.2), other.url === taken.url ? "same" : "other", "and", [least.width, least.height].join("x"), colors(least, 0.4));
}
