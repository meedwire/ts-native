// A typed parse of values that may be null or of more than one kind: read by their place, as every other field.
import "native:string";
import { console } from "native:console";
import { JSON } from "native:json";

interface Tag { name: string; color?: string | null }
interface Row { id: string | number; group?: string | null; tag: Tag | null; tags?: Tag[] | null; on: boolean | null; size: number | null }

function rows(text: string): Row[] {
  const { list } = JSON.parse<{ list?: Row[] }>(text);
  if (list === undefined) throw new Error("no list");
  return list;
}
function said(row: Row): string {
  return [row.id, row.group ?? "-", row.tag?.name ?? "-", row.tag?.color ?? "-", row.tags?.length ?? "-", row.on ?? "-", row.size ?? "-"].join(" ");
}

console.log("NATIVE_JSON_PARSE_UNIONS_START");
const text = '{"list":[{"id":"a","group":null,"tag":null,"tags":null,"on":null,"size":null},' +
  '{"id":-7,"group":"g","tag":{"name":"t","color":null},"tags":[{"name":"x"},{"name":"y","color":"red"}],"on":true,"size":1.5}, {"id":2,"tag":{"name":"u","color":"blue"},"on":false,"size":0}]}';
// The second time comes from the template of the first.
for (let i = 0; i < 2; i++) {
  const list = rows(text);
  console.log(list.length);
  for (const row of list) console.log(said(row));
  const last = list[1];
  if (last !== undefined && last.tag !== null) last.tag.name = "changed";
}
console.log(rows('{"list":[]}').length, String(JSON.parse<number | null>("null")), String(JSON.parse<string | number>(" 12 ")));
for (const wrong of ['{"list":[{"id":true,"tag":null,"on":null,"size":null}]}', '{"list":[{"id":"a","tag":"x","on":null,"size":null}]}']) {
  try { rows(wrong); console.log("accepted"); } catch (error) { console.log(error instanceof Error ? error.message : "?"); }
}
// A method called on what was parsed starts at the same place of the source.
console.log(JSON.parse<Tag[]>('[{"name":"x"},{"name":"y"}]').map((tag) => tag.name).join("+"), JSON.parse<number[]>("[3,1,2]").slice(1).length, JSON.stringify([1]).slice(1, 2));
console.log("NATIVE_JSON_PARSE_UNIONS_DONE");
