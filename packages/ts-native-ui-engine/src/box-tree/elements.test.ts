// What an element of HTML does by itself, without the app: what of it shows, and what a person does with it.
import { expect, test } from "bun:test";
import { mem } from "native:mem";
import { signal, type UIElement, type UINode, type UIProps, type UIToggleEvent } from "@meedwire/ts-native-ui";
import { parse } from "@meedwire/ts-native-ui-css";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { barName } from "./gauge";
import { useLegends } from "./legend";
import { KEY_ENTER, KEY_TAB, POINTER_DOWN, POINTER_UP, Screen, setLinks } from "./screen";
import { N_H, N_W, N_X, N_Y, PX } from "./tables";
import { P_ELEMENT, addressOf } from "./tree";

useLegends();

function open(app: () => UINode, css: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse("#root{width:300px} " + css), 300, 300, 1);
  screen.frame(1000);
  try { run(screen); } finally { screen.tree.unmount(); }
}
// Where the box of an id is, in the box around it.
function boxOf(screen: Screen, id: string): number[] {
  const place = screen.tree.places.find((one) => one.kind === P_ELEMENT && one.element?.id === id);
  if (place === undefined) return [];
  return [N_X, N_Y, N_W, N_H].map((field) => mem.readI32(addressOf(place.node), field) / PX);
}

test("a disabled <fieldset> turns off the controls inside of it", () => {
  const off = signal(true), did: string[] = [], add = (what: string) => (): void => { did.push(what); };
  const Inner = (): UINode => jsx("div", { children: [
    jsx("button", { id: "press", className: "in", onClick: add("press") }), jsx("input", { id: "write", className: "in", onFocus: add("focus") }),
    jsx("input", { id: "own", className: "in", disabled: true }), jsx("input", { id: "tick", type: "checkbox", className: "in" }),
  ] });
  const Set = (): UINode => jsx("fieldset", { disabled: off.get(), className: "in-set", children: jsx(Inner, {}) });
  const App = (): UINode => jsx("div", { id: "root", children: [jsx(Set, {}), jsx("button", { id: "out", className: "in", onClick: add("out") })] });
  open(App, "fieldset{padding:0;border:0;margin:0} .in{display:block;margin:0;padding:0;border:0;height:20px;width:100px} :disabled.in{width:50px} :enabled.in{height:30px} fieldset:disabled{padding-top:10px}", (screen) => {
    const press = (y: number): void => { screen.pointer(POINTER_DOWN, 1, 10, y, 2000, false); screen.pointer(POINTER_UP, 1, 10, y, 2020, false); screen.frame(3000); };
    const sizes = (): number[][] => ["press", "write", "own", "tick", "out"].map((id) => boxOf(screen, id).slice(2));
    expect(sizes()).toEqual([[50, 20], [50, 20], [50, 20], [50, 20], [100, 30]]);
    press(20); press(40); press(80);
    screen.key(KEY_TAB, 0);
    expect([did, screen.focus]).toEqual([[], undefined]);
    off.set(false);
    screen.frame(4000);
    expect(sizes()).toEqual([[100, 30], [100, 30], [50, 20], [100, 30], [100, 30]]);
    press(10); press(40);
    expect(did.splice(0)).toEqual(["press", "focus"]);
    off.set(true);
    screen.frame(5000);
    expect(sizes()).toEqual([[50, 20], [50, 20], [50, 20], [50, 20], [100, 30]]);
    screen.insert("x");
    press(20);
    expect(did).toEqual([]);
  });
});

test("the <legend> that starts a <fieldset> is on its top border, and the content goes under it", () => {
  const named = signal(true), tall = signal(""), did: string[] = [];
  const Set = (): UINode => jsx("fieldset", { id: "set", disabled: true, onClick: (): void => {}, children: [
    named.get() ? jsx("legend", { id: "legend", onClick: (): void => {}, className: tall.get(), children: jsx("button", { id: "press", onClick: (): void => { did.push("legend"); } }) }) : null,
    jsx("button", { id: "in", onClick: (): void => { did.push("in"); } }),
  ] });
  const App = (): UINode => jsx("div", { id: "root", children: jsx(Set, {}) });
  open(App, "fieldset{margin:0;border:2px solid;padding:10px} legend{padding:0;width:40px;height:20px} .tall{height:30px} button{display:block;margin:0;padding:0;border:0;width:30px;height:12px}", (screen) => {
    const boxes = (): number[][] => ["set", "legend", "in"].map((id) => boxOf(screen, id));
    expect(boxes()).toEqual([[0, 0, 300, 54], [12, 0, 40, 20], [12, 30, 30, 12]]);
    // What is in the legend of a fieldset that is off is not off with it.
    for (const y of [6, 36]) { screen.pointer(POINTER_DOWN, 1, 20, y, 2000, false); screen.pointer(POINTER_UP, 1, 20, y, 2020, false); screen.frame(3000); }
    expect(did).toEqual(["legend"]);
    tall.set("tall");
    screen.frame(4000);
    expect(boxes()).toEqual([[0, 0, 300, 64], [12, 0, 40, 30], [12, 40, 30, 12]]);
    named.set(false);
    screen.frame(5000);
    expect([boxOf(screen, "set"), boxOf(screen, "in")]).toEqual([[0, 0, 300, 36], [12, 12, 30, 12]]);
    named.set(true);
    screen.frame(6000);
    expect(boxes()).toEqual([[0, 0, 300, 64], [12, 0, 40, 30], [12, 40, 30, 12]]);
  });
});

test("open and hidden follow the app", () => {
  const on = signal(false), away = signal(false), nothing = (): void => {};
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("dialog", { id: "dialog", onClick: nothing, open: on.get(), children: jsx("div", { className: "in" }) }),
    jsx("p", { id: "words", onClick: nothing, hidden: away.get(), className: "in" }),
    jsx("div", { id: "last", onClick: nothing, className: "in" }),
  ] });
  open(App, ".in{width:50px;height:20px;margin:0}", (screen) => {
    expect([boxOf(screen, "dialog")[3], boxOf(screen, "last")[1]]).toEqual([0, 20]);
    on.set(true);
    away.set(true);
    screen.frame(1016);
    expect([boxOf(screen, "dialog"), boxOf(screen, "last")[1]]).toEqual([[106, 0, 88, 58], 0]);
    on.set(false);
    away.set(false);
    screen.frame(1032);
    expect([boxOf(screen, "dialog")[3], boxOf(screen, "last")[1]]).toEqual([0, 20]);
  });
});

test("a link goes to its address after what the app does with the click", () => {
  const did: string[] = [];
  setLinks((address) => { did.push(address); });
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("a", { id: "one", onClick: () => {}, href: "/orders", onClick: () => { did.push("click"); }, className: "in", children: jsx("b", { children: "Orders" }) }),
    jsx("a", { id: "two", href: "https://example.com/", className: "in", children: "Out" }),
    jsx("a", { id: "none", className: "in", children: "Only a place" }),
  ] });
  open(App, ".in{display:block;width:100px;height:20px} a:link{height:30px} a:any-link:hover{height:40px} a:not([href]){height:10px}", (screen) => {
    const click = (y: number, at: number): void => { screen.pointer(POINTER_DOWN, 1, 10, y, at, false); screen.pointer(POINTER_UP, 1, 10, y, at + 20, false); screen.frame(at + 400); };
    expect(["one", "two"].map((id) => boxOf(screen, id)[3])).toEqual([30, 30]);
    click(10, 2000);
    expect(did.splice(0)).toEqual(["click", "/orders"]);
    click(40, 3000);
    expect(did.splice(0)).toEqual(["https://example.com/"]);
    click(65, 4000);
    expect(did).toEqual([]);
    // By the keyboard, too: the text without an address is not a stop.
    screen.key(KEY_TAB, 0);
    screen.key(KEY_TAB, 0);
    expect(screen.key(KEY_ENTER, 0)).toBe(true);
    expect(did.splice(0)).toEqual(["https://example.com/"]);
    screen.key(KEY_TAB, 0);
    screen.key(KEY_ENTER, 0);
    expect(did.splice(0)).toEqual(["click", "/orders"]);
  });
});

test("the browser draws a link in blue, and in red while it is pressed", () => {
  setLinks(() => {});
  const App = (): UINode => jsx("div", { id: "root", children: jsx("a", { id: "one", onClick: () => {}, href: "/", children: "Words" }) });
  const seen = (css: string): string[] => {
    const out: string[] = [];
    open(App, "a{display:block;height:20px}" + css, (screen) => {
      const place = screen.tree.places.find((one) => one.element?.id === "one")!, now = (): void => { out.push("#" + (place.inside.style.ink & 0xffffff).toString(16).padStart(6, "0")); };
      now();
      screen.pointer(POINTER_DOWN, 1, 10, 10, 2000, true);
      screen.frame(2000);
      now();
    });
    return out;
  };
  // The lowest byte is the red one.
  expect(seen("")).toEqual(["#ee0000", "#0000ff"]);
  expect(seen("a{color:#00ff00}")).toEqual(["#00ff00", "#00ff00"]);
});

test("a bar is as full as its value says, in the color of how good it is", () => {
  const value = signal(0.25), onClick = (): void => {};
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("progress", { id: "one", onClick: () => {}, onClick, value }), jsx("progress", { id: "two", onClick, value: 30, max: 40, className: "tall" }), jsx("meter", { id: "three", onClick, value: 5, min: 0, max: 10, low: 6, optimum: 9 }),
  ] });
  open(App, "#root>*{display:block} .tall{height:30px;width:200px}", (screen) => {
    expect(["one", "two", "three"].map((id) => boxOf(screen, id).slice(2))).toEqual([[160, 16], [200, 30], [80, 16]]);
    const name = (id: string): string => barName(screen.tree.places.find((one) => one.element?.id === id)!.element!);
    expect(["one", "two", "three"].map(name)).toEqual(["progress 2500", "progress 7500", "fair 5000"]);
    value.set(3);
    screen.frame(3000);
    expect(name("one")).toBe("progress 10000");
  });
});

test("the bar of a <meter> is good, fair or poor as the HTML standard says", () => {
  const of = (props: UIProps): string => barName(jsx("meter", props) as UIElement);
  expect(of({ value: 0.6 })).toBe("good 6000");
  expect([1, 5, 9].map((value) => of({ value, max: 10, low: 3, high: 8, optimum: 9 }))).toEqual(["poor 1000", "fair 5000", "good 9000"]);
  expect([1, 5, 9].map((value) => of({ value, max: 10, low: 3, high: 8, optimum: 1 }))).toEqual(["good 1000", "fair 5000", "poor 9000"]);
  expect([1, 5, 9].map((value) => of({ value, max: 10, low: 3, high: 8 }))).toEqual(["fair 1000", "good 5000", "fair 9000"]);
  expect([of({ value: 5, min: 9, max: 2 }), of({ value: "x" }), of({ value: -4, min: -8, max: 0 })]).toEqual(["good 0", "good 0", "good 5000"]);
});

test("a <details> opens and closes with its <summary>", () => {
  const did: string[] = [], onClick = (): void => {}, more = signal(20);
  const Inner = (): UINode => jsx("div", { id: "inner", onClick, style: { height: more.get() + "px" } });
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("details", { id: "one", onClick: () => {}, onToggle: (e: UIToggleEvent) => { did.push(e.open ? "open" : "closed"); }, children: [
      jsx("summary", { id: "head", children: "More" }), "loose words", jsx("div", { id: "in", onClick, className: "in" }), jsx(Inner, {}), jsx("input", { style: { display: "none" } }),
    ] }),
    jsx("div", { id: "last", onClick, className: "in" }),
    jsx("details", { style: { height: "0px" }, children: [jsx("summary", { id: "second", style: { display: "none" } }), jsx("input", {})] }),
  ] });
  open(App, ".in{height:10px} summary{height:20px;line-height:20px} #one{line-height:20px} details[open]{padding-top:5px} details[open]>summary{height:30px} details:not([open]) + #last{height:15px}", (screen) => {
    const click = (y: number, at: number): void => { screen.pointer(POINTER_DOWN, 1, 50, y, at, false); screen.pointer(POINTER_UP, 1, 50, y, at + 20, false); screen.frame(at + 400); };
    expect([boxOf(screen, "one")[3], boxOf(screen, "last")]).toEqual([20, [0, 20, 300, 15]]);
    click(10, 2000);
    expect([boxOf(screen, "one")[3], boxOf(screen, "in").slice(1), boxOf(screen, "inner").slice(1), boxOf(screen, "last")]).toEqual([85, [55, 300, 10], [65, 300, 20], [0, 85, 300, 10]]);
    // Not from what is inside.
    click(60, 3000);
    // Neither what is not shown nor what a closed one has takes the focus.
    for (let i = 0; i < 3; i++) { screen.key(KEY_TAB, 0); expect(screen.focus?.element?.id).toBe("head"); }
    screen.key(KEY_ENTER, 0);
    screen.frame(4000);
    more.set(50);
    screen.frame(4100);
    expect(boxOf(screen, "last")[1]).toBe(20);
    screen.insert(" ");
    screen.frame(5000);
    expect(boxOf(screen, "last")[1]).toBe(115);
    expect(did).toEqual(["open", "closed", "open"]);
  });
});

test("what a person opened stays open while the app says the same", () => {
  const app = signal(false), other = signal(0);
  const App = (): UINode => { other.get(); return jsx("div", { id: "root", children: jsx("details", { id: "one", onClick: () => {}, open: app.get(), children: [jsx("summary", { id: "head", className: "in" }), jsx("p", { className: "in" })] }) }); };
  open(App, ".in{height:10px;margin:0}", (screen) => {
    const now = (): number => { screen.frame(3000); return boxOf(screen, "one")[3]!; };
    screen.click(screen.tree.places.find((one) => one.element?.id === "head")!.node, 0, 0);
    expect(now()).toBe(20);
    other.set(1);
    expect(now()).toBe(20);
    app.set(true);
    expect(now()).toBe(20);
    app.set(false);
    expect(now()).toBe(10);
  });
});

test("the field that loses the focus is told before the click, and the click finds what that wrote", () => {
  const text = signal("old"), did: string[] = [], shown = signal(true);
  const Save = (): UINode => { const now = text.get(); return shown.get() ? jsx("button", { id: "save", className: "in", onClick: () => { did.push("saved " + now); } }) : null; };
  const Extra = (): UINode => (text.get() === "new" ? jsx("div", { id: "extra", className: "in" }) : null);
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("input", { id: "write", className: "in", onFocus: () => { did.push("focus"); }, onBlur: () => { did.push("blur"); text.set("new"); } }), jsx(Extra, {}), jsx(Save, {}),
  ] });
  open(App, ".in{display:block;margin:0;padding:0;border:0;height:20px;width:100px}", (screen) => {
    let at = 2000;
    const press = (y: number, mouse: boolean): void => { at += 1000; screen.pointer(POINTER_DOWN, 1, 10, y, at, mouse); screen.pointer(POINTER_UP, 1, 10, y, at + 20, mouse); screen.frame(at + 400); };
    for (const mouse of [false, true]) {
      text.set("old");
      screen.frame(at + 500);
      press(10, mouse); press(30, mouse);
      expect([mouse, did.splice(0)]).toEqual([mouse, ["focus", "blur", "saved new"]]);
    }
  });
  // What the blur takes away gets no click.
  const Gone = (): UINode => jsx("div", { id: "root", children: [jsx("input", { id: "write", className: "in", onBlur: () => shown.set(false) }), jsx(Save, {})] });
  open(Gone, ".in{display:block;margin:0;padding:0;border:0;height:20px;width:100px}", (screen) => {
    for (const y of [10, 30]) { screen.pointer(POINTER_DOWN, 1, 10, y, 9000 + y, false); screen.pointer(POINTER_UP, 1, 10, y, 9001 + y, false); }
    expect(did).toEqual([]);
  });
});

test("any element with `tabIndex` takes the focus", () => {
  const did: string[] = [], note = (what: string) => (): void => { did.push(what); };
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("button", { id: "plain", className: "in", onClick: note("plain") }),
    jsx("button", { id: "button", className: "in", tabIndex: 0, onClick: note("button") }),
    jsx("button", { className: "in", tabIndex: 0, disabled: true }),
    jsx("div", { id: "box", className: "in", tabIndex: 0, onFocus: note("in"), onBlur: note("out"), onClick: note("box"), children: jsx("div", { id: "deep", children: jsx("button", { id: "inner", className: "half", onClick: note("inner") }) }) }),
    jsx("div", { id: "touch", className: "in", tabIndex: -1 }),
  ] });
  open(App, ".in,.half{display:block;height:20px;margin:0} .half{height:10px;width:100px} div:focus{height:30px} div:focus-visible{height:40px}", (screen) => {
    let at = 2000;
    const click = (x: number, y: number): void => { at += 1000; screen.pointer(POINTER_DOWN, 1, x, y, at, true); screen.pointer(POINTER_UP, 1, x, y, at + 20, true); screen.frame(at + 400); };
    const now = (): string | undefined => screen.focus?.element?.id;
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 3; i++) { screen.key(KEY_TAB, 0); seen.push(now()); }
    expect(seen).toEqual(["button", "box", "button"]);
    screen.key(KEY_ENTER, 0);
    screen.insert(" ");
    expect(did).toEqual(["in", "out", "button", "button"]);
    // Neither Enter nor the space presses what is not a control.
    screen.key(KEY_TAB, 0);
    did.length = 0;
    expect(screen.key(KEY_ENTER, 0)).toBe(false);
    screen.insert(" ");
    expect(did).toEqual([]);
    screen.frame(2000);
    expect(boxOf(screen, "box")[3]).toBe(40);
    // A click gives the focus without the line, to the closest one that takes it; a button takes it for itself, and has none here.
    click(200, 110);
    expect([now(), boxOf(screen, "touch")[3], boxOf(screen, "box")[3]]).toEqual(["touch", 30, 20]);
    click(200, 65);
    expect([now(), boxOf(screen, "box")[3]]).toEqual(["box", 30]);
    click(50, 65);
    expect(now()).toBe(undefined);
    // One as a block is as wide as what is in it, not as the page.
    click(5, 30);
    expect(now()).toBe("button");
    expect(did).toEqual(["out", "in", "box", "out", "inner", "button"]);
  });
});

test("a <wbr> lets a line break where it is, and shows nothing", () => {
  const App = (): UINode => jsx("div", { id: "root", children: [
    jsx("div", { id: "whole", onClick: () => {}, className: "narrow", children: ["abcdefgh", "ijklmnop"] }),
    jsx("div", { id: "broken", onClick: () => {}, className: "narrow", children: ["abcdefgh", jsx("wbr", {}), "ijklmnop"] }),
    jsx("div", { id: "wide", onClick: () => {}, children: ["abcdefgh", jsx("wbr", {}), "ijklmnop"] }),
    jsx("div", { id: "one", onClick: () => {}, children: "abcdefghijklmnop" }),
    jsx("div", { id: "kept", onClick: () => {}, className: "narrow", children: ["abcdefgh", jsx("wbr", {}), "ijklmnop"] }),
    jsx("div", { id: "alone", onClick: () => {}, children: jsx("wbr", {}) }),
  ] });
  open(App, "div{line-height:20px;font-size:16px} .narrow{width:80px} #wide,#one{width:max-content} #kept{white-space:nowrap}", (screen) => {
    expect([boxOf(screen, "whole")[3], boxOf(screen, "broken")[3], boxOf(screen, "wide")[3]]).toEqual([20, 40, 20]);
    expect(boxOf(screen, "wide")[2]).toBe(boxOf(screen, "one")[2]!);
    expect([boxOf(screen, "kept")[3], boxOf(screen, "alone")[3]]).toEqual([40, 0]);
  });
});
