// The typed parse compares each key where it is in the text, and copies what it read only when the same text comes again.
import { console } from "native:console";
import { JSON } from "native:json";
import "native:array"; import "native:object"; import "native:string";
interface Odd { "": number; "é": string; "a\"b": number; "日本": boolean; plain?: string; plaid?: string }
interface Two { ab: number; ac: number; b?: { c: number[] } }
interface Rec { m: Record<string, number> }
const show = (run: () => string): void => { try { console.log(run()); } catch (error) { console.log(error instanceof Error ? error.message : "?"); } };
show(() => { const o = JSON.parse<Odd>('{"":1,"é":"x","a\\"b":2,"日本":true,"plaid":"q"}'); return `${o[""]} ${o["é"]} ${o["a\"b"]} ${String(o["日本"])} ${o.plain ?? "-"} ${o.plaid ?? "-"}`; });
show(() => { const o = JSON.parse<Odd>(' { "\\u00e9" : "y" , "\\u65e5本" : false , "a\\u0022b" : 3 , "" : 9 , "pl\\u0061in" : "z" } '); return `${o[""]} ${o["é"]} ${o["a\"b"]} ${String(o["日本"])} ${o.plain ?? "-"} ${o.plaid ?? "-"}`; });
for (const text of ['{"ab":1,"ac":2}', '{"ac":2,"ab":1,"b":{"c":[1,2,3]}}', '{"ab":1}', '{"ab":1,"ab":2,"ac":1}', '{"ab":1,"\\u0061b":2,"ac":1}', '{"ab":1,"ac":2,"zz":3}', '{"ab":1,"ac":2,"a":3}', '{"ab":1,"ac":2,"":3}', '{ab:1}', '{"ab" 1}', '{"ab', '{"a\\', '{"a\\q":1}', '{"a\tb":1}', '{"ab":1,}', '{"ab":1 "ac":2}', '{', '{}', '{"ab":"1","ac":2}', '{"ab":1,"ac":2} x'])
  show(() => { const t = JSON.parse<Two>(text); return `${text} -> ${t.ab} ${t.ac} ${(t.b?.c ?? []).join("+")}`; });
show(() => { const r = JSON.parse<Rec>('{"m":{"k":1,"\\u006b2":2,"":3}}').m; return Object.keys(r).join("|"); });
interface Box { n: number; list: number[] }
interface Other { n: number }
const again = ['{"n":1,', '"list":[1,2]}'].join(""), short = ['{"n":', "7}"].join("");
for (let i = 0; i < 5; i++) {
  const box = JSON.parse<Box>(again);
  box.n += i;
  box.list.push(i);
  // Another type in between, sometimes: what is remembered is one text and one type.
  if (i === 3) console.log(JSON.parse<Other>(short).n);
  console.log(`${box.n} ${box.list.join("+")}`);
}
