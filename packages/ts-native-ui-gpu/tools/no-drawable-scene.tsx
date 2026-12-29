// A window whose layer has no picture to give (another space, a sleeping display, three pictures still on their way): the frame is not
// shown, the program goes on, and the frame that comes when there is one shows what changed meanwhile.
import { console } from "native:console";
import { CAMetalLayer } from "apple:QuartzCore";
import { signal } from "@meedwire/ts-native-ui";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { createMetalLayer } from "@meedwire/native-webgpu/metal/device";
import { QuadWindow } from "../src/quad-window.ts";

const wide = signal(10);
const lookless = parse(".box { height: 10px; background-color: red; }");
function Lookless(): UINode { return <div className="box" style={{ width: wide.get() }} />; }

export function runLookless(): void {
  const handle = createMetalLayer(), layer = CAMetalLayer.fromPointer(handle), shown = new QuadWindow(() => <Lookless />, lookless);
  shown.attach(handle);
  shown.resize(64, 64, 1);
  shown.frame(0);
  const first = shown.frames;
  // A layer without a device answers at once that it has no picture, which is what one with every picture taken answers after a second.
  const metal = layer.device;
  layer.device = null;
  wide.set(20);
  const wait = shown.frame(16), missed = shown.frames;
  layer.device = metal;
  shown.frame(16 + Math.max(0, wait));
  console.log("FIRST " + String(first) + " MISSED " + String(missed) + " AGAIN " + String(wait > 0) + " THEN " + String(shown.frames));
}
