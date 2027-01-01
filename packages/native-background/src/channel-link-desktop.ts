// A computer may have more than one process of the app: its window, and the one of its service. Each process that listens has an address in the system,
// and who posts connects to all of them, once. Nobody asks from time to time: a thread sleeps in the system until something comes.
import { arrived, atEnd, events, listen, present, reach } from "./channel-line.ts";
import { frameOf, Frames, LARGEST, type Frame } from "./channel-frames.ts";
import { free, take } from "./channel-memory.ts";
import { PIECE, type Hears, type Line, type Link } from "./channel-types.ts";

/** How long a process that would end by itself waits for another that does not read. */
const GOODBYE = 2_000;
/** The same for one that was told to end (`process.exit`), in pauses of `PAUSE`. */
const LAST_PAUSES = 25, PAUSE = 10;

/** Another process that listens, and what it did not take yet. */
interface Peer { readonly process: number; readonly line: Line; greeted: boolean; queue: readonly Frame[]; sent: number; bytes: number }

let hears: Hears | undefined, peers: readonly Peer[] = [], callers: readonly { line: Line; frames: Frames }[] = [];
let isWaiting = false, isEndHeard = false, piece = 0;

function drop(peer: Peer): void {
  peer.line.hangUp();
  for (const { at } of peer.queue) free(at);
  peer.queue = [];
  peers = peers.filter((one) => one !== peer);
}
function owes({ line, queue }: Peer): boolean { return queue.length > 0 || line.isWriting(); }

/** If something moved. */
function serve(peer: Peer): boolean {
  const came = peer.line.readNow(piece);
  // It looked at us before it said hello, and we look at it now: any program of this person could have been listening at that address.
  if (came === undefined || !peer.greeted && came > 0 && !peer.line.isOurs()) {
    drop(peer);
    return true;
  }
  if (came > 0) peer.greeted = true;
  const [first] = peer.queue;
  if (!peer.greeted || first === undefined) return came > 0;
  const given = peer.line.writeNow(first.at + peer.sent, first.bytes - peer.sent);
  if (given === undefined) {
    drop(peer);
    return true;
  }
  peer.sent += given;
  if (peer.sent === first.bytes) {
    free(first.at);
    peer.queue = peer.queue.slice(1);
    peer.bytes -= first.bytes;
    peer.sent = 0;
  }
  return given > 0 || came > 0;
}

/** Does all that can be done now, until nothing moves: what is left makes `events.happens` answer. */
function look(): void {
  if (piece === 0) piece = take(PIECE);
  for (let moved = true; moved;) {
    moved = false;
    for (const peer of peers) moved = serve(peer) || moved;
    const hearer = hears;
    if (hearer === undefined) continue;
    const fresh = arrived();
    if (fresh.length > 0) callers = [...callers, ...fresh.map((line) => ({ line, frames: new Frames() }))];
    for (const caller of callers) {
      const came = caller.line.readNow(piece);
      if (came === 0) continue;
      moved = true;
      if (came !== undefined && caller.frames.addPiece(piece, came, hearer)) continue;
      caller.line.hangUp();
      caller.frames.drop();
      callers = callers.filter((one) => one !== caller);
    }
  }
}

/** While this waits the program stays open: for as long as someone listens, or until the others took what was posted. */
async function watch(): Promise<void> {
  if (isWaiting) return;
  isWaiting = true;
  while (hears !== undefined || peers.some(owes)) {
    const isInTime = await events.happens(hears === undefined ? GOODBYE : undefined);
    look();
    if (!isInTime && hears === undefined) for (const peer of peers) if (owes(peer)) drop(peer);
  }
  isWaiting = false;
}

// A message posted just before the end still goes to who reads it: only a process that does not answer in a quarter of a second loses it.
function finish(): void {
  for (let left = LAST_PAUSES; left > 0 && peers.some(owes); left--) {
    events.pause(PAUSE);
    look();
  }
  if (hears !== undefined) listen(false);
}
function hearEnd(): void {
  if (isEndHeard) return;
  isEndHeard = true;
  atEnd(finish);
}

export const link: Link = {
  tellOthers: (key: string, text: string): void => {
    // Who ended is let go first: the system may have given its number to a new one.
    look();
    const known = peers.map((peer) => peer.process), fresh = present().filter((one) => !known.includes(one));
    for (const process of fresh) {
      const line = reach(process);
      if (line !== undefined) peers = [...peers, { process, line, greeted: false, queue: [], sent: 0, bytes: 0 }];
    }
    if (peers.length === 0) return;
    for (const peer of peers) {
      const frame = frameOf(key, text);
      peer.queue = [...peer.queue, frame];
      peer.bytes += frame.bytes;
      // A process that stopped reading does not fill the memory of this one.
      if (peer.bytes > LARGEST) drop(peer);
    }
    hearEnd();
    look();
    void watch();
  },
  hear: (next: Hears | undefined): void => {
    const was = hears;
    hears = next;
    if ((was === undefined) === (next === undefined)) return;
    listen(next !== undefined);
    if (next === undefined) {
      for (const { line, frames } of callers) {
        line.hangUp();
        frames.drop();
      }
      callers = [];
      events.poke();
      return;
    }
    hearEnd();
    look();
    void watch();
  },
};
