// A `T` that is still open where the text is read, or that has a part that JSON does not have, is refused while compiling, in a call and in a `new` (KNOWN_ISSUES §611).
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
function keeps<T>(text: string): T { return new Store<T>(text).open(); }

console.log(blind<Item>("{}").id, forgets<Item>("{}").id, keeps<Item>("{}").id, new Store<{ stop: () => void }>("{}"), load<{ when: () => void }>("{}"));
