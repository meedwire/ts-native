// A program whose only readers take a text of any form, or do not read it (KNOWN_ISSUES §611).
import { console } from "native:console";
import { jsonReader } from "native:json";
import type { JsonReader } from "native:json";

function load<T>(text: string, read?: JsonReader<T>): T { return jsonReader(read)(text); }
class Box<T = unknown> {
  constructor(private readonly text: string, private readonly read?: JsonReader<T>) {}
  open(): T { return load<T>(this.text, this.read); }
}

const list = load("[1,2]"), box: Box = new Box('"text"');
console.log(Array.isArray(list), box.open() === "text", typeof load<void>("whatever"));
