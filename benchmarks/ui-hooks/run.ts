// What `hooks` and `signals` have in common: a page of `COUNT` components, one of them changed at a time, and all of them at once.
import { console } from "native:console";
import { performance } from "native:performance";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";
import type { UINode } from "@meedwire/ts-native-ui";

const TIMES = 4000, ALL = 40;
export const COUNT = 1000;
export function measure(page: () => UINode, one: (i: number) => void, all: () => void): void {
  const start = performance.now(), shown = new ScenePage(page(), parse(".row { height: 20px; }"), 400, 800, 1, {}), mounted = performance.now();
  for (let i = 0; i < TIMES; i++) { one(i % COUNT); shown.frames(); }
  const ones = performance.now();
  for (let i = 0; i < ALL; i++) { all(); shown.frames(); }
  const alls = performance.now();
  console.log(`mount ${((mounted - start) * 1000 / COUNT).toFixed(2)} us each; one ${((ones - mounted) * 1000 / TIMES).toFixed(2)} us; all ${((alls - ones) * 1000 / ALL / COUNT).toFixed(2)} us each`);
}
