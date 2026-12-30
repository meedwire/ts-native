// The pages of an app with more than one window. They share every table, the letters and the pictures, and one of them is at work at a time: each has
// a part of the table of nodes of its own, and what there is one of (what is written, how far each box is scrolled) goes with the page.
// Only an app that opens a window has this.
import { ntuiInputSwap, NTUI_NOT_TYPING, type NtuiTyping } from "../input/text-editing.ts";
import type { Stylesheet } from "@meedwire/ts-native-ui-css";
import { looksTurnOf, nodeEnd, seatNodes, shareLooks, startsLooks } from "./compose";
import { forgetRegion } from "./memory";
import { newBook, shareBooks, type Screen } from "./screen";
import type { StyleBook } from "./styles";
import { NODE, nodeTable } from "./tables";

// Of the 2^20 nodes, each window has as many as this from the end on, and the first page has the others.
const ROOM = 1 << 17, ALL = 1 << 20;
export const MOST_SEATS = 6;

export interface Seat { base: number; top: number; screen: Screen | undefined; typing: NtuiTyping }

const first: Seat = { base: 1, top: 1, screen: undefined, typing: NTUI_NOT_TYPING };
const seats: Seat[] = [];
let atWork = first;

// The styles of the last sizes a window had. One that opens as another did, or beside it, has its styles ready and adds none.
const MOST_BOOKS = 8;
interface KeptBook { sheet: Stylesheet; width: number; height: number; dark: boolean; turn: number; book: StyleBook }
const kept: KeptBook[] = [];
function bookOf(sheet: Stylesheet, width: number, height: number, dark: boolean): StyleBook | undefined {
  // What is about to start over is not for keeping.
  if (startsLooks()) return undefined;
  const turn = looksTurnOf(), at = kept.findIndex((one) => one.turn === turn && one.width === width && one.height === height && one.dark === dark && one.sheet === sheet);
  const found = at < 0 ? { sheet, width, height, dark, turn, book: newBook(sheet, width, height, dark) } : kept[at]!;
  if (at >= 0) kept.splice(at, 1); else if (kept.length === MOST_BOOKS) kept.pop();
  kept.unshift(found);
  return found.book;
}

/** The page of the window the app starts with. */
export function firstSeat(screen: Screen | undefined): Seat { first.screen = screen; return first; }
/** A place for the page of one more window, undefined when there are too many. Its screen is made after `takeSeat`. */
export function openSeat(): Seat | undefined {
  for (let i = 1; i <= MOST_SEATS; i++) {
    const base = ALL - i * ROOM;
    if (seats.some((one) => one.base === base)) continue;
    const seat: Seat = { base, top: base, screen: undefined, typing: NTUI_NOT_TYPING };
    seats.push(seat);
    shareLooks(letOthersGo);
    shareBooks(bookOf);
    return seat;
  }
  return undefined;
}
function letOthersGo(): void {
  for (const seat of [first, ...seats]) {
    const tree = seat.screen?.tree;
    if (seat === atWork || tree === undefined || tree.loose) continue;
    tree.letGo();
    tree.loose = true;
  }
}
/** What is done to a page from here on is done to the one of this window. */
export function takeSeat(seat: Seat): void {
  if (seat === atWork) return;
  atWork.top = (nodeEnd() - nodeTable) / NODE;
  atWork.typing = ntuiInputSwap(seat.typing);
  atWork = seat;
  seatNodes(seat.base, seat.top);
  const screen = seat.screen;
  if (screen === undefined) return;
  if (screen.tree.loose) screen.again();
  screen.tree.showScrolls();
}
/** The page is gone, with all it had. */
export function closeSeat(seat: Seat): void {
  const back = atWork === seat ? first : atWork, screen = seat.screen;
  if (screen !== undefined) {
    takeSeat(seat);
    screen.leave();
  }
  takeSeat(back);
  forgetRegion(nodeTable + seat.base * NODE, ROOM * NODE);
  seats.splice(seats.indexOf(seat), 1);
  if (seats.length === 0) shareLooks(undefined);
}
