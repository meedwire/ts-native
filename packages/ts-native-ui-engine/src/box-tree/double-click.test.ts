import { expect, test } from "bun:test";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { ntuiInputModelReset } from "../input/text-editing";
import { POINTER_DOWN, POINTER_UP, Screen } from "./screen";

// Two clicks are one double click only at the same spot, as in a browser.
function typed(first: [number, number], second: [number, number], wait: number): string {
  ntuiInputModelReset();
  const word = signal("hello");
  const page = (): UINode => jsx("div", { children: [jsx("button", { id: "b", children: "Add" }), jsx("input", { id: "f", value: word.get(), onInput: (e: { value?: string }) => word.set(e.value ?? "") })] });
  const screen = new Screen(jsx(page, {}), parse("button{display:block;height:40px;width:200px}input{display:block;height:40px;width:200px}"), 300, 300, 1);
  let now = 1000;
  screen.frame(now);
  for (const [x, y] of [first, second]) {
    screen.pointer(POINTER_DOWN, 0, x, y, now, true);
    screen.pointer(POINTER_UP, 0, x, y, now + 20, true);
    screen.frame(now + 30);
    now += wait;
  }
  screen.insert("z");
  screen.frame(now + 30);
  screen.tree.unmount();
  return word.get();
}
test("a click on a button and then one on a field put the caret, and do not take the word", () => { expect(typed([20, 20], [190, 60], 100)).toBe("helloz"); });
test("two clicks far apart in one field put the caret", () => { expect(typed([4, 60], [190, 60], 100)).toBe("helloz"); });
test("two clicks at one spot take the word", () => { expect([typed([20, 60], [22, 61], 100), typed([190, 60], [190, 60], 400)]).toEqual(["z", "helloz"]); });
