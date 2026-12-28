import { expect, test } from "bun:test";
import { activityState } from "./activity-state.ts";

test("activity tells only changes, until it is stopped", () => {
  const state = activityState(true), heard: boolean[] = [], stop = state.onChange((active) => heard.push(active));
  state.tell(true);
  state.tell(false);
  state.tell(false);
  state.tell(true);
  stop();
  state.tell(false);
  expect(heard).toEqual([false, true]);
  expect(state.isActive()).toBe(false);
});
