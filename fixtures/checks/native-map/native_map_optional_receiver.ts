import { console } from "native:console";
import { Map } from "native:map";

interface Box {
  fields: Map<string, number>;
}
interface Owner {
  box: Box | undefined;
}
let reads = 0;
let keys = 0;
function loadBox(owner: Owner): Box | undefined {
  reads += 1;
  return owner.box;
}
function key(): string {
  keys += 1;
  return "x";
}
function read(owner: Owner): number | undefined {
  return loadBox(owner)?.fields.get(key());
}
function size(owner: Owner): number | undefined {
  return owner.box?.fields.size;
}
const present: Owner = { box: { fields: new Map<string, number>() } };
const absent: Owner = { box: undefined };
present.box?.fields.set("x", 42);
if (read(present) !== 42 || reads !== 1 || keys !== 1) throw new Error("present receiver");
if (read(absent) !== undefined || Number(reads) !== 2 || Number(keys) !== 1) throw new Error("absent receiver");
if (size(absent) !== undefined || size(present) !== 1) throw new Error("size");
interface ObjectKey { id: number }
interface Entry { label: string }
interface WindowState { scalarMeasures: Map<ObjectKey, Entry> | undefined }

const token: ObjectKey = { id: 1 };
const stored: Entry = { label: "cached" };
let keyEffects = 0;
function objectKey(): ObjectKey {
  keyEffects += 1;
  return token;
}
function direct(map: Map<ObjectKey, Entry> | undefined, expected: Entry | undefined): void {
  const before = keyEffects;
  const value = map?.get(objectKey());
  const found = map?.has(objectKey());
  if (value !== expected || found !== (map === undefined ? undefined : true)) throw new Error("direct map");
  if (keyEffects !== before + (map === undefined ? 0 : 2)) throw new Error("direct effects");
}
function nested(previous: WindowState | undefined, expected: Entry | undefined): void {
  const before = keyEffects;
  const value = previous?.scalarMeasures?.get(objectKey());
  const found = previous?.scalarMeasures?.has(objectKey());
  if (value !== expected || found !== (expected === undefined ? undefined : true)) throw new Error("nested map");
  if (keyEffects !== before + (expected === undefined ? 0 : 2)) throw new Error("nested effects");
}
const table = new Map<ObjectKey, Entry>();
table.set(token, stored);
direct(undefined, undefined);
direct(table, stored);
nested(undefined, undefined);
nested({ scalarMeasures: undefined }, undefined);
nested({ scalarMeasures: table }, stored);
interface HeightWindow { stableDescendants: Map<ObjectKey, number> | undefined }
function height(window: HeightWindow, node: ObjectKey): number | undefined {
  return window.stableDescendants?.get(node);
}
function missing(window: WindowState, node: ObjectKey): boolean {
  return !window.scalarMeasures?.has(node);
}
const heights = new Map<ObjectKey, number>();
heights.set(token, 0);
const other: ObjectKey = { id: 1 };
if (height({ stableDescendants: heights }, token) !== 0 ||
    height({ stableDescendants: heights }, other) !== undefined ||
    height({ stableDescendants: undefined }, token) !== undefined) throw new Error("height");
if (missing({ scalarMeasures: table }, token) || !missing({ scalarMeasures: table }, other) ||
    !missing({ scalarMeasures: undefined }, token)) throw new Error("negated has");
let receiverReads = 0;
function loadMap(window: WindowState): Map<ObjectKey, Entry> | undefined {
  receiverReads += 1;
  return window.scalarMeasures;
}
function lookup(window: WindowState): Entry | undefined {
  return loadMap(window)?.get(objectKey());
}
if (lookup({ scalarMeasures: undefined }) !== undefined || receiverReads !== 1 || keyEffects !== 4)
  throw new Error("absent map evaluation");
if (lookup({ scalarMeasures: table }) !== stored || Number(receiverReads) !== 2 || Number(keyEffects) !== 5)
  throw new Error("present map evaluation");
console.log("MAP_OPTIONAL_OK");
