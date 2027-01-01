// Which pictures of the network are asked for, when, and what stays of them. Those that are on the screen go first, and then what is about to be
// seen. Only the program of an app that shows some has it: `far-pictures.ts` brings it, with what downloads them.
import "native:string";
import { picturesNear, scrolledBy } from "@meedwire/ts-native-ui-engine/box-tree/near";
import { paintings, stepOver, type Picture } from "@meedwire/ts-native-ui-engine/box-tree/pictures";
import type { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { PX } from "@meedwire/ts-native-ui-engine/box-tree/tables";
import type { PictureNet, PictureReader } from "./quad-pictures.ts";

// AGAIN: it may come if it is asked for later.
export type GotPicture = (bytes: Uint8Array | undefined, reason: string, again: boolean) => void;
export interface PictureSource { get(source: string, got: GotPicture): void; later(ms: number, run: () => void): void }

// How many are downloaded at a time from a server, as in a browser, and from all of them, and the ms until the first and the longest wait for a
// network that failed.
const TOGETHER = 6, ALL = 24, SOON = 2000, LATE = 60000;
// The bytes of the last downloads, as they came: a picture that lost its texture, or that has to be larger, is decoded from them.
const KEPT_CODED = 1 << 23;
// They are asked for before they are seen: in the next REACH px, as a browser does, and no more than AHEAD bytes of texels that nobody saw yet.
// They leave room for those on the screen: LATER at a time from a server. What is near is looked at again every EVERY px of scroll.
const REACH = 1250, AHEAD = 1 << 24, LATER = 4, EVERY = 200;
// What one whose size nobody knows may take.
const UNKNOWN_ROOM = 1 << 22;
// After all that is near: more than any distance and any painting.
const PASSED = 2 ** 40;

// Who an address is asked of.
function serverOf(source: string): string {
  const start = source.indexOf("//") + 2, end = source.indexOf("/", start);
  return end < 0 ? source.slice(start) : source.slice(start, end);
}
// How many bytes a box may need for its picture, before the size of the file is known: those of a square one that covers it.
function roomAhead(picture: Picture): number {
  const long = Math.max(picture.across, picture.down);
  if (long === 0 || long === Infinity) return UNKNOWN_ROOM;
  const side = stepOver(long);
  return side * side * 4;
}

// What is being done of a picture. LINE: it waits for its turn, GOING: it is on its way, CAME: no frame has seen it yet, MISSED: it did not come and
// nobody has seen its place, LOST: it did not come and is asked for again later.
const IDLE = 0, LINE = 1, GOING = 2, CAME = 3, MISSED = 4, LOST = 5;
interface Server { name: string; going: number }
// BYTES: as they came, of the last ones that were opened, and their SIZE while they are among those that are kept. TRIED: it was asked for again, and its text may still be there.
interface Held { picture: Picture; server: Server; step: number; bytes: Uint8Array | undefined; reason: string; again: boolean; tried: boolean; size: number }

// There is one line in a program, for all its windows. It is a module, and not a class: a
// field of an object takes seven times the code of a variable.
const lineHeld: Held[] = [], servers: Server[] = [];
// Those whose bytes are kept, the last one at the end, and how many bytes.
const coded: Held[] = [];
let lineSource: PictureSource | undefined, kept = 0, keep = KEPT_CODED, going = 0, wait = SOON, waiting = false;
// Something may be asked for again.
let lineRoom = false;
// How far the page was scrolled when it was last looked at, whether it MOVED far from there, and the bytes of those asked for and not seen.
let lineLooked = 0, moved = false, ahead = 0;
const line: PictureNet = { news: false, waits: false, arrive, due, look: lineLook, holds: lineHolds, decoded: lineDecoded };

export function farLineOf(from: PictureSource): PictureNet { lineSource = from; return line; }
// For a test: as in a program that starts, and how many bytes of those that came it keeps.
export function clearLine(keepCoded = KEPT_CODED): void {
  for (const list of [lineHeld, servers, coded]) list.splice(0);
  kept = going = lineLooked = ahead = 0;
  keep = keepCoded;
  wait = SOON;
  waiting = lineRoom = moved = line.news = line.waits = false;
}
function arrive(reader: PictureReader, screen: Screen): void {
  if (!line.news) return;
  line.news = false;
  for (const one of lineHeld) {
    if (one.step !== CAME) continue;
    one.step = IDLE;
    if (one.bytes !== undefined) { wait = SOON; lineOpen(reader, screen, one); continue; }
    reader.fail(screen, one.picture.id, one.reason, one.again);
    if (one.again && one.picture.state < 0) tryLater(reader, screen, one);
  }
}
// While no server has room for what is about to be seen, nothing would come of a look.
function due(screen: Screen): boolean {
  const again = lineRoom;
  lineRoom = false;
  if (!line.waits) return again;
  moved = Math.abs(scrolledBy(screen.tree) - lineLooked) >= EVERY * PX;
  if (moved && going < ALL) for (const server of servers) if (server.going < LATER) return true;
  return again;
}
function lineLook(reader: PictureReader, screen: Screen, wanted: Picture[]): void {
  lineLooked = scrolledBy(screen.tree);
  moved = false;
  picturesNear(screen.tree, screen.scale, REACH);
  for (const picture of wanted) {
    const one = holdOf(picture);
    if (one.step !== IDLE) continue;
    if (one.bytes === undefined) one.step = LINE; else lineOpen(reader, screen, one);
  }
  ahead = 0;
  line.waits = false;
  for (const one of lineHeld) {
    const picture = one.picture, state = picture.state, seen = picture.seen > 0;
    let step = one.step;
    if (step === MISSED && (state !== 0 || seen)) {
      step = state === 0 && one.again ? LINE : IDLE;
      one.step = step;
      if (step === IDLE) reader.fail(screen, picture.id, one.reason);
    }
    if (step === LINE || step === MISSED) line.waits = true;
    if (seen || picture.near === Infinity) continue;
    const cover = picture.covers[0];
    if (cover !== undefined) ahead = ahead + cover.room; else if (step === GOING || picture.asked > 0) ahead = ahead + roomAhead(picture);
  }
  fill();
}
// The app hears of it when somebody sees the place, as if it had been asked for then.
function lineHolds(picture: Picture, reason: string, again: boolean): boolean {
  if (!picture.far || picture.state !== 0 || picture.seen > 0) return false;
  const one = holdOf(picture);
  one.step = MISSED;
  one.reason = reason;
  one.again = again;
  line.waits = true;
  return true;
}
function lineDecoded(reader: PictureReader, screen: Screen, id: number, good: boolean): void {
  const one = lineHeld.find((other) => other.picture.id === id);
  if (one === undefined) return;
  if (!good) one.bytes = undefined;
  else if (one.tried) { one.tried = false; reader.tell(screen, (page): void => page.tree.showAgain(id)); }
}
function holdOf(picture: Picture): Held {
  const old = lineHeld.find((other) => other.picture === picture);
  if (old !== undefined) return old;
  const name = serverOf(picture.source);
  let server = servers.find((other) => other.name === name);
  if (server === undefined) { server = { name, going: 0 }; servers.push(server); }
  const one: Held = { picture, server, step: IDLE, bytes: undefined, reason: "", again: false, tried: false, size: 0 };
  lineHeld.push(one);
  return one;
}
function lineOpen(reader: PictureReader, screen: Screen, one: Held): void {
  const bytes = one.bytes;
  if (bytes === undefined || !reader.read(screen, one.picture, bytes)) { one.bytes = undefined; return; }
  if (one.size > 0) return;
  one.size = bytes.length;
  kept = kept + bytes.length;
  coded.push(one);
  while (kept > keep) {
    const old = coded.shift();
    if (old === undefined) return;
    kept = kept - old.size;
    old.size = 0;
    old.bytes = undefined;
  }
}
// Those of the last painting go first, then what is about to be seen, the nearest one before the others, and then what was scrolled by.
function fill(): void {
  while (going < ALL) {
    let best: Held | undefined, least = Infinity;
    for (const one of lineHeld) {
      if (one.step !== LINE) continue;
      const picture = one.picture, seen = picture.seen, near = picture.near, shown = seen === paintings;
      if (one.server.going >= (shown ? TOGETHER : LATER)) continue;
      if (seen === 0 && (moved || near === Infinity || ahead + roomAhead(picture) > AHEAD)) continue;
      const order = shown ? -1 : near < Infinity ? near : PASSED - seen;
      if (order < least) { best = one; least = order; }
    }
    if (best === undefined) return;
    if (best.picture.seen === 0) ahead = ahead + roomAhead(best.picture);
    download(best);
  }
}
// The next one goes as soon as one ends: the server does not wait for a frame.
function download(one: Held): void {
  const server = one.server;
  one.step = GOING;
  server.going = server.going + 1;
  going = going + 1;
  lineSource?.get(one.picture.source, (bytes, reason, again): void => {
    one.step = CAME;
    server.going = server.going - 1;
    going = going - 1;
    one.bytes = bytes;
    one.reason = reason;
    one.again = again;
    line.news = true;
    fill();
  });
}
function tryLater(reader: PictureReader, screen: Screen, lost: Held): void {
  lost.step = LOST;
  if (waiting) return;
  waiting = true;
  lineSource?.later(wait, (): void => {
    waiting = false;
    lineRoom = true;
    line.news = true;
    for (const one of lineHeld) if (one.step === LOST) {
      one.step = IDLE;
      one.tried = true;
      reader.tell(screen, (page): void => page.tree.pictureTried(one.picture.id));
    }
  });
  wait = Math.min(wait * 2, LATE);
}
