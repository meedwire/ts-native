import { plugin } from "bun";
import { expect, test } from "bun:test";

plugin({
  name: "native modules of the channel",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
    build.module("native:timers", () => ({ exports: { setTimeout }, loader: "object" }));
    build.module("native:json", () => ({ exports: { JSON, jsonReader: <T>(read: T): T => read }, loader: "object" }));
  },
});
const { BroadcastChannel } = await import("./broadcast-channel.ts");

interface State { phase: string; tries: number[] }
function readState(text: string): State {
  const { phase, tries }: Partial<State> = JSON.parse(text);
  if (typeof phase !== "string" || tries === undefined) throw new TypeError("not a state");
  return { phase, tries };
}
/** The tasks that were asked before this one are done. */
const settled = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });
function nameOf(run: () => void): string {
  try { run(); } catch (error) { return error instanceof DOMException ? error.name : "another error"; }
  return "nothing";
}

test("every other channel of the name gets a copy, in the order in which they were made, and never inside postMessage", async () => {
  const from = new BroadcastChannel("one", readState), first = new BroadcastChannel("one", readState), second = new BroadcastChannel("one", readState), other = new BroadcastChannel("two", readState);
  const got: string[] = [], state: State = { phase: "qr", tries: [1] };
  from.onmessage = () => { got.push("itself"); };
  other.onmessage = () => { got.push("other name"); };
  second.onmessage = ({ data }) => { got.push(`second ${data.phase} ${data.tries.length}`); };
  first.addEventListener("message", ({ data }) => {
    got.push(`first ${data.phase} ${data.tries.length}`);
    data.tries.push(2);
  });
  from.postMessage(state);
  state.phase = "changed";
  expect(got).toEqual([]);
  await settled();
  expect(got).toEqual(["first qr 1", "second qr 1"]);
});

test("a closed channel neither posts nor gets what was on its way", async () => {
  const from = new BroadcastChannel("closed", readState), to = new BroadcastChannel("closed", readState), got: string[] = [];
  to.onmessage = () => { got.push("late"); };
  from.postMessage({ phase: "qr", tries: [] });
  to.close();
  to.close();
  await settled();
  expect(got).toEqual([]);
  expect(nameOf(() => { to.postMessage({ phase: "qr", tries: [] }); })).toBe("InvalidStateError");
});

test("what has no JSON is refused where it is posted, and what the reader refuses is a messageerror", async () => {
  const from = new BroadcastChannel<unknown>("form", JSON.parse), to = new BroadcastChannel("form", readState), got: string[] = [];
  to.onmessage = () => { got.push("message"); };
  to.onmessageerror = ({ data }) => { got.push(`error ${data}`); };
  expect(nameOf(() => { from.postMessage(() => {}); })).toBe("DataCloneError");
  expect(nameOf(() => { from.postMessage(1n); })).toBe("DataCloneError");
  from.postMessage({ phase: 3 });
  await settled();
  expect(got).toEqual(["error null"]);
});

test("a handler is one listener, however many times it is set", async () => {
  const from = new BroadcastChannel("handler", readState), to = new BroadcastChannel("handler", readState), got: string[] = [];
  to.onmessage = () => { got.push("old"); };
  to.addEventListener("message", () => { got.push("once"); }, { once: true });
  to.onmessage = () => { got.push("new"); };
  from.postMessage({ phase: "qr", tries: [] });
  await settled();
  to.onmessage = null;
  from.postMessage({ phase: "qr", tries: [] });
  await settled();
  expect(got).toEqual(["new", "once"]);
});
