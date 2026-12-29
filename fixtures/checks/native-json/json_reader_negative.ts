// A `T` that is still open where the text is read, or a reader that nobody could put, is refused while compiling (KNOWN_ISSUES §611).
import { console } from "native:console";
import { JSON, jsonReader } from "native:json";
import type { JsonReader } from "native:json";

interface Item { id: number; tags: string[] }

function load<T>(text: string, read?: JsonReader<T>): T { return jsonReader(read)(text); }
function blind<T>(text: string): T { return JSON.parse<T>(text); }
function forgets<T>(text: string): T { return load<T>(text); }
class Store<T> {
  constructor(private readonly text: string, private readonly read?: JsonReader<T>) {}
  open(): T { return load<T>(this.text, this.read); }
}

console.log(blind<Item>("{}").id, forgets<Item>("{}").id, new Store<Item>("{}").open().id, load<{ when: () => void }>("{}"));
