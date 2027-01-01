// `JsonReader<T>` of `native:json`: a generic function reads JSON in the form of its caller's `T`, and a text with another form is refused (KNOWN_ISSUES §611).
import { console } from "native:console";
import "native:string";
import { JSON, jsonReader } from "native:json";
import type { JsonReader } from "native:json";

interface Item { id: number; tags: string[]; note?: string }
interface Reply<T> { data: T; status: number }

/** Reads for its caller, whose type it does not know. */
function load<T>(text: string, status = 200, read?: JsonReader<T>): Reply<T> {
  return { data: jsonReader(read)(text), status };
}

/** One more generic function in the middle passes the reader on. */
async function later<T>(text: string, read?: JsonReader<T>): Promise<T> {
  await Promise.resolve();
  return load<T>(text, 201, read).data;
}

class Store<T> {
  constructor(private readonly read: JsonReader<T>) {}
  open(text: string): T { return this.read(text); }
}

/** The compiler puts the reader in a `new` too, also through a class that extends this one. */
class Box<T> {
  constructor(private readonly text: string, private readonly read?: JsonReader<T>) {}
  open(): T { return jsonReader(this.read)(this.text); }
}
class ItemBox extends Box<Item> {}
class OneBox extends Box<Item> { constructor(id: string) { super(`{"id":${id},"tags":[]}`); } }

interface Api { get<T>(text: string, status?: number, read?: JsonReader<T>): Reply<T> }
const api: Api = { get: load };

function tell(what: () => string): void {
  try { console.log(what()); } catch (error) { console.log("refused", error instanceof Error); }
}

async function main(): Promise<void> {
  tell(() => String(load<Item>('{"id":7,"tags":["a","b"]}').data.tags.length));
  tell(() => String(load<Item>('{"id":7}').data.tags.length));
  tell(() => String(load<Item>("[]").data.id));
  tell(() => String(api.get<Item[]>('[{"id":1,"tags":[]},{"id":2,"tags":["z"]}]').data.map((one) => one.id + one.tags.length).join()));
  tell(() => String(api.get<Item[]>('{"id":1}').data.length));
  tell(() => load<string>('"text"').data.toUpperCase());
  tell(() => load<string>("5").data.toUpperCase());
  tell(() => String(load<number | null>("null").data));
  tell(() => JSON.stringify(load<Record<string, number>>('{"a":1}').data));
  tell(() => typeof load("[1]").data);
  tell(() => typeof load<void>("whatever").data);
  tell(() => new Store(jsonReader<Item>()).open('{"id":3,"tags":["k"],"note":"n"}').note ?? "none");
  tell(() => String(new Box<Item>('{"id":3,"tags":["k","l"]}').open().tags.length));
  tell(() => String(new Box<Item>('{"id":"3","tags":[]}').open().id));
  tell(() => String(new ItemBox('{"id":4}').open().id));
  tell(() => String(new OneBox("8").open().id));
  tell(() => String(new OneBox("true").open().id));
  // A field that the type does not name is passed over, as long as it is JSON; `JSON.parse<T>`, written with its T, still refuses it.
  tell(() => JSON.stringify(load<Item>('{"new":{"a":[1,"}"],"b":null},"id":5,"more":-1.5e3,"tags":["t"],"last":"\\u00e9"}').data));
  tell(() => JSON.stringify(load<Item[]>('[{"id":6,"tags":[],"x":[{"id":"no"}]}]').data));
  tell(() => String(load<Item>('{"id":5,"tags":[],"x":[1,}').data.id));
  tell(() => String(load<Item>('{"x":1,"tags":[]}').data.id));
  tell(() => String(JSON.parse<Item>('{"id":5,"tags":[],"x":1}').id));
  const maybe: Api | undefined = later.length > 5 ? undefined : api;
  tell(() => String(maybe?.get<Item>('{"id":4,"tags":["x"]}', 200)?.data.tags.length));
  tell(() => [1, 2].map((id) => load<Item>(`{"id":${id},"tags":[]}`, id).data.id + 1).join());
  // Kept under a type that says nothing of the reader, the function has none: it says so instead of giving something that is not an Item.
  const bare: (text: string) => Reply<Item> = load;
  tell(() => String(bare('{"id":1,"tags":[]}').data.id));
  const item: Item = (await later<Item>('{"id":9,"tags":["q"]}'));
  console.log(item.id, item.tags[0]);
  try { console.log((await later<Item>('{"id":"9","tags":[]}')).id); } catch (error) { console.log("refused later", error instanceof Error); }
}
void main();
