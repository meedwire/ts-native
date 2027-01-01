// What a typed read says of a text with another form: where it is, what was expected and what kind of thing came. Never the value (KNOWN_ISSUES §749).
import "native:string";
import { console } from "native:console";
import { JSON, jsonReader } from "native:json";

interface Item { nome: string; preco: number; ativo: boolean; nota?: string; peso: number | null; codigo: string | number; loja: { ruas: string[] } | null }
interface Pedido { itens: Item[]; precos: Record<string, { valor: number }>; "c\"d"?: number; pai?: Pedido | null }

const said = (run: () => unknown): string => { try { run(); return "accepted"; } catch (error) { return error instanceof SyntaxError ? error.message : "?"; } };
const item = (changes: string): string => `{"nome":"a,[{","preco":1,"ativo":true,"peso":null,"codigo":"x","loja":{"ruas":["b","c"]}${changes}}`;
const order = (one: string, more = ""): string => `{"itens":[${item("")}, ${item("")},${one}],"precos":{}${more}}`;
const read = jsonReader<Pedido>();

const texts = [
  order(item("")),
  // The same key twice: the reader takes neither, so each change is written in an item of its own.
  order(item("").replace('"preco":1', '"preco":"12,50"')),
  order(item("").replace('"nome":"a,[{"', '"nome": 7')),
  order(item("").replace('"ativo":true', '"ativo":[true]')),
  order(item(',"nota":null')),
  order(item("").replace('"peso":null', '"peso":"1"')),
  order(item("").replace('"peso":null', '"peso":true')),
  order(item("").replace('"codigo":"x"', '"codigo":null')),
  order(item("").replace('["b","c"]', '["b","c",{"d":1}]')),
  order(item("").replace('["b","c"]', '{}')),
  order(item("").replace('{"ruas":["b","c"]}', '"rua"')),
  order(item("").replace('"preco":1,', '')),
  order("{}"),
  order("3"),
  order(item(""), ',"c\\u0022d":"x"'),
  order(item(""), ',"pai":{"itens":[],"precos":{"529.982.247-25":{"valor":1},"111.444.777-35":{"valor":"2"}}}'),
  order(item(""), ',"pai":{"itens":[],"precos":{"529.982.247-25":{}}}'),
  order(item(""), ',"pai":{"itens":[],"precos":[]}'),
  order(item(',"nome":"again"')),
  "[]", "null", "", "  ", "{", '{"itens"', '{"itens":', '{"itens":[', '{"itens":[{"nome":', '{"itens":nope}', '{"itens":[],"precos":{1:2}}', '{"itens":[],"precos":{"a":{"valor":-}}}', '{"itens":[],"precos":{}} 1',
];
for (const text of texts) {
  const one = said(() => read(text)), other = said(() => JSON.parse<Pedido>(text));
  console.log(one);
  if (one !== other) console.log("JSON.parse<T>:", other);
}
// Only `JSON.parse<T>` refuses a field that the type does not have.
console.log(said(() => read(order(item(',"novo":[1]')))), "|", said(() => JSON.parse<Pedido>(order(item(',"novo":[1]')))));
console.log(said(() => jsonReader<number>()('"1"')), "|", said(() => jsonReader<string[]>()('["a",null]')), "|", said(() => jsonReader<Record<string, number>>()('{"a":{}}')), "|", said(() => jsonReader<string | number>()("true")), "|", said(() => jsonReader<number>()("-x")));
console.log("TYPED_PATHS_DONE");
