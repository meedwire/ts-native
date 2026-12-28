import { expect, test } from "bun:test";
import { parse } from "@meedwire/ts-native-ui-css";
import type { UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ntuiInputCaret, ntuiInputGetValue, ntuiInputModelReset } from "../input/text-editing";
import { reserveRegion } from "./memory";
import { QUAD } from "./paint";
import { POINTER_DOWN, POINTER_UP, Screen } from "./screen";
import { chooseText, chooseWord, inField, keyboardWish, replaceText, textBoxes, textChosen, textComposed, textIndexAt, textShown } from "./text-input";
import { P_ELEMENT } from "./tree";

const quads = reserveRegion(8000 * QUAD);
let clock = 1000;
const css = "body{margin:0}input,textarea{display:block;font-size:16px;line-height:20px;padding:0;border:0;width:200px;margin:0}#low{margin-top:500px}";
function frame(screen: Screen): void { clock += 16; if (screen.frame(clock)) screen.paint(quads, 8000); }
function open(app: () => UINode, id: string, run: (screen: Screen) => void): void {
  const screen = new Screen(jsx(app, {}), parse(css), 300, 600, 1);
  frame(screen);
  screen.setFocus(screen.tree.places.find((p) => p.kind === P_ELEMENT && p.element?.id === id), false);
  frame(screen);
  try { run(screen); } finally { screen.setFocus(undefined, false); screen.tree.unmount(); ntuiInputModelReset(); }
}
const middle = (box: { x: number; y: number; height: number } | undefined): [number, number] => box === undefined ? [NaN, NaN] : [box.x, box.y + box.height / 2];

test("the place of each index and the index of each place agree, in one line and in many", () => {
  for (const tag of ["input", "textarea"] as const) {
    open(() => jsx(tag, { id: "f" }), "f", (screen) => {
      screen.insert("one two");
      if (tag === "textarea") screen.insert("\nthree\n\nfour");
      frame(screen);
      const text = textShown(screen);
      expect(text).toBe(ntuiInputGetValue("#f"));
      for (let i = 0; i <= text.length; i++) {
        const boxes = textBoxes(screen, i, i);
        expect(boxes).toHaveLength(1);
        expect(boxes[0]?.width).toBe(0);
        expect(textIndexAt(screen, ...middle(boxes[0]))).toBe(i);
      }
    });
  }
});

test("what is chosen has a box for each line it is in", () => {
  open(() => jsx("textarea", { id: "f", rows: 4 }), "f", (screen) => {
    screen.insert("one two three four five six seven eight\nend");
    frame(screen);
    const boxes = textBoxes(screen, 0, textShown(screen).length);
    expect(boxes.map((box) => box.y)).toEqual([0, 20, 40]);
    expect(boxes.every((box) => box.width > 0 && box.height === 20)).toBe(true);
  });
});

test("a part is replaced, a word is chosen, and what is composed counts as text", () => {
  open(() => jsx("input", { id: "f" }), "f", (screen) => {
    screen.insert("teh cat");
    replaceText(screen, 0, 3, "the");
    expect([textShown(screen), ntuiInputCaret()]).toEqual(["the cat", 3]);
    chooseWord(screen, 5);
    expect(textChosen()).toEqual({ start: 4, end: 7 });
    screen.compose("´");
    expect([textShown(screen), ntuiInputGetValue("#f")]).toEqual(["the ´", "the "]);
    expect([textComposed(), textChosen()]).toEqual([{ start: 4, end: 5 }, { start: 5, end: 5 }]);
    screen.insert("é");
    expect([textShown(screen), textComposed()]).toEqual(["the é", undefined]);
    chooseText(screen, 0, 5);
    replaceText(screen, 0, 5, "");
    expect(textShown(screen)).toBe("");
  });
});

test("with the page lifted by a keyboard, a touch still finds the line under it", () => {
  open(() => jsx("textarea", { id: "low", rows: 3 }), "low", (screen) => {
    screen.insert("one\ntwo\nthree");
    frame(screen);
    const before = textBoxes(screen, 5, 5)[0]?.y ?? 0;
    screen.cover(300);
    frame(screen);
    const [x, y] = middle(textBoxes(screen, 5, 5)[0]);
    expect(y).toBeLessThan(before);
    expect([inField(screen, x + 1, y), inField(screen, x + 1, 20)]).toEqual([true, false]);
    expect(textIndexAt(screen, x, y)).toBe(5);
    screen.pointer(POINTER_DOWN, 0, x, y, clock, false);
    clock += 30;
    screen.pointer(POINTER_UP, 0, x, y, clock, false);
    frame(screen);
    expect(ntuiInputCaret()).toBe(5);
  });
});

test("what the field asks of the keyboard", () => {
  open(() => jsx("input", { id: "f", type: "email", enterKeyHint: "next", autoCapitalize: "none", autoCorrect: "off" }), "f", (screen) => {
    expect(keyboardWish(screen)).toEqual({ type: "email", mode: "", enter: "next", capital: "none", complete: "", correct: false, lines: false, secret: false });
    screen.setFocus(undefined, false);
    expect(keyboardWish(screen)).toBeUndefined();
  });
});

test("a field that turns off the check of spelling is not corrected, and one that says nothing is", () => {
  for (const [spellCheck, correct] of [[false, false], [true, true], [undefined, true]] as const) {
    open(() => jsx("input", { id: "f", spellCheck }), "f", (screen) => { expect(keyboardWish(screen)?.correct).toBe(correct); });
  }
});
