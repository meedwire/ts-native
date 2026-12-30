import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { oneNode, signal, type Signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { nodeEnd } from "./compose";
import { Screen } from "./screen";
import { kindOfNode } from "./restyle";
import { B_ELEMENT, N_BITS, N_H, NODE, PX } from "./tables";
import { componentAround } from "./tree";

// What a component sees and how often it runs do not change with the rules of the page.
for (const rule of ["", ".x:first-child { color: red }", ".x:last-child { color: red }", ".x:nth-of-type(2) { color: red }"]) test(`a component knows what is around it, and runs once: "${rule}"`, () => {
  const log: string[] = [], one = signal(0), told = signal(0), views: UINode[] = [], inside: UINode[] = [];
  const Scope = ({ children }: { n: number; children: UINode }): UINode => { told.get(); return children; };
  const Leaf = ({ name }: { name: string }): UINode => { told.get(); const around = componentAround(Scope); log.push(name + ":" + (around === undefined ? "none" : (around.props as { n: number }).n)); return name; };
  const Pane = ({ n }: { n: number }): UINode => jsx("div", { style: { display: one.get() === n ? "block" : "none" }, children: inside[n] ??= jsx(Scope, { n, children: jsx(Leaf, { name: "leaf" }) }) });
  const App = (): UINode => jsx("div", { children: one.get() === 0 ? [views[0] ??= jsx(Pane, { n: 0 }, "a")] : [views[0]!, views[1] ??= jsx(Pane, { n: 1 }, "b")] });
  const screen = new Screen(jsx(App, {}), parse(rule), 300, 400, 1);
  screen.frame(16);
  one.set(1); screen.frame(32);
  one.set(0); screen.frame(48);
  one.set(1); screen.frame(64);
  screen.tree.unmount();
  // The one of the pane that shows runs again with it only because the pane was told and it was written for the first time.
  expect(log).toEqual(["leaf:0", "leaf:1", "leaf:1"]);
});

test("what is there already is counted as it is: two alike, each with what it opened", () => {
  const opened: Signal<boolean>[] = [], turn = signal(0);
  const Row = (): UINode => { const open = signal(false); opened.push(open); return jsx(Inside, { open }); };
  const Inside = ({ open }: { open: Signal<boolean> }): UINode => open.get() ? oneNode([jsx("p", { children: "a" }), jsx("p", { children: "b" })]) : jsx("p", { children: "a" });
  const App = (): UINode => jsx("div", { children: [jsx(Row, {}), jsx(Row, {}), `${turn.get()}`] });
  const screen = new Screen(jsx(App, {}), parse("p { height: 10px } p:last-child { height: 50px }"), 300, 400, 1);
  const heights = (): number[] => { const all: number[] = []; for (let n = screen.tree.root, end = nodeEnd(); n < end; n += NODE) if (kindOfNode(n).node.tagName === "p" && (mem.readI32(n, N_BITS) & B_ELEMENT) !== 0) all.push(mem.readI32(n, N_H) / PX); return all; };
  screen.frame(16);
  expect(heights()).toEqual([10, 50]);
  opened[1]!.set(true); screen.frame(32);
  const before = heights();
  turn.set(1); screen.frame(48);
  expect(heights()).toEqual(before);
  screen.tree.unmount();
});
