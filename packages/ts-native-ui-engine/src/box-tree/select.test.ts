import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputDisplayText, ntuiInputModelReset } from "../input/text-editing";
import { pagePosition } from "./out-of-flow";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { KEY_DOWN, KEY_ENTER, KEY_ESCAPE, KEY_TAB, POINTER_DOWN, POINTER_MOVE, POINTER_UP, Screen } from "./screen";
import { F_NONE, N_H, N_SPAN, N_TEXT, N_UP, N_W, N_X, N_Y, NODE, PX, S_FLAGS, styleOf } from "./tables";
import { textContent } from "./text";
import { optionsLooked, useSelects } from "./select";
import { addressOf } from "./tree";

useSelects();
const quads = reserveRegion(4000 * QUAD);
let clock = 1000;
function frame(screen: Screen, after = 16): void { clock += after; if (screen.frame(clock)) screen.paint(quads, 4000); }
function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse(css), 300, 400, 1);
  frame(screen);
  try { run(screen); } finally { screen.tree.unmount(); ntuiInputModelReset(); }
}
function tap(screen: Screen, at: number[]): void {
  const x = at[0]! + at[2]! / 2, y = at[1]! + at[3]! / 2;
  screen.pointer(POINTER_DOWN, 1, x, y, clock, true);
  screen.pointer(POINTER_UP, 1, x, y, clock + 20, true);
  frame(screen, 300);
}
// Where a box is painted, in px: x, y, width and height.
function box(screen: Screen, n: number): number[] {
  // Node 0, as a shut list is, has no way up to the page.
  if (n === 0) throw new Error("no box for node 0");
  const page = screen.tree.places[0]!;
  return [pagePosition(screen.root, n, N_X) - page.x, pagePosition(screen.root, n, N_Y) - page.y, mem.readI32(n, N_W), mem.readI32(n, N_H)].map((v) => v / PX);
}
const all = (screen: Screen, tag: string) => screen.tree.places.filter((p) => p.element?.tagName === tag && !p.gone);
const select = (screen: Screen, i = 0): number[] => box(screen, addressOf(all(screen, "select")[i]!.node));
const option = (screen: Screen, i: number): number[] => box(screen, addressOf(all(screen, "option")[i]!.node));
const shown = (screen: Screen, i = 0): string => textContent[mem.readI32(labelNode(addressOf(all(screen, "select")[i]!.node) + NODE), N_TEXT)]!;
function labelNode(list: number): number { return list + mem.readI32(list, N_SPAN) * NODE + NODE; }
const isOpen = (screen: Screen): boolean => screen.selects!.list !== 0;

const fruit = (value: string, label: string, more: Record<string, unknown> = {}) => jsx("option", { value, ...more, children: label });
const FRUITS = () => [fruit("a", "abacate"), fruit("b", "banana bem grande"), fruit("c", "caju", { disabled: true }), fruit("m", "manga")];
const CSS = "#page{height:400px} #top{height:40px}";

test("shut, it is as wide as its widest option and shows the one chosen", () => {
  open(() => jsx("div", { id: "page", children: [
    jsx("select", { children: FRUITS() }), jsx("br", {}),
    jsx("select", { defaultValue: "m", children: FRUITS() }), jsx("br", {}),
    jsx("select", { children: [fruit("a", "abacate"), jsx("option", { value: "z", selected: true, label: "zimbro", children: "x" })] }), jsx("br", {}),
    jsx("select", {}),
  ] }), CSS + " select{line-height:15px}", (screen) => {
    const [first, second] = [select(screen, 0), select(screen, 1)];
    expect(first[2]).toBe(second[2]);
    expect(first[2]).toBeGreaterThan(100);
    // Chrome: the widest text is 119.33 and counts as 120, with 16 and the border; 19 high with its line of 15.
    expect(first[2]).toBe(138);
    expect(first[3]).toBe(19);
    expect([shown(screen, 0), shown(screen, 1), shown(screen, 2)]).toEqual(["abacate", "manga", "zimbro"]);
    // As Chrome has it: 16 of its own and the border.
    // An empty one has a space in it, for the line: 3px wider than in Chrome.
    expect(select(screen, 3)[2]).toBeLessThan(22);
    expect(select(screen, 3)[3]).toBe(19);
    expect(isOpen(screen)).toBe(false);
  });
});

test("the list opens under it, over what comes after, and a click on an option chooses it", () => {
  const said: string[] = [];
  open(() => jsx("div", { id: "page", children: [
    jsx("div", { id: "top" }), jsx("select", { onInput: (e: { value?: string }) => said.push("input " + e.value), onChange: (e: { value?: string }) => said.push("change " + e.value), children: FRUITS() }),
    jsx("button", { onClick: () => said.push("button"), children: "behind" }),
  ] }), CSS + "button{display:block;width:200px;height:200px}", (screen) => {
    const at = select(screen), height = at[3]!;
    tap(screen, at);
    expect(isOpen(screen)).toBe(true);
    const list = box(screen, screen.selects!.list);
    expect(list.slice(0, 3)).toEqual([at[0]!, at[1]! + height, at[2]!]);
    // Open, it is as wide as shut.
    expect(select(screen)).toEqual(at);
    expect(option(screen, 1)[1]!).toBeGreaterThan(option(screen, 0)[1]!);
    tap(screen, option(screen, 2));
    expect([isOpen(screen), said, shown(screen)]).toEqual([true, [], "abacate"]);
    tap(screen, option(screen, 1));
    expect([isOpen(screen), said, shown(screen)]).toEqual([false, ["input b", "change b"], "banana bem grande"]);
    // A click beside the list shuts it and is nothing to what is behind.
    tap(screen, at);
    tap(screen, [250, 150, 2, 2]);
    expect([isOpen(screen), said.length]).toEqual([false, 2]);
    tap(screen, [50, at[1]! + 100, 2, 2]);
    expect(said[2]).toBe("button");
  });
});

test("with `value` the app says which one it shows", () => {
  const value = signal("m"), asked: string[] = [];
  let takes = false;
  open(() => jsx("div", { id: "page", children: jsx("select", { value, onChange: (e: { value?: string }) => { asked.push(e.value!); if (takes) value.set(e.value!); }, children: FRUITS() }) }), CSS, (screen) => {
    expect(shown(screen)).toBe("manga");
    tap(screen, select(screen));
    tap(screen, option(screen, 0));
    expect([asked, shown(screen)]).toEqual([["a"], "manga"]);
    takes = true;
    tap(screen, select(screen));
    tap(screen, option(screen, 0));
    expect([asked, shown(screen)]).toEqual([["a", "a"], "abacate"]);
    value.set("b");
    screen.settle();
    expect(shown(screen)).toBe("banana bem grande");
  });
});

test("in what was scrolled, at the bottom of the window, the list goes by where the <select> is seen and opens upward", () => {
  open(() => jsx("div", { id: "page", children: jsx("div", { id: "scroller", children: [jsx("div", { className: "tall" }), jsx("select", { children: FRUITS() }), jsx("div", { className: "tall" })] }) }),
    CSS + "#scroller{height:400px;overflow:auto} .tall{height:450px}", (screen) => {
      screen.wheel(100, 200, 0, 100);
      frame(screen, 300);
      const at = select(screen), y = at[1]! - 100;
      expect(y).toBeGreaterThan(340);
      tap(screen, [at[0]!, y, at[2]!, at[3]!]);
      const list = box(screen, screen.selects!.list);
      expect([list[0], list[1]! + list[3]!]).toEqual([at[0]!, y]);
    });
});

test("by keys: Enter and the arrows open, move and choose; Escape leaves it as it was; letters go to the option that starts with them", () => {
  const said: string[] = [];
  open(() => jsx("div", { id: "page", children: [jsx("select", { autoFocus: true, onChange: (e: { value?: string }) => said.push(e.value!), children: FRUITS() }), jsx("input", {})] }), CSS, (screen) => {
    expect(screen.focus?.element?.tagName).toBe("select");
    screen.key(KEY_DOWN, 0);
    expect([isOpen(screen), shown(screen)]).toEqual([true, "abacate"]);
    screen.key(KEY_DOWN, 0);
    screen.key(KEY_DOWN, 0);
    screen.key(KEY_ENTER, 0);
    expect([isOpen(screen), said, shown(screen)]).toEqual([false, ["m"], "manga"]);
    screen.key(KEY_ENTER, 0);
    screen.key(KEY_DOWN, 0);
    screen.key(KEY_ESCAPE, 0);
    expect([isOpen(screen), said.length, shown(screen)]).toEqual([false, 1, "manga"]);
    screen.insert(" ");
    expect(isOpen(screen)).toBe(true);
    screen.insert("b");
    screen.key(KEY_TAB, 0);
    expect([isOpen(screen), said, screen.focus?.element?.tagName]).toEqual([false, ["m", "b"], "input"]);
    screen.setFocus(all(screen, "select")[0], true);
    clock += 2000;
    frame(screen);
    screen.insert("a");
    expect([isOpen(screen), said, shown(screen)]).toEqual([false, ["m", "b", "a"], "abacate"]);
  });
});

test("a list longer than the window scrolls by wheel, by finger and by keys, and what is taken is what is seen", () => {
  const said: string[] = [], many = Array.from({ length: 60 }, (_, i) => fruit("" + i, "fruit " + i));
  open(() => jsx("div", { id: "page", children: [jsx("select", { onChange: (e: { value?: string }) => said.push(e.value!), children: many }), jsx("div", { style: { height: 900 } })] }), CSS, (screen) => {
    tap(screen, select(screen));
    const [x, y, , high] = box(screen, screen.selects!.list) as [number, number, number, number], row = option(screen, 0)[3]!;
    const list = () => screen.tree.placeOf(all(screen, "select")[0]!.node + 1)!, seen = (at: number): string => screen.holderOf(screen.at(x + 20, at))!.element!.props.value as string;
    expect([high, seen(y + 1)]).toEqual([400 - y, "0"]);
    screen.wheel(x + 20, y + 40, 0, row * 10);
    frame(screen);
    expect([list().y / PX, seen(y + 1)]).toEqual([row * 10, "10"]);
    screen.pointer(POINTER_DOWN, 1, x + 20, y + 300, clock, false);
    for (let i = 1; i <= 10; i++) { frame(screen); screen.pointer(POINTER_MOVE, 1, x + 20, y + 300 - (row * 5 + 8) * i / 10, clock, false); }
    frame(screen, 300);
    screen.pointer(POINTER_UP, 1, x + 20, y + 300 - row * 5 - 8, clock, false);
    for (let i = 0; i < 10; i++) frame(screen);
    expect([Math.round(list().y / PX), isOpen(screen), said, screen.tree.places[0]!.y]).toEqual([row * 15, true, [], 0]);
    for (let i = 0; i < 60; i++) screen.key(KEY_DOWN, 0);
    frame(screen);
    expect(seen(y + high - 2)).toBe("59");
    screen.pointer(POINTER_DOWN, 1, x + 20, y + high - 2, clock, false);
    screen.pointer(POINTER_UP, 1, x + 20, y + high - 2, clock + 20, false);
    frame(screen, 300);
    expect([isOpen(screen), said]).toEqual([false, ["59"]]);
  });
});

test("a disabled one does not open, and groups have their label over their options", () => {
  open(() => jsx("div", { id: "page", children: [
    jsx("select", { disabled: true, children: FRUITS() }),
    jsx("select", { children: [jsx("optgroup", { label: "frutas", children: FRUITS() }), jsx("optgroup", { label: "nada", disabled: true, children: fruit("x", "xuxu") })] }),
  ] }), CSS, (screen) => {
    tap(screen, select(screen, 0));
    expect(isOpen(screen)).toBe(false);
    const shut = select(screen, 1);
    tap(screen, shut);
    expect(select(screen, 1)).toEqual(shut);
    const first = addressOf(all(screen, "option")[4]!.node), group = box(screen, first - mem.readI32(first, N_UP) * NODE);
    expect(option(screen, 4)[1]!).toBeGreaterThanOrEqual(group[1]! + 18);
    // The options of a group are indented under its label.
    expect(option(screen, 4)[0]!).toBeCloseTo(group[0]! + 14.8, 0);
    tap(screen, option(screen, 8));
    expect([isOpen(screen), shown(screen, 1)]).toEqual([true, "abacate"]);
  });
});

test("in a modal it is over the modal, and the scroll of the page behind does not move", () => {
  open(() => jsx("div", { id: "page", children: jsx("dialog", { open: true, modal: true, children: jsx("select", { children: FRUITS() }) }) }), CSS, (screen) => {
    const at = select(screen);
    tap(screen, at);
    expect(box(screen, screen.selects!.list)[1]).toBe(at[1]! + at[3]!);
    tap(screen, option(screen, 3));
    expect([isOpen(screen), shown(screen)]).toEqual([false, "manga"]);
  });
});

test("a child that its parent takes out of the flow by a state is placed", () => {
  open(() => jsx("div", { id: "page", children: jsx("div", { className: "m", onClick: () => {}, children: jsx("div", { className: "s", onClick: () => {} }) }) }),
    "#page{height:400px} .m{height:20px} .s{width:10px;height:10px} .m:hover .s{position:absolute;top:100px;left:50px;width:22px}", (screen) => {
      screen.pointer(POINTER_MOVE, 1, 5, 5, clock, true);
      frame(screen, 300);
      const child = screen.tree.places.find((p) => p.element?.props.className === "s")!;
      expect(box(screen, addressOf(child.node))).toEqual([50, 100, 22, 10]);
    });
});

const suggestion = (value: string, more: Record<string, unknown> = {}) => jsx("option", { value, ...more });
const BROWSERS = () => jsx("datalist", { id: "browsers", children: [suggestion("Chrome"), suggestion("Firefox", { label: "raposa" }), suggestion("Chromium", { disabled: true }), suggestion("Safari")] });
const written = (screen: Screen): string => ntuiInputDisplayText(screen.focus!.field);
// Which options the open list has: one that is not shown keeps the numbers it had.
const listed = (screen: Screen): boolean[] => all(screen, "option").map((p) => screen.selects!.list !== 0 && (mem.readI32(styleOf(addressOf(p.node)), S_FLAGS) & F_NONE) === 0);
const field = (screen: Screen): number[] => box(screen, addressOf(all(screen, "input")[0]!.node));

test("an <input list> opens the options of its <datalist> under it, and they are narrowed by what is written", () => {
  const said: string[] = [];
  open(() => jsx("div", { id: "page", children: [
    jsx("div", { id: "top" }),
    jsx("input", { list: "browsers", onInput: (e: { value?: string }) => said.push("input " + e.value), onChange: (e: { value?: string }) => said.push("change " + e.value) }),
    jsx("button", { onClick: () => said.push("button"), children: "behind" }),
    BROWSERS(),
  ] }), CSS + "input{display:block;width:120px} button{display:block;width:200px;height:200px}", (screen) => {
    const at = field(screen), below = all(screen, "button")[0]!;
    const button = box(screen, addressOf(below.node));
    // Shut, the <datalist> takes no room.
    expect(button[1]).toBe(at[1]! + at[3]!);
    tap(screen, at);
    expect(isOpen(screen)).toBe(true);
    expect(screen.focus?.element?.tagName).toBe("input");
    expect(listed(screen)).toEqual([true, true, false, true]);
    // Under the field, at least as wide, over what comes after, which does not move.
    expect(option(screen, 0)[1]).toBeGreaterThanOrEqual(at[1]! + at[3]!);
    expect(option(screen, 0)[2]).toBeGreaterThanOrEqual(at[2]!);
    expect(box(screen, addressOf(below.node))).toEqual(button);
    // The value or the label has what is written, whatever the case.
    screen.insert("r");
    frame(screen);
    // Chrome, Firefox, Chromium and Safari all have an r.
    expect(listed(screen)).toEqual([true, true, false, true]);
    screen.insert("ap");
    frame(screen);
    // "rap" is only in the label of Firefox.
    expect(listed(screen)).toEqual([false, true, false, false]);
    tap(screen, option(screen, 1));
    expect(isOpen(screen)).toBe(false);
    expect(written(screen)).toBe("Firefox");
    expect(screen.focus?.element?.tagName).toBe("input");
    expect(said).toEqual(["input r", "input rap", "input Firefox", "change Firefox"]);
  });
});

test("the arrows go over the suggestions, Enter takes one, Escape and a press elsewhere close the list", () => {
  const said: string[] = [];
  open(() => jsx("div", { id: "page", children: [
    jsx("input", { list: "browsers", onChange: (e: { value?: string }) => said.push("change " + e.value) }),
    jsx("button", { onClick: () => said.push("button"), children: "behind" }),
    BROWSERS(),
  ] }), CSS + "input{display:block;width:120px} button{display:block;margin-top:300px;width:200px;height:50px}", (screen) => {
    tap(screen, field(screen));
    expect(isOpen(screen)).toBe(true);
    screen.key(KEY_ESCAPE, 0);
    frame(screen);
    expect(isOpen(screen)).toBe(false);
    expect(screen.focus?.element?.tagName).toBe("input");
    screen.key(KEY_DOWN, 0);
    frame(screen);
    expect(isOpen(screen)).toBe(true);
    screen.key(KEY_DOWN, 0);
    screen.key(KEY_DOWN, 0);
    // The one that is off is passed over.
    screen.key(KEY_DOWN, 0);
    screen.key(KEY_ENTER, 0);
    frame(screen);
    expect(written(screen)).toBe("Safari");
    expect(isOpen(screen)).toBe(false);
    expect(said).toEqual(["change Safari"]);
    // What is written now narrows it to that one.
    tap(screen, field(screen));
    expect(listed(screen)).toEqual([false, false, false, true]);
    // A press beside it closes it, and is still a press on what is there.
    tap(screen, box(screen, addressOf(all(screen, "button")[0]!.node)));
    expect(isOpen(screen)).toBe(false);
    expect(said).toEqual(["change Safari", "button"]);
    // Nothing matches: no list.
    tap(screen, field(screen));
    screen.insert("zz");
    frame(screen);
    expect(isOpen(screen)).toBe(false);
  });
});

test("a field whose value the app holds keeps its suggestions open as it is written again", () => {
  // Read in the body: each letter writes the whole component again, the <datalist> with it.
  const written = signal("");
  open(() => jsx("div", { id: "page", children: [
    jsx("input", { list: "names", value: written.get(), onInput: (e: { value?: string }) => written.set(e.value ?? "") }),
    jsx("datalist", { id: "names", children: [suggestion("ana"), suggestion("antonio"), suggestion("bia")] }),
    jsx("div", { children: written.get() }),
  ] }), CSS + "input{display:block;width:120px}", (screen) => {
    tap(screen, field(screen));
    screen.insert("a");
    frame(screen);
    screen.insert("n");
    frame(screen);
    expect(isOpen(screen)).toBe(true);
    expect(listed(screen)).toEqual([true, true, false]);
  });
});

test("a page that goes away with a list open leaves nothing of it to the next one", () => {
  const free = CSS + "#free{position:absolute;top:100px;left:20px}";
  open(() => jsx("div", { id: "page", children: jsx("select", { children: FRUITS() }) }), CSS, (screen) => {
    tap(screen, select(screen));
    expect(isOpen(screen)).toBe(true);
  });
  // The next page has a node out of the flow where the list was: it goes by its own style.
  for (let before = 0; before < 8; before++) {
    open(() => jsx("div", { id: "page", children: [...Array.from({ length: before }, () => jsx("div", {})), jsx("div", { id: "free", children: "x" })] }), free, (screen) => {
      expect(box(screen, addressOf(screen.tree.places[0]!.node) + (2 + before) * NODE).slice(0, 2)).toEqual([20, 100]);
    });
  }
});

test("a change outside of a <select> of 1,000 options looks at none of them, and one inside it shows", () => {
  const said = signal("antes"), name = signal("dois"), shut = signal(false), extra = signal(false);
  const many = Array.from({ length: 1000 }, (_, i) => fruit("v" + i, "opção " + i));
  open(() => jsx("div", { id: "page", children: [
    jsx("p", { children: said }),
    jsx("select", { children: many }),
    jsx("select", { defaultValue: "b", children: [fruit("a", "um"), jsx("option", { value: "b", children: name })] }),
    jsx(() => jsx("select", { children: extra.get() ? [fruit("x", "xis")] : [fruit("y", "ipsilon"), fruit("x", "xis")] }), {}),
    jsx(() => jsx("fieldset", { disabled: shut.get(), children: jsx("select", { children: [fruit("a", "um")] }) }), {}),
  ] }), CSS, (screen) => {
    const before = optionsLooked;
    said.set("depois");
    frame(screen);
    expect(optionsLooked).toBe(before);
    name.set("três");
    frame(screen);
    expect([shown(screen, 0), shown(screen, 1), shown(screen, 2)]).toEqual(["opção 0", "três", "ipsilon"]);
    expect(optionsLooked - before).toBeLessThan(20);
    extra.set(true);
    frame(screen);
    expect(shown(screen, 2)).toBe("xis");
    shut.set(true);
    frame(screen);
    expect(shown(screen, 3)).toBe("um");
    expect(optionsLooked - before).toBeLessThan(20);
  });
});

test("a value that a signal changes shows, and a <select> that is off shows the first option that is not off itself", () => {
  const said = signal("b");
  const option = (value: string, more: Record<string, boolean> = {}): UINode => jsx("option", { value, children: value + "!", ...more });
  open(() => jsx("div", { id: "page", children: [jsx("select", { value: said, children: [option("a"), option("b"), option("c")] }),
    jsx("select", { id: "off", disabled: true, children: [jsx("optgroup", { label: "g", disabled: true, children: option("x") }), option("y", { disabled: true }), option("z")] })] }), CSS, (screen) => {
    expect([shown(screen, 0), shown(screen, 1)]).toEqual(["b!", "z!"]);
    said.set("c");
    frame(screen);
    expect([shown(screen, 0), shown(screen, 1)]).toEqual(["c!", "z!"]);
  });
});
