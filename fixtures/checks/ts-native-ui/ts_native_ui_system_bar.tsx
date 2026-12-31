import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { AppBar, signal, type UINode } from "@meedwire/ts-native-ui";
import { parse } from "@meedwire/ts-native-ui-css";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { barStrips, type StrippedPage } from "@meedwire/ts-native-ui-gpu/bar-strips";
import { watchSystemBar, type SystemBarPage } from "@meedwire/ts-native-ui-gpu/system-bar";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `<AppBar system>`, compiled: the bar of the system gets the color and the title, and the page loses no room. What paints it is of each system.
const CSS = ".top { height: 48px; padding: 8px; background: #4c1d95; } .pale { background: #fde68a; }";
const title = signal("Orders"), name = signal("top"), shown = signal(true);
const Bar = (): UINode => shown.get() ? <AppBar system title={title.get()} className={name.get()} /> : "";

const WHITE = { r: 1, g: 1, b: 1, a: 1 }, quads = reserveRegion(2 * QUAD);
class Window implements SystemBarPage {
  top = 0; width = 400; height = 700; outerWidth = 400; outerHeight = 700; scale = 1;
  around = WHITE; above = WHITE; below = WHITE;
  stale = true;
  strips: SystemBarPage["strips"] = undefined;
  get light(): boolean { return this.above.r * 0.299 + this.above.g * 0.587 + this.above.b * 0.114 > 0.5; }
}
const page = new Window(), screen = new Screen(<div><Bar /></div>, parse(CSS), 400, 700, 1), told: string[] = [];
watchSystemBar(page, ({ color, light, title: said }): void => { told.push(color.toString(16) + (light ? " dark " : " light ") + (said ?? "none")); });
let now = 0;
function frame(): void {
  now += 16;
  if (screen.frame(now)) page.stale = true;
  if (!page.stale) return;
  page.stale = false;
  page.above = page.around;
  page.strips?.(page, screen, quads);
}
frame();
frame();
title.set("Kitchen");
frame();
name.set("pale");
frame();
const phone: StrippedPage = { top: 40, width: 400, height: 700, outerWidth: 400, outerHeight: 740, scale: 1, around: WHITE, above: WHITE, below: WHITE };
const strips = barStrips(phone, screen, quads);
console.log("phone " + String(strips?.above) + " " + String(strips?.below) + " " + String(Math.round(phone.above.r * 255)));
shown.set(false);
frame();
frame();
console.log("told " + told.join(", "));

describeScene("The bar of the system", scene => {
  scene.env({ platform: "macos", viewport: { width: 400, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css("#page { display: flex; flex-direction: column; gap: 10px; background: #0000ff; } #first { height: 20px; } " + CSS);
  scene.root(() => <div id="page"><AppBar system title="Orders" className="top" /><div id="first" /></div>);
  scene.expectLayout("#first").toMatchBox({ x: 0, y: 0, width: 400, height: 20 });
  scene.expectPixel(200, 5).toBeColor("#0000ff");
});
console.log("TS_NATIVE_UI_SYSTEM_BAR_DONE");
