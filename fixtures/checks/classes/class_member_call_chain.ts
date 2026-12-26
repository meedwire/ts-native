import { console } from "native:console";
import "native:string";

interface Entry { name: string; value: number; }

class Lookup {
  entries: Entry[];
  length: number;
  calls: number;

  constructor() {
    this.entries = [{ name: "first", value: 7 }, { name: "second", value: 11 }];
    this.length = 23;
    this.calls = 0;
  }

  indexed(index: number): Entry { this.calls++; return this.entries[index]; }
  read(index: number): string { return this.indexed(index).name; }
  self(): Lookup { this.calls++; return this; }
}

function classLength(input: Lookup): number { return input.length; }
function arrayLength(input: Entry[]): number { return input.length; }
function readTextLength(input: string): number { return input.length; }
function objectLength(input: { length: number }): number { return input.length; }
function entryBytes(input: Entry[], index: number): number { return input[index].name.byteLength; }
function entryChar(input: Entry[], index: number): number { return input[index].name.byteAt(1); }
function repeatedLength(input: { length: string }): number { return input.length.length; }

const lookup = new Lookup();
if (lookup.read(1) !== "second" || lookup.indexed(0).value !== 7) throw new Error("MEMBER_CALL_CHAIN");
if (lookup.self().self().read(0) !== "first" || lookup.calls !== 5) throw new Error("CHAIN_SINGLE_EVAL");
if (classLength(lookup) !== 23 || classLength(lookup.self()) !== 23) throw new Error("CLASS_LENGTH");
if (arrayLength(lookup.entries) !== 2 || readTextLength("abc") !== 3) throw new Error("BUILTIN_LENGTH");
if (objectLength({ length: 37 }) !== 37) throw new Error("OBJECT_LENGTH");
if (entryBytes(lookup.entries, 1) !== 6 || entryChar(lookup.entries, 0) !== 105) throw new Error("INDEXED_STRING_CHAIN");
if (lookup.indexed(1).name.byteLength !== 6 || repeatedLength({ length: "four" }) !== 4) throw new Error("STRING_RECEIVER_CHAIN");
lookup.entries.length = lookup.entries.length - 1;
if (lookup.entries.length !== 1 || lookup.entries[0].name !== "first") throw new Error("CLASS_ARRAY_LENGTH_SHRINK");
lookup.entries.length = 0;
lookup.entries.push({ name: "new", value: 42 });
if (arrayLength(lookup.entries) !== 1 || lookup.indexed(0).value !== 42) throw new Error("CLASS_ARRAY_LENGTH_REUSE");
console.log("CLASS_MEMBER_CALL_CHAIN_PASS");
