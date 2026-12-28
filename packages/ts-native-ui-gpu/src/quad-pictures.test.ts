// The pictures of a page, with a disk and a network of the test: which ones are asked for, when, how large, and what happens when one does not come.
import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import type { UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { pictureUploads, pictures, wantedPictures, type PictureFile } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { PictureReader, type GotPicture } from "./quad-pictures.ts";

const quads = reserveRegion(4000 * QUAD), CSS = ".list { height: 200px; overflow-y: auto; } .row { height: 50px; } .photo { display: block; width: 40px; height: 40px; } .large { width: 180px; height: 180px; } .gap { height: 900px; }";
interface Ask { source: string; got: GotPicture }
interface World { screen: Screen; reader: PictureReader; asks: Ask[]; opened: { source: string; bytes: number; most: number }[]; later: { ms: number; run: () => void }[]; frame(): void }

// Every file is WIDE x TALL and is decoded by the next look.
function world(page: UINode, wide = 1000, tall = 800, network = true): World {
  pictureUploads.length = 0;
  wantedPictures.length = 0;
  const asks: Ask[] = [], opened: World["opened"] = [], later: World["later"] = [];
  const reader = new PictureReader({
    open: (source, bytes, side): PictureFile | undefined => {
      const most = side(wide, tall);
      opened.push({ source, bytes: bytes?.length ?? -1, most });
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
