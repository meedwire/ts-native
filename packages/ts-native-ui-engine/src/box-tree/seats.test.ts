import { expect, test } from "bun:test";
import { hasChangedWatchers, signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { mem } from "native:mem";
import { ntuiInputGetValue } from "../input/text-editing";
import { looksFull, looksTurnOf, nodeEnd } from "./compose";
import { newStyle, styleCountOf } from "./tables";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { rasterize } from "./raster";
import { MOST_SEATS, closeSeat, firstSeat, openSeat, takeSeat, type Seat } from "./seats";
import { KEY_TAB, POINTER_DOWN, POINTER_UP, Screen, shareBooks } from "./screen";

const ROOM = 4096, out = reserveRegion(ROOM * QUAD), none = { width: 1, height: 1, data: new Uint8Array(1) };
const CSS = parse("#page{height:300px;background:#fff}.row{height:20px;color:#112233}.on{background:#f80}#list{height:120px;overflow-y:auto}input{height:20px;width:100px}dialog{width:100px;height:40px;background:#0f0}");
const W = 240, H = 300;
function pixels(screen: Screen): number {
  const data = rasterize(out, screen.paint(out, ROOM), W, H, none, [255, 255, 255]);
  let hash = 7;
  for (let i = 0; i < data.length; i++) hash = (Math.imul(hash, 31) + data[i]!) | 0;
  return hash;
}
// What a page is made of: the same numbers are the same page.
class Model {
  rows = signal<number[]>([1, 2, 3]);
  word = signal("a");
  lit = signal(0);
  open = signal(false);
  constructor(readonly name: string, readonly both: { get(): number }) {}
  app = (): UINode => jsx("div", { id: "page", children: [
    jsx("div", { className: "row", children: [this.name, " ", this.word.get(), " ", this.both.get()] }),
    jsx("input", { id: "f" + this.name, value: this.word.get(), onInput: (e: { value?: string }) => this.word.set(e.value ?? "") }),
    jsx("div", { id: "list", children: this.rows.get().map((n) => jsx("div", { key: String(n), className: n === this.lit.get() ? "row on" : "row", children: this.name + n })) }),
    this.open.get() ? jsx("dialog", { open: true, modal: true, children: this.word.get() }) : null,
  ] });
}
function same(seed: number): string {
  let state = seed;
  const any = (n: number): number => { state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff; return (state >> 8) % n; };
  const both = signal(0), models = [new Model("A", both), new Model("B", both)];
  const make = (m: Model): Screen => new Screen(jsx(m.app, {}), CSS, W, H, 1);
  const seats: Seat[] = [firstSeat(undefined), openSeat()!, openSeat()!], screens = models.map((m, i) => { takeSeat(seats[i]!); const s = make(m); seats[i]!.screen = s; return s; }), did: string[] = [];
  let now = 0, next = 10;
  try {
    for (let step = 0; step < 40; step++) {
      const which = any(2), m = models[which]!, s = screens[which]!, what = any(10);
      takeSeat(seats[which]!);
      did.push(m.name + what);
      const rows = m.rows.get();
      if (what === 0) m.rows.set([...rows, next++, next++]);
      else if (what === 1) m.rows.set(rows.filter((_, i) => i !== 1));
      else if (what === 2) m.rows.set([next++, ...rows].reverse());
      else if (what === 3) m.lit.set(rows[any(Math.max(1, rows.length))] ?? 0);
      else if (what === 4) both.set(both.get() + 1);
      else if (what === 5) m.word.set("w" + any(50));
      else if (what === 6) m.open.set(!m.open.get());
      else if (what === 7) { s.frame(now); s.wheel(50, 80, 0, any(2) === 0 ? 30 : -30); }
      else if (what === 9) { s.resize(W, H + 1, 1); s.resize(W, H, 1); }
      else { s.pointer(POINTER_DOWN, 0, 20, 30, now, true); s.pointer(POINTER_UP, 0, 20, 30, now, true); s.insert("z"); s.key(KEY_TAB, 0); }
      now += 500;
      // The one that did not ask goes first in half of them.
      for (const at of any(2) === 0 ? [0, 1] : [1, 0]) { takeSeat(seats[at]!); screens[at]!.frame(now); screens[at]!.frame(now + 400); }
      now += 500;
      if (step % 4 !== 3) continue;
      for (let at = 0; at < 2; at++) {
        const live = screens[at]!, list = live.tree.places.find((p) => p.element?.id === "list")!;
        takeSeat(seats[at]!);
        const got = pixels(live), y = list.y;
        takeSeat(seats[2]!);
        // With styles of its own: what the two share wrongly would show in it too.
        const shelf = shareBooks(undefined), alone = make(models[at]!);
        shareBooks(shelf);
        const other = alone.tree.places.find((p) => p.element?.id === "list")!;
        alone.frame(0);
        if (alone.tree.scrollTo(other, 0, y)) return `seed ${seed} step ${step} ${models[at]!.name}: scroll ${did.join(" ")}`;
        alone.changed();
        alone.frame(3000);
        const want = pixels(alone), word = live.tree.places.length === alone.tree.places.length;
        alone.tree.unmount();
        if (!word) return `seed ${seed} step ${step} ${models[at]!.name}: places ${did.join(" ")}`;
        if (got !== want && live.focus === undefined && list.bars === 0) return `seed ${seed} step ${step} ${models[at]!.name}: pixels ${did.join(" ")}`;
      }
    }
  } catch (error) { return `seed ${seed}: ${error instanceof Error ? (error.stack ?? "").split("\n").slice(0, 5).join(" | ").replaceAll(process.cwd(), "") : ""} ${did.join(" ")}`; } finally { takeSeat(seats[0]!); screens[0]!.leave(); closeSeat(seats[1]!); closeSeat(seats[2]!); }
  return "";
}
test("two pages alive are each what it is alone", () => {
  const bad: string[] = [];
  for (let seed = Number(process.env.FROM ?? 1), end = seed + Number(process.env.SEEDS ?? 4); seed < end; seed++) { const r = same(seed); if (r !== "") bad.push(r); }
  expect(bad).toEqual([]);
});

// A page in a window of its own, with its first frame.
function openPage(app: () => UINode): Seat {
  const seat = openSeat()!;
  takeSeat(seat);
  seat.screen = new Screen(jsx(app, {}), CSS, W, H, 1);
  seat.screen.frame(0);
  return seat;
}
test("a window that opens and closes gives back all it had", () => {
  const model = new Model("A", signal(0)), main = new Screen(jsx(model.app, {}), CSS, W, H, 1), first = firstSeat(main);
  main.frame(0);
  const before = pixels(main), own = nodeEnd();
  let top = 0;
  for (let i = 0; i < 100; i++) {
    const seat = openPage(new Model("B", signal(0)).app);
    if (i === 0) top = nodeEnd();
    expect(nodeEnd()).toBe(top);
    takeSeat(first);
    closeSeat(seat);
  }
  expect([nodeEnd(), pixels(main)]).toEqual([own, before]);
  main.tree.unmount();
});
test("a window that opens as another did takes its styles, also after they started over", () => {
  const main = new Screen(jsx(new Model("A", signal(0)).app, {}), CSS, W, H, 1), first = firstSeat(main), app = new Model("B", signal(0)).app;
  main.frame(0);
  const once = (): number => { const seat = openPage(app), seen = pixels(seat.screen!); takeSeat(first); closeSeat(seat); main.frame(0); return seen; };
  const seen = once(), styles = styleCountOf();
  for (let i = 0; i < 20; i++) expect(once()).toBe(seen);
  expect(styleCountOf()).toBe(styles);
  const turn = looksTurnOf();
  main.resize(W + 10, H, 1);
  expect([looksTurnOf(), once()]).toEqual([turn + 1, seen]);
  const left = openPage(app);
  takeSeat(first);
  while (!looksFull()) newStyle();
  main.frame(0);
  expect(looksTurnOf()).toBe(turn + 2);
  takeSeat(left);
  left.screen!.frame(0);
  expect(pixels(left.screen!)).toBe(seen);
  takeSeat(first);
  closeSeat(left);
  main.tree.unmount();
});
test("of two windows with the same styles, what moves in one does not move the other", () => {
  const css = parse("@keyframes go{from{margin-left:0}to{margin-left:100px}}#page{height:300px;background:#fff}.box{width:40px;height:40px;background:#f80;transition:background-color 1s linear}.on{background:#08f}.go{animation:go 1s linear infinite}.box:hover{height:60px}");
  const states = [signal("box"), signal("box")], app = (at: number) => (): UINode => jsx("div", { id: "page", children: [jsx("div", { className: states[at]!.get() })] });
  const make = (at: number): Screen => new Screen(jsx(app(at), {}), css, W, H, 1), main = make(0), first = firstSeat(main), seat = openSeat()!;
  main.frame(0);
  takeSeat(seat);
  const other = seat.screen = make(1);
  other.frame(0);
  const still = pixels(other), seen: number[] = [], alone: number[] = [];
  const steps = (screen: Screen, to: number[], own: Seat, beside?: () => void): void => {
    for (const [now, name] of [[1000, "box go"], [1250, "box go"], [1500, "box go"], [1600, "box on"], [2000, "box on"], [3000, "box on"], [3100, "box"], [3500, "box"], [5000, "box"]] as const) {
      takeSeat(own);
      states[0]!.set(name);
      if (now === 2000) screen.pointer(0, 0, 10, 10, now, true);
      screen.frame(now);
      to.push(pixels(screen));
      beside?.();
    }
  };
  steps(main, seen, first, () => { takeSeat(seat); other.frame(9000); expect(pixels(other)).toBe(still); });
  takeSeat(first);
  closeSeat(seat);
  main.tree.unmount();
  const shelf = shareBooks(undefined), own = make(0);
  shareBooks(shelf);
  own.frame(0);
  steps(own, alone, first);
  expect(new Set(seen).size).toBeGreaterThan(5);
  expect(seen).toEqual(alone);
  own.tree.unmount();
});
test("there is an end to the windows, and a place that was left is taken again", () => {
  const all = Array.from({ length: MOST_SEATS }, () => openSeat()!);
  expect(openSeat()).toBeUndefined();
  closeSeat(all[2]!);
  expect(openSeat()?.base).toBe(all[2]!.base);
  for (const seat of all) if (seat !== all[2]) closeSeat(seat);
  closeSeat(all[2]!);
});
test("what is written in one window stays in it", () => {
  const a = new Model("A", signal(0)), b = new Model("B", signal(0)), main = new Screen(jsx(a.app, {}), CSS, W, H, 1), first = firstSeat(main);
  const write = (screen: Screen, text: string): void => {
    screen.pointer(POINTER_DOWN, 0, 20, 30, 100, true);
    screen.pointer(POINTER_UP, 0, 20, 30, 100, true);
    screen.insert(text);
    screen.frame(200);
  };
  main.frame(0);
  write(main, "x");
  const seat = openPage(b.app);
  write(seat.screen!, "y");
  takeSeat(first);
  main.insert("z");
  expect([ntuiInputGetValue(main.focus!.field), a.word.get(), b.word.get()]).toEqual(["axz", "axz", "ay"]);
  takeSeat(seat);
  seat.screen!.insert("w");
  expect([ntuiInputGetValue(seat.screen!.focus!.field), b.word.get()]).toEqual(["ayw", "ayw"]);
  takeSeat(first);
  closeSeat(seat);
  main.tree.unmount();
});
test("a page is late only when something of the app changed, and not after its frame", () => {
  const both = signal(0), main = new Screen(jsx(new Model("A", both).app, {}), CSS, W, H, 1), first = firstSeat(main);
  main.frame(0);
  const seat = openPage(new Model("B", both).app), other = seat.screen!;
  const late = (): boolean[] => [main.late || hasChangedWatchers(), other.late || hasChangedWatchers()];
  takeSeat(first);
  main.frame(10);
  expect(late()).toEqual([false, false]);
  both.set(1);
  expect(late()).toEqual([true, true]);
  main.frame(20);
  expect(late()).toEqual([false, true]);
  takeSeat(seat);
  expect(other.frame(20)).toBe(true);
  expect(late()).toEqual([false, false]);
  takeSeat(first);
  closeSeat(seat);
  main.tree.unmount();
});
