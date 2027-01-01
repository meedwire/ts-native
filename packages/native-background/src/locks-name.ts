import "native:string";
import { mem } from "native:mem";
import { stringCharCodeAt } from "native:string";
import { digestOf } from "./channel-digest.ts";
import { withMemory } from "./channel-memory.ts";

/** The name of the file of a lock. A name takes any letter and any length, and a file does not, nor tells "A" from "a": this one is of its UTF-16. */
export function fileOf(name: string): string {
  return withMemory(name.length * 2 + 1, (at): string => {
    for (let i = 0; i < name.length; i++) mem.writeU16(at, i * 2, stringCharCodeAt(name, i));
    return digestOf(at, name.length * 2);
  });
}
