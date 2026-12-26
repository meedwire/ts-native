// `JSON.parse<T>` with `Record<string, X>` and with a type inside itself, as Firestore answers (KNOWN_ISSUES §446).
import "native:string";
import { console } from "native:console";
import { JSON } from "native:json";
type Line = { name: string; price: number; note?: string };
const byName = JSON.parse<Record<string, Line>>('{"x":{"price":1,"name":"q"},"y":{"name":"w","note":"n","price":2.5}}');
for (const [key, line] of Object.entries(byName)) console.log(key, line.name, line.price, line.note ?? "-");
console.log(Object.keys(byName).join(), Object.values(byName).length);
const groups = JSON.parse<{ groups: Record<string, number[]>; empty: Record<string, string>; maybe: Record<string, boolean> | null }>(
  '{ "groups" : { "a" : [1, 2] , "b":[] }, "empty": {}, "maybe": null }');
console.log(Object.entries(groups.groups).map(([k, v]) => k + v.length).join(), Object.keys(groups.empty).length, groups.maybe === null);
// The type inside itself, as Firestore's values are.
interface Value { stringValue?: string; integerValue?: string; arrayValue?: { values?: Value[] }; mapValue?: { fields?: Record<string, Value> } }
function show(v: Value): string {
  if (v.stringValue !== undefined) return v.stringValue;
  if (v.arrayValue !== undefined) return `[${(v.arrayValue.values ?? []).map(show).join()}]`;
  if (v.mapValue !== undefined) return `{${Object.entries(v.mapValue.fields ?? {}).map(([k, one]) => k + ":" + show(one)).join()}}`;
  return "#" + (v.integerValue ?? "");
}
const text = '{"mapValue":{"fields":{"nome":{"stringValue":"é"},"itens":{"arrayValue":{"values":[{"integerValue":"3"},{"mapValue":{"fields":{"b":{"stringValue":"c"}}}},{"arrayValue":{}}]}}}}}';
const first = JSON.parse<Value>(text), second = JSON.parse<Value>(text);
console.log(show(first), show(second), JSON.stringify(first) === text);
first.mapValue = { fields: {} }; console.log(show(first), show(second), show(JSON.parse<Value>(text)));
type Node = { value: number; next: Node | null };
let sum = 0; for (let n: Node | null = JSON.parse<Node>('{"value":1,"next":{"next":{"value":3,"next":null},"value":2}}'); n !== null; n = n.next) sum += n.value;
console.log(sum);
// Same field names, other types.
type A = { v: string; kids: A[] }; type B = { v: number; kids: B[] };
console.log(JSON.parse<A>('{"v":"1","kids":[{"v":"2","kids":[]}]}').kids[0]!.v + "!", JSON.parse<B>('{"v":1,"kids":[{"v":2,"kids":[]}]}').kids[0]!.v + 1);
type Even = { odd?: Odd; n: number }; type Odd = { even?: Even; n: number };
console.log(JSON.parse<Even>('{"n":0,"odd":{"n":1,"even":{"n":2}}}').odd?.even?.n ?? -1, JSON.parse<Odd>('{"n":1,"even":{"n":2,"odd":{"n":3}}}').even?.odd?.n ?? -1);
