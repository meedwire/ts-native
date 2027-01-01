// A message between two processes: how many bytes the key and the text have, and then the two, in UTF-8.
import { foreign } from "native:ffi";
import type { ptr, usize, utf8 } from "native:ffi";
import { mem } from "native:mem";
import { free, take } from "./channel-memory.ts";
import type { Hears } from "./channel-types.ts";

const system = foreign.lib("c");
const sizeOf = system.fn<(text: utf8) => usize>("strlen");
const put = system.fn<(to: ptr, text: utf8, bytes: usize) => ptr>("memcpy");
// The search for nothing answers where it began: the text that is there, until its zero. JSON has none in it.
const textAt = system.fn<(at: ptr, what: utf8) => utf8>("strstr");

const HEAD = 8;
/** More than this at a time is not a message of an app. */
export const LARGEST = 64 * 1024 * 1024;

export interface Frame { readonly at: number; readonly bytes: number }
/** Who has the frame gives its memory back. */
export function frameOf(key: string, text: string): Frame {
  const first = sizeOf(key), second = sizeOf(text), at = take(HEAD + first + second);
  mem.writeU32(at, 0, first);
  mem.writeU32(at, 4, second);
  put(at + HEAD, key, first);
  put(at + HEAD + first, text, second);
  return { at, bytes: HEAD + first + second };
}

/** Puts together the messages of a connection, which come in pieces of any size. */
export class Frames {
  #at = take(HEAD);
  #size = HEAD;
  #filled = 0;
  /** The bytes of the key, once the sizes came. */
  #key = 0;

  /** `false` when what came is not a message. */
  addPiece(piece: number, bytes: number, hears: Hears): boolean {
    for (let from = 0; from < bytes;) {
      const more = Math.min(bytes - from, this.#size - this.#filled);
      mem.copy(this.#at + this.#filled, piece + from, more);
      from += more;
      this.#filled += more;
      if (this.#filled === this.#size && !this.#full(hears)) return false;
    }
    return true;
  }
  drop(): void { free(this.#at); }

  #full(hears: Hears): boolean {
    const at = this.#at, key = this.#key;
    let size = HEAD;
    if (key === 0) {
      const first = mem.readU32(at, 0), second = mem.readU32(at, 4);
      if (first === 0 || second === 0 || first + second > LARGEST) return false;
      this.#key = first;
      size = first + second;
    } else {
      this.#key = 0;
      const text = textOf(at + key, this.#size - key);
      hears(textOf(at, key), text);
    }
    free(at);
    this.#at = take(size);
    this.#size = size;
    this.#filled = 0;
    return true;
  }
}

function textOf(at: number, bytes: number): string {
  const ended = take(bytes + 1);
  mem.copy(ended, at, bytes);
  const text = textAt(ended, "");
  free(ended);
  return text;
}
