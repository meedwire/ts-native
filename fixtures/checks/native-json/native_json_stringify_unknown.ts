import { console } from "native:console";
import { JSON } from "native:json";
import { Map } from "native:map";
import { Set } from "native:set";
import { Date } from "native:date";
class Point { x: number; private y: number; constructor(x: number) { this.x = x; this.y = x; } get sum(): number { return this.x + this.y; } }
class Money { cents: number; constructor(cents: number) { this.cents = cents; } toJSON(): string { return `R$ ${this.cents}`; } }
function show(name: string, v: unknown): void { try { console.log(name, JSON.stringify(v)); } catch (error) { console.log(name, error instanceof Error ? error.name : "?"); } }
show("texto", 'a"b\\c\n\u001b\u007fé😀');
show("nulo", null);
show("lista", [1, undefined, "x", [], {}, null, 1.5, -0, 1e21]);
const open: Record<string, number> = { b: 1 }; open["a c"] = 2;
console.log(JSON.stringify(open));
const nested: Record<string, unknown> = { list: [open], none: undefined, run: () => 1 };
console.log(JSON.stringify(nested), JSON.stringify(nested, null, 2));
show("instância", new Point(2));
show("mapa", new Map<string, number>([["a", 1]]));
show("conjunto", new Set<number>([1]));
show("data", new Date(0));
show("dentro", { at: new Date(1000), m: new Map<string, number>([["a", 1]]) });
show("toJSON", new Money(5));
show("NaN", [NaN, Infinity]);
show("erro", new Error("x"));
const ring: Record<string, unknown> = { a: 1 }; ring.self = ring;
show("ciclo", ring);
const loop: unknown[] = [1]; loop.push({ loop });
show("ciclo em lista", loop);
const twice = { a: 1 };
show("duas vezes", [twice, twice, { twice }]);
show("datas", [new Date(NaN), new Date(-1), new Date(951782400000), new Date(253402300800000), new Date(-62198755200000), new Date(4107542399999)]);
console.log(JSON.stringify(new Money(7)), JSON.stringify({ m: new Money(8) }, (key, v) => key === "m" ? `<${String(v)}>` : v));
