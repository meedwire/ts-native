// The boxes that elements make with `content`: who gets one, what a person does on them, and what of them goes on.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { P_ELEMENT, addressOf } from "./tree";
import { POINTER_DOWN, POINTER_UP, Screen } from "./screen";
import { N_H, N_SPAN, N_TEXT, N_W, NODE, PX } from "./tables";
import { textContent } from "./text";

function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse("#root{width:300px} " + css), 300, 300, 1);
  screen.frame(1000);
  try { run(screen); } finally { screen.tree.unmount(); }
}
const nodesIn = (screen: Screen): number => mem.readI32(screen.root, N_SPAN);
function saysIn(screen: Screen): string {
  const out: string[] = [];
  for (let i = 0; i < nodesIn(screen); i++) { const text = textContent[mem.readI32(screen.root + i * NODE, N_TEXT)] ?? ""; if (text !== "") out.push(text); }
  return out.join("|");
}

test("only what a rule with content may reach has one", () => {
  const App = (): UINode => jsx("div", { id: "root", children: [jsx("div", { className: "a", children: "x" }), jsx("div", { className: "b", children: "x" }), jsx("div", { className: "c", children: "x" })] });
  let plain = 0;
  open(App, "*,*::before,*::after{box-sizing:border-box}.a::before{color:red}.b::after{content:none}", (screen) => { plain = nodesIn(screen); });
  open(App, "", (screen) => { expect(nodesIn(screen)).toBe(plain); });
  // One that is only a box is one node, and the text that was in the element itself is one more.
  open(App, ".a::before{content:''}", (screen) => { expect(nodesIn(screen)).toBe(plain + 2); });
  // One for a state is there without showing.
  open(App, ".a:hover::before{content:'now'}", (screen) => { expect([nodesIn(screen), saysIn(screen)]).toEqual([plain + 3, "x|x|x"]); });
});

test("a state gives it, takes it and changes what it says", () => {
  const App = (): UINode => jsx("div", { id: "root", children: jsx("div", { className: "a", children: "word" }) });
  open(App, ".a{width:200px;height:50px}.a::after{content:' first'}.a:active::after{content:' second'}.a:active::before{content:'new ';display:block;height:9px}", (screen) => {
    expect(saysIn(screen)).toBe("word| first");
    screen.pointer(POINTER_DOWN, 1, 20, 20, 1016, true);
    screen.frame(1016);
    expect(saysIn(screen)).toBe("new |word| second");
    screen.pointer(POINTER_UP, 1, 20, 20, 1032, true);
    screen.frame(1032);
    expect(saysIn(screen)).toBe("word| first");
  });
});

test("a click on it is one on its element", () => {
  const heard: string[] = [];
  const App = (): UINode => jsx("div", { id: "root", onClick: () => { heard.push("root"); }, children: jsx("div", { id: "own", className: "a", onClick: (e: { target: { id: string } }) => { heard.push("own of " + e.target.id); } }) });
  // It is out of its element, and moves, so it has a place of its own.
  open(App, ".a{position:relative;width:50px;height:50px}.a::after{content:'';position:absolute;left:100px;top:0;width:50px;height:50px;transition:opacity 1s}", (screen) => {
    screen.pointer(POINTER_DOWN, 1, 120, 20, 1016, true);
    screen.pointer(POINTER_UP, 1, 120, 20, 1032, true);
    expect(heard).toEqual(["own of own"]);
  });
});

test("its transition starts with the class of its element, goes on, and tells the element", () => {
  const on = signal(false), heard: string[] = [];
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("div", { className: "a" }),
    jsx("div", { className: on.get() ? "a on" : "a", onTransitionEnd: (e: { pseudoElement: string; propertyName: string }) => { heard.push(e.pseudoElement + " " + e.propertyName); }, children: "x" }),
  ] });
  open(App, ".a::before{content:'';display:block;width:20px;height:4px;transition:width 100ms linear}.a.on::before{width:120px}", (screen) => {
    const widths = (): string => screen.tree.places.filter((p) => p.kind === P_ELEMENT && p.element?.tagName === "::before").map((p) => mem.readI32(addressOf(p.node), N_W) / PX).join();
    expect(widths()).toBe("20,20");
    on.set(true);
    screen.frame(1016);
    expect(widths()).toBe("20,20");
    screen.frame(1066);
    expect(widths()).toBe("20,70");
    screen.frame(1200);
    expect(widths()).toBe("20,120");
    expect(heard).toEqual(["::before width"]);
  });
});

test("what is in the element goes on when its class gives it one", () => {
  const on = signal(false);
  const App = (): UINode => jsx("div", { id: "root", className: on.get() ? "on" : "", children: [jsx("div", { className: "list", children: jsx("div", { className: "tall" }) }), "end"] });
  open(App, ".on::before{content:'';display:block;height:30px}.list{height:50px;overflow-y:auto}.tall{height:500px}", (screen) => {
    const list = screen.tree.places.find((p) => p.element?.className === "list")!;
    screen.wheel(10, 10, 0, 40);
    screen.frame(1016);
    expect(list.y / PX).toBe(40);
    on.set(true);
    screen.frame(1032);
    expect(screen.tree.places.find((p) => p.element?.className === "list")!.y / PX).toBe(40);
    expect(mem.readI32(screen.root + NODE, N_H) / PX).toBeGreaterThan(80);
  });
});
