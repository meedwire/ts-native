import { console } from "native:console";
import { useBears } from "./function_properties_store.ts";

/** A function that carries properties: what a client or a store hands to the program. */
interface Client {
  (path: string): string;
  get(path: string): string;
  readonly defaults: { base: string };
  hits: number;
  note?: string;
}

function makeClient(base: string): Client {
  const defaults = { base };
  const call = (path: string): string => "call " + defaults.base + path;
  return Object.assign(call, { get: (path: string): string => "get " + defaults.base + path, defaults, hits: 0 });
}

function counter(step: number): number { return counter.total + step; }
counter.total = 40;
counter.label = "steps";

function local(tag: string): { (): string; again: () => string } {
  function say(): string { return "say " + tag; }
  say.again = (): string => say() + "!";
  return say;
}

const client = makeClient("/a");
const other = makeClient("/b");
console.log(client("/1"), client.get("/2"), other.get("/3"));
client.defaults.base = "/c";
client.hits += 2;
console.log(client("/1"), client.get("/2"), client.hits, other.hits, other("/1"));
console.log(client.note === undefined, typeof client, Object.keys(client).join(","));
client.note = "kept";
console.log(client.note, other.note === undefined, "get" in client, "gone" in client);

console.log(counter(2), counter.label);
counter.total = 1;
console.log(counter(2));
console.log(local("x")(), local("y").again());

// What a function carries lives as long as the function, and what it closes over still does.
const kept: Client[] = [];
for (let round = 0; round < 300; round++) {
  for (let at = 0; at < 100; at++) {
    const made = makeClient("/" + round + "-" + at);
    made.note = "note " + round;
    if (at === 0) kept.push(made);
  }
}
let right = 0;
for (let round = 0; round < kept.length; round++) {
  const one = kept[round]!;
  if (one("/p") === "call /" + round + "-0/p" && one.get("/p") === "get /" + round + "-0/p" && one.note === "note " + round && one.hits === 0) right++;
}
console.log(right, kept.length);

// The keys of a function are the ones written on it; a copy takes them and leaves the call behind.
const copied = { ...client };
console.log(Object.keys(copied).join(","), copied.note, Object.entries(client).length, Object.keys(makeClient).length);

// A store made in another file: its hook is called with one argument or none, and carries the store.
const stop = useBears.subscribe((state, before) => { console.log("bears", before.bears, "->", state.bears); });
useBears.setState((state) => ({ ...state, bears: state.bears + 1 }));
stop();
useBears.setState((state) => ({ ...state, bears: state.bears * 10 }));
console.log(useBears().name, useBears((state) => state.bears), useBears.getState().bears, useBears.getInitialState().bears, useBears.persist.name);
useBears.persist.clear();
console.log(useBears((state) => state.bears + 1), Object.keys(useBears).join(","));
