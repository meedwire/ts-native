// What the text system of a phone asks of the field a person is writing in, and how it changes it: by index in the text as it is seen, with
// what is still being composed, and by place in the window, in px. Only the host of iOS asks, so these are not of `Screen`: the programs of
// the other systems do not carry them.
import { mem } from "native:mem";
import { attributeOn, attributeText } from "@meedwire/ts-native-ui";
import {
  ntuiInputDisplayCaret, ntuiInputDisplayText, ntuiInputHasMarkedText, ntuiInputMarkedAt, ntuiInputSelectWordAt, ntuiInputSelectionEnd, ntuiInputSelectionStart, ntuiInputSetRange,
} from "../input/text-editing";
import { across, closest, linesOf, paragraphsOf, type Line } from "./field-lines";
import { pagePosition } from "./out-of-flow";
import { panned } from "./paint";
import { KEY_BACKSPACE, isArea, isSecret, isText, type Screen } from "./screen";
import { N_H, N_X, N_Y, NODE, PX } from "./tables";
import { addressOf, type Place } from "./tree";

export interface TextBox { x: number; y: number; width: number; height: number }
export interface TextRange { start: number; end: number }

function fieldOf(screen: Screen): Place | undefined { const field = screen.focus; return field !== undefined && isText(field) ? field : undefined; }

export function textShown(screen: Screen): string { const field = fieldOf(screen); return field === undefined ? "" : ntuiInputDisplayText(field.field); }
/** What is still being composed, if anything is. */
export function textComposed(): TextRange | undefined { return ntuiInputHasMarkedText() ? { start: ntuiInputMarkedAt(), end: ntuiInputDisplayCaret() } : undefined; }
export function textChosen(): TextRange {
  return ntuiInputHasMarkedText() ? { start: ntuiInputDisplayCaret(), end: ntuiInputDisplayCaret() } : { start: ntuiInputSelectionStart(), end: ntuiInputSelectionEnd() };
}
export function chooseText(screen: Screen, start: number, end: number): void {
  if (fieldOf(screen) === undefined) return;
  screen.commit();
  ntuiInputSetRange(start, end);
  screen.caretMoved();
}
export function chooseWord(screen: Screen, index: number): void {
  if (fieldOf(screen) === undefined) return;
  screen.commit();
  ntuiInputSelectWordAt(index);
  screen.caretMoved();
}
export function replaceText(screen: Screen, start: number, end: number, text: string): void {
  chooseText(screen, start, end);
  if (text.length > 0) screen.insert(text); else if (start !== end) screen.key(KEY_BACKSPACE, 0);
}

// The left of the text and the top of a node of it, in units of the window.
function leftOf(screen: Screen, field: Place): number { return pagePosition(screen.root, addressOf(field.node + 1), N_X) - screen.scrolledAcross(field); }
function topOf(screen: Screen, field: Place, node: number): number { return pagePosition(screen.root, node, N_Y) - screen.scrolledDown(field) - panned; }
const oneLine = (node: number, text: string): Line => ({ start: 0, end: text.length, soft: false, x: 0, top: 0, width: 0, height: mem.readI32(node, N_H) });

/** Where a part of the text is, a box for each line. With nothing between the two, where the caret is there. */
export function textBoxes(screen: Screen, start: number, end: number): TextBox[] {
  const field = fieldOf(screen), boxes: TextBox[] = [];
  if (field === undefined) return boxes;
  const value = ntuiInputDisplayText(field.field), area = isArea(field), parts = area ? paragraphsOf(value) : [value], left = leftOf(screen, field), first = addressOf(field.node + 1);
  let from = 0;
  for (let k = 0; k < parts.length && from <= end; k++) {
    const paragraph = parts[k] ?? "", node = first + k * NODE;
    if (from + paragraph.length >= start) {
      const top = topOf(screen, field, node);
      for (const line of area ? linesOf(node, paragraph, from) : [oneLine(node, paragraph)]) {
        // The end of a line that the width cut is the start of the next one.
        if (line.end < start || line.start > end || start === end && line.soft && line.end === start || start < end && (line.end === start || line.start === end)) continue;
        const a = across(field, node, paragraph, from, line, Math.max(start, line.start)), b = across(field, node, paragraph, from, line, Math.min(end, line.end));
        boxes.push({ x: (left + a) / PX, y: (top + line.top) / PX, width: (b - a) / PX, height: line.height / PX });
      }
    }
    from += paragraph.length + 1;
  }
  return boxes;
}
/** The index closest to a place of the window. */
export function textIndexAt(screen: Screen, x: number, y: number): number {
  const field = fieldOf(screen);
  if (field === undefined) return 0;
  const left = leftOf(screen, field);
  if (isArea(field)) return screen.indexAt(field, left, x, y)[0];
  const node = addressOf(field.node + 1), value = ntuiInputDisplayText(field.field);
  return closest(field, addressOf(field.node), value, 0, oneLine(node, value), x * PX - left);
}
/** Whether a place of the window is of the field a person is writing in. */
export function inField(screen: Screen, x: number, y: number): boolean { const field = fieldOf(screen); return field !== undefined && screen.fieldAt(screen.at(x, y)) === field; }

/** What the field with the focus asks of a keyboard, as its attributes say. */
export interface KeyboardWish { type: string; mode: string; enter: string; capital: string; complete: string; correct: boolean; lines: boolean; secret: boolean }
export function keyboardWish(screen: Screen): KeyboardWish | undefined {
  const field = fieldOf(screen), e = field?.element;
  if (field === undefined || e === undefined) return undefined;
  return {
    type: attributeText(e, "type").toLowerCase(), mode: attributeText(e, "inputMode").toLowerCase(), enter: attributeText(e, "enterKeyHint").toLowerCase(),
    capital: attributeText(e, "autoCapitalize").toLowerCase(), complete: attributeText(e, "autoComplete").toLowerCase(),
    correct: attributeText(e, "autoCorrect").toLowerCase() !== "off" && (e.props.spellCheck === undefined || attributeOn(e, "spellCheck")), lines: isArea(field), secret: isSecret(field),
  };
}
