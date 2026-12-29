import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputModelReset } from "../input/text-editing";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { POINTER_DOWN, POINTER_UP, Screen } from "./screen";
import { P_ELEMENT } from "./tree";

const quads = reserveRegion(8000 * QUAD), css = "body{margin:0}button,input,p{display:block;height:20px;width:200px;margin:0;padding:0;border:0}";
let clock = 1000;
function frame(screen: Screen): void { clock += 16; if (screen.frame(clock)) screen.paint(quads, 8000); }

test("a press on a button that ends an accent still being composed is a click, with the mouse and with a finger", () => {
  for (const mouse of [true, false]) for (const before of [true, false]) for (const written of ["", "x"]) for (const between of [true, false]) {
    const query = signal(""), clicks: string[] = [];
    const Close = (): UINode => jsx("button", { id: "close", onClick: () => { clicks.push(query.get()); }, children: "X" });
    const App = (): UINode => {
      const text = query.get(), button = Close();
      const field = jsx("input", { id: "f", value: text, onInput: (event: { value?: string }) => query.set(event.value ?? "") });
      const rows = ["one", "two", "x"].filter((row) => row.includes(text)).map((row) => jsx("p", { children: row }));
      return jsx("div", { children: before ? [button, field, ...rows] : [field, button, ...rows] });
    };
    const screen = new Screen(jsx(App, {}), parse(css), 300, 600, 1);
    frame(screen);
    screen.setFocus(screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === "f"), false);
    if (written !== "") screen.insert(written);
    screen.compose("´");
    frame(screen);
    const y = before ? 10 : 30;
    screen.pointer(POINTER_DOWN, 0, 10, y, clock, mouse);
    if (between) frame(screen);
    screen.pointer(POINTER_UP, 0, 10, y, clock, mouse);
    frame(screen);
    expect([mouse, before, written, between, clicks.length, query.get()]).toEqual([mouse, before, written, between, 1, written + "´"]);
    screen.setFocus(undefined, false); screen.tree.unmount(); ntuiInputModelReset();
  }
});

test("between a change of the page and the next frame, a panel that came in animated is where the person sees it", () => {
  for (const ended of [true, false]) {
    const said = signal(""), clicks: string[] = [];
    const Row = (): UINode => jsx("button", { id: "close", onClick: () => { clicks.push(said.get()); }, children: "X" });
    const App = (): UINode => jsx("div", { className: "panel", children: [jsx("p", { children: said.get() }), Row()] });
    const sheet = css + "@keyframes in{from{opacity:0;transform:translateX(100px)}to{opacity:1;transform:translateX(0px)}}.panel{width:40px;animation:in 160ms linear}button{width:20px}";
    const screen = new Screen(jsx(App, {}), parse(sheet), 300, 600, 1);
    for (let i = 0; i < (ended ? 20 : 6); i++) frame(screen);
    const seen: number[] = [], over = (): number => { for (let x = 0; x < 300; x++) if (screen.holderOf(screen.at(x, 30))?.element?.id === "close") return x; return -1; };
    seen.push(over());
    said.set("changed");
    screen.settle();
    seen.push(over());
    expect([ended, seen[1]]).toEqual([ended, seen[0]!]);
    const x = seen[0]! + 10;
    screen.pointer(POINTER_DOWN, 0, x, 30, clock, true);
    said.set("again");
    screen.settle();
    screen.pointer(POINTER_UP, 0, x, 30, clock, true);
    expect([ended, clicks.join()]).toEqual([ended, "again"]);
    screen.tree.unmount(); ntuiInputModelReset();
  }
});
