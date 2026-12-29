// What a change of one component costs, by the count of what is done and not by time: only who changed runs, and nothing is made for the others.
import { expect, test } from "bun:test";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { parse } from "@meedwire/ts-native-ui-css";
import { boxesArranged } from "@meedwire/ts-native-ui-engine/box-tree/layout";
import { candidatesSeen, placesLooked } from "@meedwire/ts-native-ui-engine/box-tree/tree";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "./index.ts";

const ROWS = 500, sheet = parse(".row{height:20px}");
function show(page: UINode): ScenePage { const shown = new ScenePage(page, sheet, 400, 800, 1, {}); shown.frames(); return shown; }

test("a state changes one text in a list: only its component runs, and the others are not looked at", () => {
  const sets: (() => void)[] = [];
  let runs = 0;
  const Row = ({ index }: { index: number }): UINode => {
    const [count, setCount] = useState(0);
    runs += 1;
    sets[index] = () => setCount((n) => n + 1);
    return jsx("div", { className: "row", children: `${index}:${count}` });
  };
  const page = show(jsx("div", { children: Array.from({ length: ROWS }, (_, index) => jsx(Row, { index }, index)) })), tree = page.screen.tree;
  expect(runs).toBe(ROWS);
  const places = tree.places.slice();
  for (const at of [0, 250, ROWS - 1]) {
    const before = [runs, boxesArranged, candidatesSeen, placesLooked];
    sets[at]!();
    page.frames();
    expect(runs - before[0]!).toBe(1);
    expect(boxesArranged - before[1]!).toBeLessThanOrEqual(2);
    expect(candidatesSeen - before[2]!).toBeLessThanOrEqual(2);
    expect(placesLooked - before[3]!).toBeLessThanOrEqual(1);
  }
  // The places of the others are the same ones: nothing was made again.
  expect(tree.places.filter((place, i) => place !== places[i]).length).toBeLessThanOrEqual(6);
  const still = [runs, boxesArranged, candidatesSeen, placesLooked];
  for (let i = 0; i < 100; i++) expect(tree.update()).toBe(false);
  expect([runs, boxesArranged, candidatesSeen, placesLooked]).toEqual(still);
  page.close();
});

test("what leaves the page gives back all it had", () => {
  const shared = signal(0), shown = signal(true);
  let alive = 0;
  const One = (): UINode => {
    const [n] = useState(0), ref = useRef(0), twice = useMemo(() => n * 2, [n]), tell = useCallback(() => ref.current, []);
    useLayoutEffect(() => { alive += 1; return () => { alive -= 1; }; }, []);
    useEffect(() => { alive += 1; return () => { alive -= 1; }; }, []);
    return jsx("p", { children: `${shared.get()}${twice}${tell()}` });
  };
  const All = (): UINode => shown.get() ? jsx("div", { children: Array.from({ length: 100 }, (_, i) => jsx(One, {}, i)) }) : "none";
  const page = show(jsx("div", { children: jsx(All, {}) })), places = page.screen.tree.places.length;
  expect([alive, shared.cell.watchers.length]).toEqual([200, 100]);
  for (let turn = 0; turn < 3; turn++) {
    shown.set(false);
    page.frames();
    expect([alive, shared.cell.watchers.length]).toEqual([0, 0]);
    shown.set(true);
    page.frames();
    expect([alive, shared.cell.watchers.length, page.screen.tree.places.length]).toEqual([200, 100, places]);
  }
  page.close();
  expect([alive, shared.cell.watchers.length]).toEqual([0, 0]);
});
