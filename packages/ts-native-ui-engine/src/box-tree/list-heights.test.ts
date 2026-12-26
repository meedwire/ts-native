import { expect, test } from "bun:test";
import { heightOf, listHeights, listOffset, listWindow, measureRow, rowAt } from "./list-heights.ts";

// The same question answered by going over every row.
function reference(heights: number[], top: number, view: number, around: number) {
  const total = heights.reduce((a, b) => a + b, 0), scrollTop = Math.max(0, Math.min(top, total - view));
  const from = Math.max(0, scrollTop - around), to = Math.min(total, scrollTop + view + around);
  let start = 0, before = 0;
  while (start < heights.length && before + heights[start]! <= from) before += heights[start++]!;
  let end = start, bottom = before;
  while (end < heights.length && bottom < to) bottom += heights[end++]!;
  return { start, end, before, after: total - bottom, total, scrollTop };
}

test("1,000 rows of several heights match a linear scan through jumps, new measurements and another order", () => {
  const keys = Array.from({ length: 1000 }, (_, i) => "id-" + i), heights = keys.map(() => 48), list = listHeights(keys, 48);
  for (let i = 0; i < 2000; i++) {
    const row = (i * 613) % 1000, top = (i * 19237) % 60000;
    heights[row] = 10 + (i * 37 % 307) / 4;
    measureRow(list, row, heights[row]!);
    expect(listWindow(list, top, 602, 90)).toEqual(reference(heights, top, 602, 90));
  }
  keys.reverse();
  heights.reverse();
  const turned = listHeights(keys, 50, list);
  let offset = 0;
  for (let i = 0; i < 1000; i++) {
    expect(listOffset(turned, i)).toBe(offset);
    expect(listWindow(turned, offset, 170, 0)).toEqual(reference(heights, offset, 170, 0));
    offset += heights[i]!;
  }
  expect(listOffset(turned, 1000)).toBe(offset);
});

test("a measured height follows its key, a guess does not", () => {
  const list = listHeights(["a", "b", "c", "d", "e"], 40);
  measureRow(list, 0, 70);
  measureRow(list, 4, 120);
  const next = listHeights(["e", "c", "new", "a"], 30, list);
  expect([0, 1, 2, 3].map((row) => heightOf(next, row))).toEqual([120, 30, 30, 70]);
  expect(next.measured).toEqual([true, false, false, true]);
});

test("edges, rows with no height, an empty list and a key that comes twice", () => {
  expect(listWindow(listHeights([], 50), 10, 100, 10)).toEqual(reference([], 10, 100, 10));
  expect(() => listHeights(["a", "a"], 50)).toThrow();
  const list = listHeights(["a", "b", "c"], 50);
  measureRow(list, 1, 0);
  for (const top of [-5, 0, 50, 9000]) expect(listWindow(list, top, 50, 0)).toEqual(reference([50, 0, 50], top, 50, 0));
  measureRow(list, 1, -1);
  measureRow(list, 1, NaN);
  measureRow(list, 3, 10);
  expect(listOffset(list, 3)).toBe(100);
});

test("the offset of a row with a fraction finds that row again", () => {
  const list = listHeights(Array.from({ length: 1000 }, (_, i) => "row-" + i), 33.3);
  for (let i = 0; i < 1000; i++) {
    expect(rowAt(list, listOffset(list, i), false)).toBe(i);
    expect(listWindow(list, listOffset(list, i), 1, 0).start).toBe(i);
  }
});
