// The style of the boxes of a table: which part each is, by its `display`, and what a part changes of the box that any other one would be.
import "native:string";
import { mem } from "native:mem";
import { attributeText, type UIElement } from "@meedwire/ts-native-ui";
import { C_BACKGROUND_COLOR, C_BORDER_COLOR, C_BORDER_STYLE, C_CAPTION_SIDE, C_COLLAPSE, C_DISPLAY, C_HEIGHT, C_MAX_WIDTH, C_MIN_WIDTH, C_PADDING, C_POSITION, C_SPACING, C_TABLE_LAYOUT, C_TEXT_ALIGN, C_WIDTH, type CascadeValues } from "./cascade";
import { colorOf } from "./looks";
import { AUTO_WORD, SPANS, borderOf, lengthOf, pictureStyle, pixelsOf, tallOf, wordOf, type ComputedStyle, type PartStyles, type TableStyle } from "./styles";
import { lineOf } from "./table-borders";
import {
  CAPTION_BELOW, COLLAPSED, FIT_CONTENT, FIXED_COLUMNS, F_ATOMIC, F_CLIPS, F_INLINE, F_NONE, F_PAN_X, F_PAN_Y, F_PERCENT_EDGES, F_PLAIN_ITEM, F_RATIO_BORDER, F_ROOT, F_TABLE, F_TALL_APART, L_BORDER, L_DASH_AT, L_FILL, L_SIDES, MIN_CONTENT, O_LENGTH, O_MAX,
  PART_BITS, PART_BODY, PART_CAPTION, PART_CELL, PART_COLUMN, PART_COLUMNS, PART_FOOT, PART_HEAD, PART_ROW, PART_TABLE, PX, STYLE, S_BT, S_COLUMN_GAP, S_FILL, S_FLAGS, S_H, S_IT, S_MAX_H, S_MAX_W, S_MIN_H, S_MIN_W,
  S_MT, S_PAINT, S_PART, S_ROW_GAP, S_W, addExpression, addOperation, gridTable, knownGrid, lengthWord, newGrid, resolve, styleTable, whole, wordPercent,
} from "./tables";

const NAMES = ["table-cell", "table-caption", "table", "table-column-group", "table-column", "table-header-group", "table-row-group", "table-footer-group", "table-row"];
const PARTS = [PART_CELL, PART_CAPTION, PART_TABLE, PART_COLUMNS, PART_COLUMN, PART_HEAD, PART_BODY, PART_FOOT, PART_ROW];
const NOTHING: TableStyle = { across: 0, along: 0, fill: 0, left: false, below: false, shared: false };

// A color over another one.
function over(top: number, under: number): number {
  const a = top >>> 24, b = under >>> 24;
  if (a === 255 || b === 0) return top;
  if (a === 0) return under;
  const all = a * 255 + b * (255 - a), mix = (at: number): number => Math.round((((top >>> at) & 255) * a * 255 + ((under >>> at) & 255) * b * (255 - a)) / all) << at;
  return mix(0) | mix(8) | mix(16) | (Math.round(all / 255) << 24);
}
// The larger of two lengths.
function larger(a: number, b: number): number {
  if (a === AUTO_WORD || a === 0) return b;
  if (b === AUTO_WORD || b === 0) return a;
  const word = addExpression(0, 0);
  addOperation(O_LENGTH, a);
  addOperation(O_LENGTH, b);
  addOperation(O_MAX, 0);
  return word;
}
// The width or the height of a cell: with only a percentage it is that share of the table, whatever its edges, and with one among other lengths it
// is as if there was none.
function share(own: number, edged: number): number {
  if ((own & 1) === 0) return edged;
  const percent = wordPercent(own);
  return percent > 0 && resolve(own, 0) === 0 ? addExpression(0, percent) : AUTO_WORD;
}
function clear(s: number, at: number): void { for (let i = 0; i < 4; i++) mem.writeI32(s, at + i * 4, 0); }

// How many columns or rows an attribute says, 1 without it.
function countOf(e: UIElement, name: "colSpan" | "rowSpan" | "span", most: number): number {
  const n = parseInt(attributeText(e, name), 10);
  // 0 rows are all those that are left in the group, and only a cell has them.
  return n > 0 ? Math.min(n, most) : n === 0 && name === "rowSpan" ? most : 1;
}

// The part that the box of a table is in one with this style, 0 outside of them.
function partOver(up: number): number { return (mem.readI32(up, S_FLAGS) & F_TABLE) === 0 ? 0 : mem.readI32(up, S_PART) & PART_BITS; }
// Rows without a table around them are one: `display: block` in the <table> leaves them so.
function partNamed(display: string, above: number): number {
  const at = NAMES.indexOf(display === "inline-table" ? "table" : display), part = at < 0 ? 0 : PARTS[at]!;
  return above === 0 && (part === PART_ROW || part === PART_HEAD || part === PART_BODY || part === PART_FOOT) ? PART_TABLE : part;
}

export class Parts implements PartStyles {
  styleOf(e: UIElement, c: ComputedStyle): number {
    const tag = e.tagName, cell = tag === "td" || tag === "th";
    if (!cell && tag !== "col" && tag !== "colgroup") return c.id;
    const across = countOf(e, cell ? "colSpan" : "span", 1000), along = cell ? countOf(e, "rowSpan", 65534) : 1;
    return across === 1 && along === 1 ? c.id : pictureStyle(c, SPANS, 0, 0, across, along);
  }
  spans(s: number, across: number, along: number): void {
    const part = (mem.readI32(s, S_FLAGS) & F_TABLE) === 0 ? 0 : mem.readI32(s, S_PART) & PART_BITS;
    if (part !== PART_CELL && part !== PART_COLUMN && part !== PART_COLUMNS) return;
    mem.writeI32(s, S_COLUMN_GAP, across);
    mem.writeI32(s, S_ROW_GAP, along);
  }
  // The borders that the box says when its table shares them (`lineOf`): what wins of them is not its own.
  private lines: number[] = [];
  before(c: ComputedStyle, v: CascadeValues, parent: ComputedStyle): void {
    const spacing = v.get(C_SPACING), align = wordOf(v.get(C_TEXT_ALIGN)), side = wordOf(v.get(C_CAPTION_SIDE)), was = c.table ?? NOTHING;
    if (spacing !== undefined && wordOf(spacing) === "") {
      const items = spacing.kind === "list" ? spacing.items : [spacing], across = Math.max(0, whole(pixelsOf(items[0], 0, 0) * PX)), along = items.length > 1 ? Math.max(0, whole(pixelsOf(items[1], 0, 0) * PX)) : across;
      if (across !== was.across || along !== was.along) c.table = { ...was, across, along };
    }
    if ((side === "top" || side === "bottom") && was.below !== (side === "bottom")) c.table = { ...(c.table ?? was), below: side === "bottom" };
    const shares = wordOf(v.get(C_COLLAPSE));
    if ((shares === "collapse" || shares === "separate") && was.shared !== (shares === "collapse")) c.table = { ...(c.table ?? was), shared: shares === "collapse" };
    this.take(c, v, parent);
    // In the middle, unless a box around said where.
    if (align === "-internal-center") v.values[C_TEXT_ALIGN] = c.align === 0 && !was.left ? { kind: "keyword", value: "center" } : undefined;
    else if (align !== "" && align !== "inherit" && c.table !== undefined && c.table.left !== (align === "left")) c.table = { ...c.table, left: align === "left" };
  }
  // Takes the borders away from a box that shares them, before it is known how large it is. A table has no padding either.
  private take(c: ComputedStyle, v: CascadeValues, parent: ComputedStyle): void {
    const up = styleTable + parent.id * STYLE, part = partNamed(wordOf(v.get(C_DISPLAY)), partOver(up)), place = wordOf(v.get(C_POSITION));
    this.lines.length = 0;
    if (part === 0 || part === PART_CAPTION) return;
    if (part === PART_TABLE ? c.table === undefined || !c.table.shared : (mem.readI32(up, S_FLAGS) & F_TABLE) === 0 || (mem.readI32(up, S_PART) & COLLAPSED) === 0 || place === "absolute" || place === "fixed") return;
    for (let i = 0; i < 4; i++) {
      const style = wordOf(v.get(C_BORDER_STYLE + i));
      this.lines.push(lineOf(style, resolve(borderOf(v, i), 0) / PX));
      v.values[C_BORDER_STYLE + i] = undefined;
      if (part === PART_TABLE) v.values[C_PADDING + i] = undefined;
    }
  }
  // Where these borders are, for S_PART. The same ones are in the same place.
  private keep(c: ComputedStyle, v: CascadeValues): number {
    let key = "borders", some = 0;
    const colors: number[] = [];
    for (let i = 0; i < 4; i++) {
      const line = this.lines[i]!, color = line === 0 ? 0 : colorOf(v.get(C_BORDER_COLOR + i), c.ink, c.ink);
      colors.push(color);
      some |= line;
      key += "|" + line + "|" + color;
    }
    if (some === 0) return COLLAPSED;
    let at = knownGrid(key);
    if (at < 0) {
      at = newGrid(key, 0);
      if (at !== 0) for (let i = 0; i < 4; i++) { mem.writeI32(gridTable, at + i * 4, colors[i]!); mem.writeI32(gridTable, at + 16 + i * 4, this.lines[i]!); }
    }
    return COLLAPSED | ((at >> 4) << 16);
  }
  after(s: number, c: ComputedStyle, v: CascadeValues, parent: ComputedStyle, display: string, apart: boolean): void {
    const above = partOver(styleTable + parent.id * STYLE), part = partNamed(display, above);
    // Out of the flow, or as an item, what is not a whole table is a block.
    if (part === 0 || (apart && part !== PART_TABLE)) return;
    const from = part === PART_TABLE ? c.table ?? NOTHING : parent.table ?? NOTHING;
    let flags = (mem.readI32(s, S_FLAGS) & ~F_PLAIN_ITEM) | F_TABLE | F_ROOT;
    if (display === "inline-table" && !apart) flags |= F_INLINE | F_ATOMIC;
    const one = part === PART_CELL || part === PART_COLUMN || part === PART_COLUMNS, fixed = part === PART_TABLE && wordOf(v.get(C_TABLE_LAYOUT)) === "fixed" && wordOf(v.get(C_WIDTH) ?? { kind: "keyword", value: "auto" }) !== "auto";
    const shared = this.lines.length > 0;
    mem.writeI32(s, S_PART, part | (shared ? this.keep(c, v) : 0) | (fixed ? FIXED_COLUMNS : 0) | (part === PART_CAPTION && c.table !== undefined && c.table.below ? CAPTION_BELOW : 0));
    mem.writeI32(s, S_COLUMN_GAP, one ? 1 : shared ? 0 : from.across);
    mem.writeI32(s, S_ROW_GAP, one ? 1 : shared ? 0 : from.along);
    if (part === PART_TABLE) {
      // The half of the borders that is outside of its cells is not in its height.
      if (shared && (flags & F_RATIO_BORDER) === 0) flags |= F_TALL_APART;
      if (NAMES.indexOf(display) > NAMES.indexOf("table")) this.bare(s);
      this.table(s, apart);
    }
    else if (part === PART_COLUMN || part === PART_COLUMNS) {
      // It shows nothing but its background, under those of its cells.
      if (above !== PART_TABLE && above !== PART_COLUMNS) { flags |= F_NONE; c.hidden = true; }
      flags &= ~(F_PERCENT_EDGES | F_TALL_APART | F_CLIPS | F_PAN_X | F_PAN_Y);
      this.bare(s);
    }
    else if (part !== PART_CAPTION) {
      const fill = above === PART_ROW || ((above === PART_HEAD || above === PART_BODY || above === PART_FOOT) && part === PART_ROW) ? from.fill : 0;
      if (part === PART_CELL) {
        clear(s, S_MT);
        mem.writeI32(s, S_W, share(lengthOf(v.get(C_WIDTH), AUTO_WORD), mem.readI32(s, S_W)));
        mem.writeI32(s, S_H, share(tallOf(v.get(C_HEIGHT)), mem.readI32(s, S_H)));
        if ((lengthOf(v.get(C_MIN_WIDTH), AUTO_WORD) & 1) !== 0) mem.writeI32(s, S_MIN_W, AUTO_WORD);
        if ((lengthOf(v.get(C_MAX_WIDTH), AUTO_WORD) & 1) !== 0) mem.writeI32(s, S_MAX_W, AUTO_WORD);
        if (fill !== 0) this.paint(s, over(mem.readI32(s, S_FILL), fill));
      } else {
        // A row and a group have no edges, and their width is that of the columns.
        flags &= ~(F_PERCENT_EDGES | F_TALL_APART | F_CLIPS | F_PAN_X | F_PAN_Y);
        this.bare(s);
        mem.writeI32(s, S_H, tallOf(v.get(C_HEIGHT)));
        for (const word of [S_W, S_MIN_W, S_MAX_W, S_MIN_H, S_MAX_H]) mem.writeI32(s, word, AUTO_WORD);
        // With space between the cells it shows only under them, so they draw it.
        const own = v.get(C_BACKGROUND_COLOR) === undefined && fill === 0 ? 0 : over(mem.readI32(s, S_FILL), fill), drawn = !shared && (from.across > 0 || from.along > 0);
        if (drawn) this.paint(s, 0);
        if (from.fill !== (drawn ? own : 0)) c.table = { ...(c.table ?? NOTHING), across: from.across, along: from.along, shared: from.shared, fill: drawn ? own : 0 };
      }
    }
    mem.writeI32(s, S_FLAGS, flags);
  }
  // Without edges.
  private bare(s: number): void {
    clear(s, S_MT);
    clear(s, S_BT);
    clear(s, S_IT);
    mem.writeI32(s, S_PAINT, mem.readI32(s, S_PAINT) & ~(L_BORDER | L_SIDES | (255 << L_DASH_AT)));
  }
  private paint(s: number, fill: number): void {
    const bits = mem.readI32(s, S_PAINT);
    mem.writeI32(s, S_FILL, fill);
    mem.writeI32(s, S_PAINT, fill >>> 24 !== 0 ? bits | L_FILL : bits & ~L_FILL);
  }
  // As wide as its contents, never less than the least of them, whatever the style says; a height is only the least it has.
  private table(s: number, item: boolean): void {
    const wide = mem.readI32(s, S_W), least = mem.readI32(s, S_MIN_W);
    if (wide === AUTO_WORD) {
      if (!item) mem.writeI32(s, S_W, lengthWord(FIT_CONTENT));
      if (least === AUTO_WORD) mem.writeI32(s, S_MIN_W, lengthWord(MIN_CONTENT));
    } else {
      if ((wide & 1) !== 0 || wide > lengthWord(FIT_CONTENT)) mem.writeI32(s, S_W, larger(wide, least));
      mem.writeI32(s, S_MIN_W, lengthWord(MIN_CONTENT));
    }
    mem.writeI32(s, S_MIN_H, larger(mem.readI32(s, S_H), mem.readI32(s, S_MIN_H)));
    mem.writeI32(s, S_H, AUTO_WORD);
    mem.writeI32(s, S_MAX_H, AUTO_WORD);
  }
}
