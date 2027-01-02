// toString, valueOf, next e then por um tipo que só diz o método.
import { console } from "native:console";
import { Date } from "native:date";
import { Map } from "native:map";
import "native:string";
function tenta(nome: string, f: () => string): void {
  try { console.log(nome + ": " + f()); } catch (e) { console.log(nome + ": ERRO " + (e instanceof Error ? e.message : "?")); }
}
class P { toString(): string { return "P!"; } }
const str = (x: unknown): string => String(x);
const txt = (x: { toString(): string }): string => x.toString();
const nx = (x: { next(): { done?: boolean; value?: unknown } }): string => String(x.next().value);
const vo = (x: { valueOf(): unknown }): string => String(x.valueOf());
const nome = (x: { readonly name: string; readonly message: string }): string => x.name + x.message;
const obj = { a: 1 };
const m = new Map<string, number>(); m.set("a", 1);
tenta("String(date)", () => String(str(new Date(0)).length > 10));
tenta("String(lista)", () => str([1, 2]));
tenta("String(obj)", () => str(new P()) + str({ a: 1 }) + str(true) + str(1.5) + str(null));
tenta("toString classe", () => txt(new P()));
tenta("toString texto", () => txt("oi"));
tenta("toString bool", () => txt(true));
tenta("toString erro", () => txt(new Error("x")));
tenta("toString objeto", () => txt(obj));
tenta("valueOf numero", () => vo(3) + vo("s"));
tenta("iterador", () => nx(m.keys()));
tenta("erro campos", () => nome(new Error("x")));
const entao = async (x: { then(f: (v: number) => void): unknown }): Promise<void> => { x.then((v) => console.log("then " + v)); };
entao(Promise.resolve(5)).catch((e: unknown) => console.log("then: ERRO " + (e instanceof Error ? e.message : "?")));
