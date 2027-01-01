// <input type="date"> and <input type="time">: the parts a person reads and writes, and the calendar or the clock that opens over the page, by the
// same list as a <select> (`select.ts`). Each field has two places of its own, its popup and its row of parts, written again from here: only
// what a person changed is composed again. The words of the language come with `useDates`, from the `Intl` of the app.
import "native:string";
import { Date } from "native:date";
import { mem } from "native:mem";
import { attributeOn, attributeText, fieldEvent, fieldHandler, type UIElement, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { SELECTOR_STATE_OPEN, type SelectorNode } from "@meedwire/ts-native-ui-css";
import { addMonths, dayNumber, dayOfMonth, dayText, daysInMonth, LAST_YEAR, monthOf, NO_DAY, NO_TIME, padded, parseDay, parseTime, timeText, weekdayOf, yearOf } from "./calendar";
import { addDefaults } from "./cascade";
import { fieldValue, setChooser, setFieldName, type Composer } from "./compose";
import { POINTER_DOWN, canEdit, setSegmented, setSelects, type Screen, type SelectLists } from "./screen";
import { chooses as choosesSelect, Selects, useSelects } from "./select";
import { B_LENDS, N_BITS, N_SPAN, N_Y, NODE } from "./tables";
import { P_SIGNAL, addressOf, type Place } from "./tree";
import type { StyleKind } from "./styles";
import {
  NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_KEY_DELETE, NTUI_INPUT_KEY_DOWN, NTUI_INPUT_KEY_END, NTUI_INPUT_KEY_ENTER, NTUI_INPUT_KEY_ESCAPE,
  NTUI_INPUT_KEY_HOME, NTUI_INPUT_KEY_LEFT, NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_KEY_TAB, NTUI_INPUT_KEY_UP,
} from "../input/text-editing";

// The words of the language: the months and the short names of the week days, the order of a date and what joins it, and, with a clock of 12
// hours, what is said before and after noon.
let months: string[] = [], weekdays: string[] = [], order = "mdy", between = "/", am = "", pm = "", yearHint = "yyyy", monday = false;

// DATE: 22 November 2023, as the language writes it with the numbers of two digits; LATE: 23:00 of its clock.
export function useDates(date: string, late: string, monthNames: string, dayNames: string): void {
  useSelects();
  months = monthNames.split(",");
  weekdays = dayNames.split(",");
  const day = date.indexOf("22"), month = date.indexOf("11"), year = date.indexOf("2023");
  order = year < day && year < month ? "ymd" : day < month ? "dmy" : "mdy";
  between = date.charAt(order === "ymd" ? 4 : 2);
  const space = late.indexOf(" ");
  pm = late.startsWith("23") || space < 0 ? "" : late.slice(space + 1);
  am = pm.replace("P", "A").replace("p", "a");
  const november = months[10]!;
  yearHint = november === "novembro" || november === "noviembre" ? "aaaa" : "yyyy";
  monday = november === "noviembre" || (november === "November" && order === "dmy");
  setSelects((screen: Screen): SelectLists => new Dates(screen));
  setChooser(chooses);
  setFieldName((e: UIElement): string => isSegmented(e) ? "date-field" : "input");
  // A click on what a field draws is a click on the field.
  setSegmented(isSegmented, (tag: string): boolean => tag.startsWith("date-"));
  addDefaults(DATE_STYLES);
}

// The kinds of part a field has, in the order of the language.
const DAY = 0, MONTH = 1, YEAR = 2, HOUR = 3, MINUTE = 4, HALF = 5;
function partsOf(clock: boolean): number[] {
  if (clock) return pm === "" ? [HOUR, MINUTE] : [HOUR, MINUTE, HALF];
  return order === "dmy" ? [DAY, MONTH, YEAR] : order === "mdy" ? [MONTH, DAY, YEAR] : [YEAR, MONTH, DAY];
}
function typeOf(e: UIElement): string { return e.tagName === "input" ? attributeText(e, "type") : ""; }
function isSegmented(e: UIElement): boolean { const type = typeOf(e); return type === "date" || type === "time"; }

// What a field holds, part by part, as it is read and written: year, month and day; or hour, minute and, with 12 hours, which half of the day.
// -1 is a part that nobody wrote.
let p0 = -1, p1 = -1, p2 = -1;
function fromText(clock: boolean, text: string): void {
  p0 = p1 = p2 = -1;
  if (clock) {
    const time = parseTime(text);
    if (time === NO_TIME) return;
    p0 = Math.floor(time / 60);
    p1 = time % 60;
    if (pm === "") return;
    p2 = p0 >= 12 ? 1 : 0;
    p0 = (p0 + 11) % 12 + 1;
  } else {
    const day = parseDay(text);
    if (day === NO_DAY) return;
    p0 = yearOf(day);
    p1 = monthOf(day);
    p2 = dayOfMonth(day);
  }
}
// The value of the parts, as HTML writes it; "" while one is missing or they make no date.
function partsText(clock: boolean): string {
  if (p0 < 0 || p1 < 0) return "";
  if (!clock) return p0 < 1 || p1 < 1 || p2 < 1 || p2 > daysInMonth(p0, p1) ? "" : dayText(dayNumber(p0, p1, p2));
  if (pm === "") return timeText(p0 * 60 + p1);
  return p2 < 0 ? "" : timeText((p0 % 12 + p2 * 12) * 60 + p1);
}
// The parts of a field: what the person wrote, or what the app gives it.
function read(place: Place): void {
  const e = place.element!;
  if (place.field.length === 0) { fromText(typeOf(e) === "time", fieldValue(e)); return; }
  const said = place.field.slice(1).split(",");
  p0 = Number(said[0]);
  p1 = Number(said[1]);
  p2 = Number(said[2]);
}
function valueOf(place: Place): string { read(place); return partsText(typeOf(place.element!) === "time"); }
// The bounds of `min` and `max`, that for a clock may go over midnight; a bound that is no date or time is none.
function dayFits(e: UIElement, day: number): boolean {
  const min = parseDay(attributeText(e, "min")), max = parseDay(attributeText(e, "max"));
  return (min === NO_DAY || day >= min) && (max === NO_DAY || day <= max);
}
function timeFits(e: UIElement, time: number): boolean {
  const min = parseTime(attributeText(e, "min")), max = parseTime(attributeText(e, "max"));
  if (min !== NO_TIME && max !== NO_TIME && min > max) return time >= min || time <= max;
  return (min === NO_TIME || time >= min) && (max === NO_TIME || time <= max);
}
function bounded(e: UIElement, day: number): number {
  const min = parseDay(attributeText(e, "min")), max = parseDay(attributeText(e, "max"));
  if (min !== NO_DAY && day < min) return min;
  return max !== NO_DAY && day > max ? max : day;
}
function today(): number { const now = new Date(); return dayNumber(now.getFullYear(), now.getMonth() + 1, now.getDate()); }

// The calendar and the clock: what each part of them is, is its tag, that only the sheet below knows.
const ICON_DATE = "M2 3h12v11H2zM2 6h12M5 1.5V4M11 1.5V4", ICON_TIME = "M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12zM8 5v3.5l2.5 1.5";
function icon(clock: boolean): UINode {
  const path = clock ? ICON_TIME : ICON_DATE;
  return jsx(clock ? "date-icon-clock" : "date-icon", { children: jsx("svg", { viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": "1.5", children: jsx("path", { d: path }) }) });
}
// The row of the parts of a field, `lit` the one that has the focus, -1 none. As in Chrome the field is as wide as the widest it can show, not as
// wide as what it shows: that is written, unseen, and the parts over it.
function row(clock: boolean, lit: number): UINode {
  const kinds = partsOf(clock), said: UINode[] = [];
  let widest = "";
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i]!, mark = kind === HALF ? " " : clock ? ":" : between;
    if (i > 0) { said.push(jsx("date-sep", { children: mark })); widest += mark; }
    widest += kind === YEAR ? "000000" : kind === MONTH ? "mm" : kind === DAY ? "dd" : kind === HALF ? pm : "00";
    let text = "";
    if (kind === YEAR) text = p0 < 0 ? yearHint : padded(p0, 4);
    else if (kind === MONTH) text = p1 < 0 ? "mm" : padded(p1, 2);
    else if (kind === DAY) text = p2 < 0 ? "dd" : padded(p2, 2);
    else if (kind === HOUR) text = p0 < 0 ? "--" : padded(p0, 2);
    else if (kind === MINUTE) text = p1 < 0 ? "--" : padded(p1, 2);
    else text = p2 < 0 ? "--" : p2 === 0 ? am : pm;
    said.push(jsx(i === lit ? "date-part-lit" : "date-part", { children: text }));
  }
  const box = jsx("date-box", { children: [jsx(kinds.length === 2 ? "date-ghost-two" : "date-ghost", { children: widest }), jsx("date-said", { children: said })] });
  return jsx("date-row", { children: [box, icon(clock)] });
}
// The month of `lit` on a calendar: two buttons and its name, the week days and six weeks.
function calendar(e: UIElement, lit: number, chosen: number): UINode {
  const year = yearOf(lit), month = monthOf(lit), first = dayNumber(year, month, 1), start = first - (weekdayOf(first) - (monday ? 1 : 0) + 7) % 7, now = today();
  const said: UINode[] = [
    jsx(dayFits(e, first - 1) ? "date-arrow" : "date-arrow-off", { children: "‹" }),
    jsx("date-title", { children: months[month - 1]! + (yearHint === "aaaa" ? " de " : " ") + year }),
    jsx(dayFits(e, addMonths(first, 1)) ? "date-arrow" : "date-arrow-off", { children: "›" }),
  ];
  for (let i = 0; i < 7; i++) said.push(jsx("date-week", { children: weekdays[(i + (monday ? 1 : 0)) % 7]! }));
  for (let day = start; day < start + 42; day++) {
    const tag = !dayFits(e, day) ? "date-off" : day === chosen ? "date-chosen" : day === lit ? "date-lit" : day === now ? "date-today" : monthOf(day) !== month ? "date-out" : "date-day";
    said.push(jsx(tag, { children: "" + dayOfMonth(day) }));
  }
  return jsx("date-month", { children: said });
}
// The hours, the minutes and, with 12 hours, the halves of the day; `column` has the keys.
function clock(e: UIElement, column: number): UINode {
  const twelve = pm !== "", columns: UINode[] = [];
  for (let c = 0; c < (twelve ? 3 : 2); c++) {
    const said: UINode[] = [], count = c === 0 ? (twelve ? 12 : 24) : c === 1 ? 60 : 2, now = c === 0 ? p0 : c === 1 ? p1 : p2;
    for (let i = 0; i < count; i++) {
      const value = c === 0 && twelve ? i + 1 : i;
      const tag = !offers(e, c, value) ? "date-off" : value === now ? (c === column ? "date-chosen" : "date-lit") : "date-day";
      said.push(jsx(tag, { children: c === 2 ? (i === 0 ? am : pm) : padded(value, 2) }));
    }
    columns.push(jsx("date-column", { children: said }));
  }
  return jsx("date-clock", { children: columns });
}
// Whether a value of a column of the clock can be chosen: with what the other parts are now, or with any minute when there is none.
function offers(e: UIElement, column: number, value: number): boolean {
  const twelve = pm !== "";
  if (column === 1) {
    if (p0 < 0) return true;
    return timeFits(e, (twelve ? p0 % 12 + (p2 > 0 ? 12 : 0) : p0) * 60 + value);
  }
  const from = column === 2 ? value * 720 : (twelve ? value % 12 + (p2 > 0 ? 12 : 0) : value) * 60;
  for (let time = from; time < from + (column === 2 ? 720 : 60); time++) if (timeFits(e, time)) return true;
  return false;
}

// Which child of the node at `parent` has the node at `at`, or -1.
function childOf(parent: number, at: number): number {
  const end = parent + mem.readI32(parent, N_SPAN) * NODE;
  let i = 0;
  for (let c = parent + NODE; c < end; c += mem.readI32(c, N_SPAN) * NODE) {
    if (at >= c && at < c + mem.readI32(c, N_SPAN) * NODE) return i;
    i += 1;
  }
  return -1;
}
function childAt(parent: number, i: number): number {
  let c = parent + NODE;
  while (i > 0) { c += mem.readI32(c, N_SPAN) * NODE; i -= 1; }
  return c;
}

class Dates extends Selects {
  // Every date and time field of the page, and those that may show another thing now.
  private dated: Place[] = [];
  private fresh: Place[] = [];
  // The one with the focus, the part of it that has it, and how many digits were written in that part.
  private active: Place | undefined = undefined;
  private part = 0;
  private digits = 0;
  // Of the open calendar, the day the keys are on; of the open clock, the column.
  private day = 0;
  private column = 0;
  // Its columns as they were last written: what is written again after them goes to where they were.
  private columns: Place[] = [];

  override met(place: Place): void {
    if (isSegmented(place.element!)) { this.dated.push(place); this.fresh.push(place); } else super.met(place);
  }
  override rewritten(at: number, nodes: number): void {
    super.rewritten(at, nodes);
    let kept = 0;
    for (const one of this.dated) if (!one.gone) { this.dated[kept] = one; kept += 1; }
    this.dated.length = kept;
  }
  // After the page changed: a field written again shows what the person wrote in it, unless the app says another value now.
  override sync(): void {
    let painted = false;
    if (this.fresh.length > 0) {
      const all = this.fresh;
      this.fresh = [];
      for (const place of all) {
        if (place.gone) continue;
        if (place.field.length > 0 && fieldValue(place.element!) !== place.seed) place.field = "";
        const open = place.checked === true && (this.open === undefined || this.open.gone);
        if (open) this.open = place;
        if (place.field.length === 0 && place !== this.active && place !== this.open) continue;
        this.paintField(place);
        painted = true;
      }
    }
    if (painted) { this.screen.tree.layout(); this.keepColumns(); this.screen.dirty = true; }
    super.sync();
  }
  override follow(from: Place, to: Place): void {
    super.follow(from, to);
    if (this.active === from) this.active = to;
  }
  override focused(place: Place | undefined): void {
    super.focused(place);
    const old = this.active;
    this.active = place !== undefined && place.element !== undefined && isSegmented(place.element) ? place : undefined;
    this.part = this.digits = 0;
    let painted = false;
    if (old !== undefined && !old.gone) { this.paintField(old); painted = true; }
    if (this.active !== undefined) { this.paintField(this.active); painted = true; }
    if (painted) this.screen.tree.layout();
  }

  // The two places of a field: its popup and its row, in that order.
  private slot(place: Place, which: number): Place | undefined {
    const end = place.node + mem.readI32(addressOf(place.node), N_SPAN);
    let found = 0;
    for (const one of this.screen.tree.places) {
      if (one.kind !== P_SIGNAL || one.node <= place.node || one.node >= end) continue;
      if (found === which) return one;
      found += 1;
    }
    return undefined;
  }
  private write(place: Place, which: number, content: UINode): void {
    const slot = this.slot(place, which);
    if (slot !== undefined) this.screen.tree.replace(slot, content);
  }
  // Writes the row of a field again, and its popup when it is the open one.
  private paintField(place: Place): void {
    const e = place.element!, clocked = typeOf(e) === "time";
    read(place);
    this.write(place, 1, row(clocked, place === this.active ? this.part : -1));
    if (place !== this.open) return;
    read(place);
    this.write(place, 0, jsx("date-popup", { children: clocked ? clock(e, this.column) : calendar(e, this.day, p0 < 0 ? NO_DAY : parseDay(partsText(false))) }));
  }
  private refresh(place: Place): void {
    this.paintField(place);
    if (place === this.open) this.over(place);
    this.screen.tree.layout();
    if (place === this.open) this.scrollColumns(place);
    this.screen.changed();
  }

  // The list is as wide as it is, and gives no width to its field.
  protected override over(place: Place): void {
    super.over(place);
    if (!isSegmented(place.element!)) return;
    const list = addressOf(place.node) + NODE;
    mem.writeI32(list, N_BITS, mem.readI32(list, N_BITS) & ~B_LENDS);
  }
  private openPopup(place: Place): void {
    if (!canEdit(place) || this.open === place) return;
    this.close();
    this.open = place;
    place.checked = true;
    this.screen.tree.setState(place, SELECTOR_STATE_OPEN, 0);
    const chosen = parseDay(valueOf(place)), now = today();
    this.day = bounded(place.element!, chosen !== NO_DAY ? chosen : now);
    this.column = 0;
    this.refresh(place);
  }
  override close(): void {
    const place = this.open;
    this.columns.length = 0;
    super.close();
    if (place === undefined || place.gone || !isSegmented(place.element!)) return;
    this.write(place, 0, jsx("date-popup", {}));
    this.screen.tree.layout();
    this.screen.changed();
  }
  private columnAt(place: Place, c: number): Place | undefined {
    const at = addressOf(place.node);
    return this.screen.tree.placeOf(place.node + (childAt(at + 2 * NODE, c) - at) / NODE);
  }
  // The app wrote the page again with the clock open: its columns stay where they were.
  private keepColumns(): void {
    const place = this.open;
    if (place === undefined || place.gone) return;
    let moved = false;
    for (let c = 0; c < this.columns.length; c++) {
      const was = this.columns[c]!, now = this.columnAt(place, c);
      if (now === undefined || now === was) continue;
      this.screen.tree.scrollTo(now, 0, was.y);
      this.columns[c] = now;
      moved = true;
    }
    if (moved) this.screen.tree.layout();
  }
  // The columns of the clock go to what is chosen in them.
  private scrollColumns(place: Place): void {
    if (typeOf(place.element!) !== "time") return;
    const { tree } = this.screen;
    this.columns.length = 0;
    read(place);
    for (let c = 0; c < (pm === "" ? 2 : 3); c++) {
      const holder = this.columnAt(place, c);
      if (holder !== undefined) this.columns.push(holder);
      let now = c === 0 ? (p0 < 0 || pm === "" ? p0 : p0 - 1) : c === 1 ? p1 : p2;
      // With nothing chosen, to the first that can be.
      for (let i = 0; now < 0 && i < (c === 0 ? 24 : 60); i++) if (offers(place.element!, c, c === 0 && pm !== "" ? i + 1 : i)) now = i;
      if (holder === undefined || now < 0) continue;
      tree.scrollTo(holder, 0, mem.readI32(childAt(addressOf(holder.node), now), N_Y));
    }
    tree.layout();
  }

  // Writes the parts that are in `p0`, `p1` and `p2`, and tells the app when the value is another.
  private commit(place: Place, before: string): void {
    const e = place.element!, clocked = typeOf(e) === "time", value = partsText(clocked);
    if (place.field.length === 0) place.seed = fieldValue(e);
    place.field = `=${p0},${p1},${p2}`;
    this.refresh(place);
    if (value === before) return;
    const input = fieldHandler(e, "onInput"), change = fieldHandler(e, "onChange");
    if (input !== undefined) this.screen.tellApp(() => input(fieldEvent("input", value, e)));
    if (change !== undefined) this.screen.tellApp(() => change(fieldEvent("change", value, e)));
    this.screen.settle();
    // A field whose value the app holds shows that one.
    const now = this.active ?? this.open;
    if (now === undefined || now.gone || now.element!.props.value === undefined || fieldValue(now.element!) === value) return;
    now.field = "";
    this.refresh(now);
    this.screen.settle();
  }
  private setValue(place: Place, value: string): void {
    const before = valueOf(place);
    fromText(typeOf(place.element!) === "time", value);
    this.commit(place, before);
  }
  private setPart(kind: number, value: number): void {
    if (kind === YEAR || kind === HOUR) p0 = value;
    else if (kind === MONTH || kind === MINUTE) p1 = value;
    else p2 = value;
  }
  private partValue(kind: number): number { return kind === YEAR || kind === HOUR ? p0 : kind === MONTH || kind === MINUTE ? p1 : p2; }
  private lowest(kind: number): number { return kind === YEAR || kind === MONTH || kind === DAY ? 1 : kind === HOUR && pm !== "" ? 1 : 0; }
  private highest(kind: number): number { return kind === YEAR ? LAST_YEAR : kind === MONTH ? 12 : kind === DAY ? 31 : kind === HOUR ? (pm === "" ? 23 : 12) : kind === MINUTE ? 59 : 1; }
  private go(place: Place, part: number): void {
    const last = partsOf(typeOf(place.element!) === "time").length - 1;
    this.part = part < 0 ? 0 : part > last ? last : part;
    this.digits = 0;
    this.refresh(place);
  }
  // Writes one character in the part that has the focus.
  private type(place: Place, char: number): void {
    const kinds = partsOf(typeOf(place.element!) === "time"), kind = kinds[this.part]!, before = valueOf(place);
    read(place);
    if (kind === HALF) {
      const letter = String.fromCharCode(char).toLowerCase();
      if (letter !== am.charAt(0).toLowerCase() && letter !== pm.charAt(0).toLowerCase()) return;
      p2 = letter === pm.charAt(0).toLowerCase() ? 1 : 0;
      this.commit(place, before);
      return;
    }
    const digit = char - 48;
    if (digit < 0 || digit > 9) {
      if (char === between.charCodeAt(0) || char === 58 || char === 46 || char === 45 || char === 32) this.go(place, this.part + 1);
      return;
    }
    const long = kind === YEAR ? 4 : 2, most = kind === YEAR ? 9999 : this.highest(kind);
    let value = this.digits > 0 ? this.partValue(kind) * 10 + digit : digit;
    this.digits += 1;
    // Done when it has all its digits, or when another one would go past what it takes.
    const done = this.digits >= long || (kind !== YEAR && value * 10 > most);
    if (value > most) value = most;
    if (done && value < this.lowest(kind)) value = this.lowest(kind);
    this.setPart(kind, value);
    if (done) { this.digits = 0; if (this.part < kinds.length - 1) this.part += 1; }
    this.commit(place, before);
  }
  override typed(text: string): boolean {
    const place = this.active;
    if (place === undefined || place !== this.screen.focus) return super.typed(text);
    if (!canEdit(place)) return true;
    if (text === " " && this.digits === 0) { this.openPopup(place); return true; }
    for (let i = 0; i < text.length; i++) this.type(this.active ?? place, text.charCodeAt(i));
    return true;
  }
  // The arrows on a shut field go over its parts and step the one that has the focus; Enter opens it.
  override arrows(field: Place, code: number): boolean {
    if (!isSegmented(field.element!)) return super.arrows(field, code);
    if (code === NTUI_INPUT_KEY_ENTER) { this.openPopup(field); return true; }
    if (code === NTUI_INPUT_KEY_LEFT || code === NTUI_INPUT_KEY_RIGHT) { this.go(field, this.part + (code === NTUI_INPUT_KEY_LEFT ? -1 : 1)); return true; }
    if (code === NTUI_INPUT_KEY_HOME || code === NTUI_INPUT_KEY_END) { this.go(field, code === NTUI_INPUT_KEY_HOME ? 0 : 3); return true; }
    const erases = code === NTUI_INPUT_KEY_BACKSPACE || code === NTUI_INPUT_KEY_DELETE, up = code === NTUI_INPUT_KEY_UP;
    if (!erases && !up && code !== NTUI_INPUT_KEY_DOWN) return false;
    if (!canEdit(field)) return true;
    const kind = partsOf(typeOf(field.element!) === "time")[this.part]!, before = valueOf(field);
    read(field);
    this.digits = 0;
    if (erases) this.setPart(kind, -1);
    else {
      const low = this.lowest(kind), high = this.highest(kind), now = this.partValue(kind);
      this.setPart(kind, now < 0 ? (kind === YEAR ? yearOf(today()) : up ? low : high) : up ? (now >= high ? low : now + 1) : now <= low ? high : now - 1);
    }
    this.commit(field, before);
    return true;
  }
  // A key while a calendar or a clock is open.
  override key(code: number): boolean {
    const place = this.open;
    if (place === undefined || place.gone || !isSegmented(place.element!)) return super.key(code);
    if (code === NTUI_INPUT_KEY_TAB) { this.close(); return false; }
    if (code === NTUI_INPUT_KEY_ESCAPE) { this.close(); this.screen.settle(); return true; }
    if (typeOf(place.element!) === "time") return this.clockKey(place, code);
    if (code === NTUI_INPUT_KEY_ENTER) { this.chooseDay(place, this.day); return true; }
    const step = code === NTUI_INPUT_KEY_LEFT ? -1 : code === NTUI_INPUT_KEY_RIGHT ? 1 : code === NTUI_INPUT_KEY_UP ? -7 : code === NTUI_INPUT_KEY_DOWN ? 7 : 0;
    if (step !== 0) this.day = bounded(place.element!, this.day + step);
    else if (code === NTUI_INPUT_KEY_HOME || code === NTUI_INPUT_KEY_END) this.day = bounded(place.element!, addMonths(this.day, code === NTUI_INPUT_KEY_HOME ? -1 : 1));
    else return false;
    this.refresh(place);
    return true;
  }
  private clockKey(place: Place, code: number): boolean {
    if (code === NTUI_INPUT_KEY_ENTER) { this.close(); this.screen.settle(); return true; }
    const columns = pm === "" ? 2 : 3;
    if (code === NTUI_INPUT_KEY_LEFT || code === NTUI_INPUT_KEY_RIGHT) {
      this.column = (this.column + (code === NTUI_INPUT_KEY_LEFT ? columns - 1 : 1)) % columns;
      this.refresh(place);
      return true;
    }
    if (code !== NTUI_INPUT_KEY_UP && code !== NTUI_INPUT_KEY_DOWN) return false;
    const before = valueOf(place), column = this.column, low = column === 0 && pm !== "" ? 1 : 0, count = column === 0 ? (pm === "" ? 24 : 12) : column === 1 ? 60 : 2;
    read(place);
    let now = column === 0 ? p0 : column === 1 ? p1 : p2;
    const toward = code === NTUI_INPUT_KEY_UP ? -1 : 1;
    // The next one that can be chosen.
    for (let i = 0; i < count; i++) {
      now = now < 0 ? low : low + (now - low + toward + count) % count;
      if (offers(place.element!, column, now)) { this.pickColumn(place, column, now, before); break; }
    }
    return true;
  }
  // The person chose an hour, a minute or a half of the day: the parts that were empty are filled, to make a time.
  private pickColumn(place: Place, column: number, value: number, before: string): void {
    read(place);
    if (column === 0) p0 = value;
    else if (column === 1) p1 = value;
    else p2 = value;
    if (p0 < 0) p0 = pm === "" ? 0 : 12;
    // The first minute of the hour that can be.
    if (p1 < 0) {
      p1 = 0;
      for (let i = 59; i >= 0; i--) if (offers(place.element!, 1, i)) p1 = i;
    }
    if (pm !== "" && p2 < 0) p2 = 0;
    this.commit(place, before);
  }
  private chooseDay(place: Place, day: number): void {
    if (!dayFits(place.element!, day)) return;
    this.close();
    this.setValue(place, dayText(day));
  }

  // A click in the open calendar or clock.
  override pick(node: number): boolean {
    const place = this.open;
    if (place === undefined || place.gone || !isSegmented(place.element!) || !this.holds(node)) return super.pick(node);
    const at = addressOf(node), panel = addressOf(place.node) + 2 * NODE, i = childOf(panel, at);
    if (i < 0) return true;
    if (typeOf(place.element!) === "time") {
      const column = childAt(panel, i), item = childOf(column, at);
      if (item < 0) return true;
      const value = i === 0 && pm !== "" ? item + 1 : item;
      this.column = i;
      read(place);
      if (offers(place.element!, i, value)) this.pickColumn(place, i, value, valueOf(place));
      return true;
    }
    if (i === 0 || i === 2) {
      const first = dayNumber(yearOf(this.day), monthOf(this.day), 1);
      if (dayFits(place.element!, i === 0 ? first - 1 : addMonths(first, 1))) { this.day = bounded(place.element!, addMonths(this.day, i === 0 ? -1 : 1)); this.refresh(place); }
      return true;
    }
    if (i < 10) return true;
    const first = dayNumber(yearOf(this.day), monthOf(this.day), 1), start = first - (weekdayOf(first) - (monday ? 1 : 0) + 7) % 7;
    this.chooseDay(place, start + i - 10);
    return true;
  }
  // The part under the finger when it went down, -1 none: the focus that the press gives writes the parts again before the click.
  private aimed = -1;
  override takes(what: number, id: number, x: number, y: number, mouse: boolean): boolean {
    if (what === POINTER_DOWN) this.aimed = this.partUnder(this.screen.at(x, y));
    return super.takes(what, id, x, y, mouse);
  }
  private partUnder(node: number): number {
    const place = this.screen.holderOf(node);
    if (place === undefined || place.element === undefined || !isSegmented(place.element)) return -1;
    const popup = addressOf(place.node) + NODE, rowAt = popup + mem.readI32(popup, N_SPAN) * NODE;
    // Its parts are every other child of what is written over the room of the field.
    const i = childOf(childAt(childAt(rowAt, 0), 1), addressOf(node));
    return i >= 0 && i % 2 === 0 && i / 2 < partsOf(typeOf(place.element) === "time").length ? i / 2 : -1;
  }
  // A click in a field gives the focus to the part that was under it, and opens the calendar or the clock.
  override clicked(node: number): void {
    const place = this.active, part = this.aimed;
    this.aimed = -1;
    if (place === undefined || place !== this.screen.focus || this.screen.holderOf(node) !== place) { super.clicked(node); return; }
    if (!canEdit(place)) return;
    if (part >= 0) this.go(place, part);
    this.openPopup(place);
  }
}
function chooses(composer: Composer, e: UIElement, at: number, kind: StyleKind, above: SelectorNode | undefined): number {
  if (!isSegmented(e)) return choosesSelect(composer, e, at, kind, above);
  const clocked = typeOf(e) === "time";
  fromText(clocked, fieldValue(e));
  const popup = composer.slots!(jsx("date-popup", {}), at, kind, above), parts = composer.slots!(row(clocked, -1), at, kind, above);
  return popup || parts ? 1 : 0;
}

const DATE_STYLES: string[] = [
  // Not the looks of a text field: as wide as what it shows.
  " date-field ", "display:inline-flex;align-items:center;font-family:monospace;color:#000000;font-size:13.333333333333334px;padding:0 0 0 1px;border:2px inset #767676;background-color:white",
  " date-popup ", "display:block;position:absolute;color:#000000;font-family:system-ui;font-size:13.333px;font-weight:400;font-style:normal;line-height:normal;text-align:center;letter-spacing:normal;text-transform:none;white-space:nowrap",
  " date-row ", "display:flex;align-items:center;flex-grow:1;white-space:pre",
  " date-part date-part-lit date-sep ", "display:block",
  " date-box ", "display:block;position:relative;flex-grow:1;padding:1px 0",
  // The room of three fields and of two: 1px on each side of every one, and a year of six digits, as Chrome has them.
  " date-ghost date-ghost-two ", "display:block;visibility:hidden;padding:0 3px",
  " date-ghost-two ", "padding:0 2px",
  " date-said ", "display:flex;position:absolute;left:0;top:1px",
  " date-part date-part-lit ", "padding:0 1px",
  " date-part-lit ", "background-color:#b4d5fe;color:#000000",
  " date-icon date-icon-clock ", "display:block;width:1em;height:1em;padding:2px;flex-shrink:0;pointer-events:none",
  " date-icon-clock ", "width:1.05em;height:1.05em;padding:3px;margin-left:8px",
  " date-month date-clock ", "background-color:#ffffff;box-shadow:0 0 0 1px #c8c8c8,0 4px 10px rgba(0,0,0,0.2);padding:6px;border-radius:2px;overflow:hidden;overscroll-behavior:contain",
  " date-month ", "display:grid;grid-template-columns:28px 28px 28px 28px 28px 28px 28px",
  " date-title ", "display:block;grid-column:span 5;font-weight:700;padding:4px 0",
  " date-arrow date-arrow-off ", "display:block;font-size:18px;line-height:20px",
  " date-arrow-off ", "color:#c0c0c0",
  " date-week ", "display:block;padding:4px 0;color:#606060",
  " date-day date-out date-today date-chosen date-lit date-off ", "display:block;padding:4px 0;border:1px solid transparent",
  " date-out ", "color:#909090",
  " date-off ", "color:#c0c0c0",
  " date-today ", "border-color:#767676",
  " date-chosen ", "background-color:#1967d2;color:#ffffff",
  " date-lit ", "border-color:#1967d2;background-color:#e8f0fe",
  " date-clock ", "display:flex",
  " date-column ", "display:block;width:44px;height:208px;overflow:auto",
];
