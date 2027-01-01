// The pictures of a page, with a disk and a network of the test: which ones are asked for, when, how large, and what happens when one does not come.
import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import { computed, signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { pictureUploads, pictures, wantedPictures, type PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { PictureReader, type GotPicture } from "./quad-pictures.ts";

const quads = reserveRegion(4000 * QUAD), CSS = ".list { height: 200px; overflow-y: auto; } .row { height: 50px; } .photo { display: block; width: 40px; height: 40px; } .large { width: 180px; height: 180px; } .gap { height: 900px; }";
interface Ask { source: string; got: GotPicture }
interface World { screen: Screen; reader: PictureReader; asks: Ask[]; opened: { source: string; bytes: number; most: number }[]; later: { ms: number; run: () => void }[]; frame(): void }

// What the last picture was opened from.
let given: Uint8Array | undefined;
// Every file is WIDE x TALL and is decoded by the next look.
function world(page: UINode, wide = 1000, tall = 800, network = true): World {
  pictureUploads.length = 0;
  wantedPictures.length = 0;
  const asks: Ask[] = [], opened: World["opened"] = [], later: World["later"] = [];
  const reader = new PictureReader({
    open: (source, bytes, side): PictureFile | undefined => {
      const most = side(wide, tall);
      opened.push({ source, bytes: bytes?.length ?? -1, most });
      given = bytes;
      if (bytes !== undefined && bytes.length === 0) return undefined;
      const k = most / Math.max(wide, tall), across = Math.round(wide * k), down = Math.round(tall * k);
      return { width: wide, height: tall, across, down, room: across * down * 4, address: reserveRegion(across * down * 4), job: 0 };
    },
    state: () => 1,
    close: () => {},
  });
  if (network) reader.net = { get: (source, got) => { asks.push({ source, got }); }, later: (ms, run) => { later.push({ ms, run }); } };
  const screen = new Screen(page, parse(CSS), 200, 200, 2);
  let now = 0;
  const frame = (): void => {
    now += 16;
    if (screen.frame(now)) screen.paint(quads, 4000);
    reader.look(screen);
  };
  return { screen, reader, asks, opened, later, frame };
}
const url = (name: string): string => "https://photos.test/" + name;
const photo = (name: string, more: Record<string, string> = {}): UINode => jsx("img", { className: "photo", src: url(name), ...more });
const picture = (name: string): (typeof pictures)[number] => pictures.find((one) => one.source === url(name))!;
const bytes = new Uint8Array(3);

test("a picture of the network is downloaded, opened from its bytes and shown", () => {
  const w = world(photo("a.png"));
  w.frame();
  expect(w.asks.map((ask) => ask.source)).toEqual([url("a.png")]);
  expect(w.opened).toEqual([]);
  // The page is still: only what arrives moves it.
  for (let i = 0; i < 5; i++) w.frame();
  expect(w.asks.length).toBe(1);
  expect(w.reader.busy).toBe(false);
  w.asks[0]!.got(bytes, "", false);
  expect(w.reader.news).toBe(true);
  w.frame();
  expect(w.opened.map((one) => one.bytes)).toEqual([3]);
  expect(picture("a.png").state).toBe(1);
  expect(pictureUploads.length).toBe(1);
});
test("only the pictures that were painted are asked for, six at a time, those on the screen first", () => {
  const rows = Array.from({ length: 200 }, (_, i) => jsx("div", { className: "row", children: photo("r" + i) }));
  const w = world(jsx("div", { className: "list", children: rows }));
  w.frame();
  // 200 px of rows of 50, and one or two near the edge: how far a shadow of any page goes is looked at too.
  const first = w.asks.map((ask) => ask.source);
  expect(first).toEqual(first.map((_, i) => url("r" + i)));
  expect([4, 5, 6]).toContain(first.length);
  w.screen.wheel(50, 50, 0, 1000);
  w.frame();
  w.frame();
  expect(w.asks.length).toBe(6);
  w.screen.wheel(50, 50, 0, 2000);
  w.frame();
  w.frame();
  expect(w.asks.length).toBe(6);
  w.asks[0]!.got(bytes, "", false);
  w.frame();
  // Row 60 is at the top now: the rows that went by wait.
  expect([58, 59, 60].map((i) => url("r" + i))).toContain(w.asks[6]!.source);
});
test("a picture is decoded for the size it has on the screen, and again when a larger box shows it", () => {
  const w = world(jsx("div", { children: [photo("s.png")] }));
  w.frame();
  w.asks[0]!.got(bytes, "", false);
  w.frame();
  // 40 px at 2x cover 80 of the 800: 100 of the 1000, and the next power of two.
  expect(w.opened[0]!.most).toBe(128);
  expect([picture("s.png").width, picture("s.png").height]).toEqual([1000, 800]);
  expect([pictureUploads[0]!.width, pictureUploads[0]!.height]).toEqual([128, 102]);
  const large = world(jsx("div", { children: [photo("s.png", { className: "large" })] }));
  large.frame();
  expect(large.asks.length).toBe(1);
  large.asks[0]!.got(bytes, "", false);
  large.frame();
  expect(large.opened[0]!.most).toBe(512);
  expect(pictureUploads.at(-1)!.drops).toBeGreaterThan(0);
});
test("one without a size of its own is decoded whole", () => {
  const w = world(jsx("img", { src: url("whole.png") }), 60, 30);
  w.frame();
  w.asks[0]!.got(bytes, "", false);
  w.frame();
  expect(w.opened[0]!.most).toBe(60);
});
test("the network that fails is tried again, later each time, and the picture takes the place of its text", () => {
  const told: string[] = [], w = world(jsx("img", { className: "photo", src: url("lost.png"), alt: "Pizza", onError: () => { told.push("error"); }, onLoad: () => { told.push("load"); } }));
  w.frame();
  w.asks[0]!.got(undefined, "the network did not answer", true);
  w.frame();
  w.frame();
  expect(picture("lost.png").state).toBe(-1);
  expect(told).toEqual(["error"]);
  expect(w.later.map((one) => one.ms)).toEqual([2000]);
  w.later[0]!.run();
  w.frame();
  expect(w.asks.length).toBe(2);
  w.asks[1]!.got(undefined, "the network did not answer", true);
  w.frame();
  expect(w.later.map((one) => one.ms)).toEqual([2000, 4000]);
  w.later[1]!.run();
  w.frame();
  w.asks[2]!.got(bytes, "", false);
  for (let i = 0; i < 3; i++) w.frame();
  expect(picture("lost.png").state).toBe(1);
  expect(told.at(-1)).toBe("load");
});
test("one that the server does not have, or that is no picture, is not asked for again", () => {
  const w = world(jsx("div", { children: [photo("404.png"), photo("text.png")] }));
  w.frame();
  w.asks[0]!.got(undefined, "the server answered 404", false);
  w.asks[1]!.got(new Uint8Array(0), "", false);
  w.frame();
  expect([picture("404.png").reason, picture("text.png").state]).toEqual(["the server answered 404", -1]);
  expect(w.later).toEqual([]);
});
test("a program without the network says so", () => {
  const w = world(photo("none.png"), 10, 10, false);
  w.frame();
  expect(picture("none.png").state).toBe(-1);
});
test("a picture of the app is opened at once and whole, painted or not", () => {
  const w = world(jsx("div", { className: "list", children: [jsx("div", { className: "gap" }), jsx("img", { className: "photo", src: "own.png" })] }));
  w.frame();
  expect(w.opened).toEqual([{ source: "own.png", bytes: -1, most: 1000 }]);
  expect(w.asks).toEqual([]);
});

test("a picture that is in its address is opened from the bytes there, whole, in a program without the network", () => {
  const png = [137, 80, 78, 71, 13, 10, 26, 10, 0, 255], source = "data:image/png;base64," + Buffer.from(png).toString("base64");
  const w = world(jsx("img", { className: "photo", src: source }), 1000, 800, false);
  w.frame();
  expect(w.opened).toEqual([{ source, bytes: png.length, most: 1000 }]);
  expect([...(given ?? [])]).toEqual(png);
  expect(pictures.find((one) => one.source === source)?.state).toBe(1);
});
test("one in its address that is not base64 shows its text", () => {
  const w = world(jsx("img", { className: "photo", src: "data:image/png,%89PNG", alt: "code" }));
  w.frame();
  expect(pictures.find((one) => one.source === "data:image/png,%89PNG")?.state).toBe(-1);
  expect(w.asks).toEqual([]);
});
test("where opening a file takes long, its size comes later: the page waits for it as for the download", () => {
  const w = world(photo("late.png"));
  const steps = [0, 2, 0, 1], file: PictureFile = { width: 0, height: 0, across: 0, down: 0, address: 0, room: 0, job: 1 }, disk = w.reader.disk;
  w.reader.disk = {
    open: () => file,
    state: () => {
      const step = steps.shift() ?? -1;
      if (step === 2) Object.assign(file, { width: 100, height: 50, across: 100, down: 50, address: reserveRegion(100 * 50 * 4), room: 100 * 50 * 4 });
      return step;
    },
    close: disk.close,
  };
  w.frame();
  w.asks[0]!.got(bytes, "", false);
  w.frame();
  expect([picture("late.png").width, w.reader.busy]).toEqual([0, true]);
  w.frame();
  expect([picture("late.png").width, picture("late.png").height, picture("late.png").state, w.reader.busy]).toEqual([100, 50, 0, true]);
  w.frame();
  expect(picture("late.png").state).toBe(0);
  w.frame();
  expect([picture("late.png").state, w.reader.busy]).toEqual([1, false]);
});

// What left the page: a page that shows one of two things, and the numbers of the textures that were dropped at a rest.
function leaving(w: World): (at: number) => number[] {
  // Those of the tests before have none.
  for (const old of pictures) old.covers = [];
  return (at) => {
    // The window has sent them all to the GPU by then.
    pictureUploads.length = 0;
    const gone: number[] = [];
    w.reader.leave(at, (image) => { gone.push(image); });
    return gone;
  };
}
test("a large picture of the app that left the page gives its texture back after a while, and comes back when it is shown", () => {
  const first = signal(true), w = world(jsx("div", { children: computed(() => first.get() ? jsx("img", { className: "photo", src: "big-of-the-app.png" }) : jsx("div", { className: "photo" })) }), 1200, 1000);
  const rest = leaving(w), big = (): (typeof pictures)[number] => pictures.find((one) => one.source === "big-of-the-app.png")!;
  for (let i = 0; i < 4; i++) w.frame();
  const image = big().covers[0]!.image;
  expect([w.opened.length, big().state]).toEqual([1, 1]);
  // It is on the page: it stays, however long nothing happens.
  expect([rest(1000), rest(90000)]).toEqual([[], []]);
  first.set(false);
  for (let i = 0; i < 3; i++) w.frame();
  expect([rest(100000), rest(129999), rest(130000)]).toEqual([[], [], [image]]);
  expect([big().state, big().width, big().covers.length]).toEqual([1, 1200, 0]);
  expect(rest(500000)).toEqual([]);
  // Nobody shows it: it is not read again.
  for (let i = 0; i < 3; i++) w.frame();
  expect(w.opened.length).toBe(1);
  first.set(true);
  for (let i = 0; i < 4; i++) w.frame();
  expect(w.opened.length).toBe(2);
  expect(big().covers[0]!.image).toBeGreaterThan(image);
  expect(w.reader.busy).toBe(false);
});
test("the small pictures of the app stay", () => {
  const first = signal(true), w = world(jsx("div", { children: computed(() => first.get() ? jsx("img", { className: "photo", src: "small-of-the-app.png" }) : jsx("div", { className: "photo" })) }), 200, 200);
  const rest = leaving(w);
  for (let i = 0; i < 4; i++) w.frame();
  first.set(false);
  for (let i = 0; i < 3; i++) w.frame();
  expect([rest(1000), rest(900000)]).toEqual([[], []]);
});
test("of the pictures of the network that were scrolled by, the last ones stay, and one that went is downloaded again", () => {
  const rows = Array.from({ length: 60 }, (_, i) => jsx("div", { className: "row", children: photo("far" + i, { className: "large" }) }));
  const w = world(jsx("div", { className: "list", children: rows }), 512, 512), rest = leaving(w);
  let answered = 0;
  const settle = (): void => {
    for (let i = 0; i < 12; i++) {
      w.frame();
      while (answered < w.asks.length) w.asks[answered++]!.got(bytes, "", false);
    }
  };
  for (let y = 0; y < 60; y += 1) { settle(); w.screen.wheel(50, 50, 0, 180); }
  settle();
  const there = (): number[] => rows.map((_, i) => i).filter((i) => (pictures.find((one) => one.source === url("far" + i))?.covers.length ?? 0) > 0);
  const before = there().length;
  // Each takes 1 MB, and 32 MB may stay besides those of the page.
  expect(before).toBeGreaterThan(40);
  const gone = rest(1000);
  expect(before - gone.length).toBeGreaterThanOrEqual(32);
  expect(before - gone.length).toBeLessThan(40);
  expect(there()[0]).toBeGreaterThan(10);
  expect(there().at(-1)).toBe(59);
  const asked = w.asks.length;
  for (let y = 0; y < 60; y += 1) w.screen.wheel(50, 50, 0, -180);
  settle();
  expect(w.asks.slice(asked).map((ask) => ask.source)).toContain(url("far0"));
  expect(there()).toContain(0);
});
test("one that went and does not come back shows its text and is tried again", () => {
  const first = signal(true), told: string[] = [], w = world(jsx("div", { children: computed(() => first.get() ? jsx("img", { className: "photo", src: url("back.png"), alt: "Pizza", onError: () => { told.push("error"); } }) : jsx("div", { className: "photo" })) }), 10, 10);
  const rest = leaving(w);
  w.frame();
  w.asks[0]!.got(bytes, "", false);
  for (let i = 0; i < 3; i++) w.frame();
  first.set(false);
  for (let i = 0; i < 3; i++) w.frame();
  w.reader.keepFar = 0;
  expect(rest(1000).length).toBe(1);
  first.set(true);
  for (let i = 0; i < 3; i++) w.frame();
  expect(w.asks.length).toBe(2);
  w.asks[1]!.got(undefined, "the network did not answer", true);
  for (let i = 0; i < 3; i++) w.frame();
  expect([picture("back.png").state, w.later.length]).toEqual([-1, 1]);
  // The app was told that it came: there is no error after that, as on the web.
  expect(told).toEqual([]);
});
