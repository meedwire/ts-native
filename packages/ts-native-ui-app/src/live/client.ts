// The part of an app that takes changes while it runs (`documentation/reference/HOT_RELOAD.md`). Only what `ts-native dev` builds has it.
//
// It goes to a port of this same computer (a phone gets there through its cable) and gives one half of the key of the session. Who is
// there has to answer with the other half before anything else is read. Each message is a line, "<what> <argument> <bytes>", and its bytes.
import "native:string";
import { foreign } from "native:ffi";
import type { usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { setInterval } from "native:timers";
import { getRouterState, push, replace, signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { channelOf, closeWire, leaveApp, loadCode, openWire, readWire, writeWire } from "./wire";

const liveC = foreign.lib("c");
const liveRoom = liveC.fn<(bytes: usize) => usize>("malloc");
const liveForget = liveC.fn<(at: usize) => void>("free");
const liveText = liveC.fn<(at: usize, end: utf8) => string>("strcat");

export interface LiveApp {
  // "port:says:hears", the port and the two halves of the key: what it says, and what it has to hear. Or a file with it (`wire.ts`).
  channel: string;
  // After code was loaded: it takes its place, and the page is made again.
  applied: () => void;
  sheet: (sheet: string, rules: string, words: string[], numbers: number[]) => void;
}

const LOOK = 16, AGAIN = 60, PIECE = 1 << 16, MOST = 1 << 28;
// What the person who develops has to read, over the page: an error of the compiler, or why the app is on its way to start again.
const said = signal(""), saidIsError = signal(false);
let app: LiveApp | undefined, socket = -1, wait = 0, trusted = false, line = "", piece = 0, from = 0, until = 0, body = 0, bodySize = 0, bodyHas = 0, patches = 0;
let what = "", argument = "", port = 0, says = "", hears = "";
const encoder = new TextEncoder();

function tell(text: string): void { writeWire(socket, text + "\n", encoder.encode(text).length + 1); }
function say(text: string, error: boolean): void { saidIsError.set(error); said.set(text); }
function drop(): void {
  if (socket >= 0) closeWire(socket);
  if (body !== 0) liveForget(body);
  socket = -1;
  body = 0;
  line = "";
  from = 0;
  until = 0;
  trusted = false;
  wait = AGAIN;
}
function take(own: LiveApp): void {
  if (what === "patch") {
    const why = loadCode(body, bodySize, "ntui-live-" + port + "-" + argument);
    if (why !== "") { say(why, true); tell("failed " + argument + " " + why.split("\n").join(" ")); return; }
    patches = Number(argument);
    own.applied();
  } else if (what === "sheet") {
    const parts = liveText(body, "").split("\u0002"), numbers: number[] = [];
    for (const text of (parts[3] ?? "").split(",")) if (text !== "") numbers.push(Number(text));
    own.sheet(parts[0] ?? "", parts[1] ?? "", (parts[2] ?? "").split("\u0001"), numbers);
  } else if (what === "say") say(liveText(body, ""), argument === "error");
  else if (what === "route") tell("route " + getRouterState().stack.join("\u0001"));
  else if (what === "go") liveText(body, "").split("\u0001").forEach((path, at) => { if (at === 0) replace(path); else push(path); });
  else if (what === "leave") leaveApp();
  tell("done " + what + " " + argument);
}
function takeLine(): void {
  const parts = line.split(" ");
  line = "";
  if (!trusted) {
    if (parts[0] === hears && parts.length === 1) trusted = true; else drop();
    return;
  }
  what = parts[0] ?? "";
  argument = parts[1] ?? "";
  bodySize = Number(parts[2] ?? "0");
  if (!(bodySize >= 0 && bodySize <= MOST)) { drop(); return; }
  bodyHas = 0;
  body = liveRoom(bodySize + 1);
  mem.writeU8(body, bodySize, 0);
}
function look(): void {
  const own = app;
  if (own === undefined) return;
  if (socket < 0) {
    wait -= 1;
    if (wait > 0) return;
    wait = AGAIN;
    socket = openWire(port, piece);
    if (socket < 0) return;
    tell(says + " " + patches);
  }
  for (;;) {
    if (body !== 0 && bodyHas === bodySize) {
      take(own);
      if (body !== 0) liveForget(body);
      body = 0;
      continue;
    }
    if (from === until) {
      const came = readWire(socket, piece, PIECE);
      if (came < 0) return;
      if (came === 0) { drop(); return; }
      from = 0;
      until = came;
    }
    if (body !== 0) {
      const bytes = Math.min(bodySize - bodyHas, until - from);
      mem.copy(body + bodyHas, piece + from, bytes);
      bodyHas += bytes;
      from += bytes;
      continue;
    }
    while (from < until) {
      const byte = mem.readU8(piece, from);
      from += 1;
      if (byte === 10) { takeLine(); break; }
      // Nobody that this is for writes such a line.
      if (line.length > 256) { drop(); break; }
      line += String.fromCharCode(byte);
    }
    if (socket < 0) return;
  }
}
export function startLive(given: LiveApp): void {
  const parts = channelOf(given.channel).split(":");
  port = Number(parts[0] ?? "0");
  // Nobody develops it now.
  if (!(port > 0) || parts.length !== 3) return;
  says = parts[1] ?? "";
  hears = parts[2] ?? "";
  app = given;
  piece = liveRoom(PIECE);
  setInterval(look, LOOK);
}

// The page as it is, and over it what there is to read.
export function LivePage({ page }: { page: UINode }): UINode {
  const text = said.get();
  const color = saidIsError.get() ? "#8f1d1d" : "#1f3a5f";
  // One shape always: a page that changed its place would lose what it holds.
  return jsx(Fragment, { children: [page, text === "" ? null : jsx("div", {
    style: { position: "fixed", left: 0, right: 0, bottom: 0, padding: "12px 16px", backgroundColor: color, color: "#ffffff", fontSize: 13, lineHeight: "18px", zIndex: 2147483000 },
    children: text.split("\n").map((row) => jsx("div", { children: row === "" ? " " : row })),
  })] });
}
