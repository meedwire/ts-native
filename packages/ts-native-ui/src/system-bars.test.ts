import { expect, test } from "bun:test";
import * as hidden from "./hidden-bars.ts";
import { systemBars as computer } from "@meedwire/ts-native-ui/system-bars";
import { systemBars as phone } from "./system-bars.ios.ts";

const now = (): boolean[] => [hidden.statusHidden, hidden.navigationHidden];
test("each bar of a phone goes and comes back by itself, or both", () => {
  phone.hide("status");
  expect(now()).toEqual([true, false]);
  phone.hide();
  expect(now()).toEqual([true, true]);
  phone.show("navigation");
  expect(now()).toEqual([true, false]);
  phone.show();
  expect(now()).toEqual([false, false]);
});
test("a computer has none", () => {
  computer.hide();
  expect(now()).toEqual([false, false]);
});
