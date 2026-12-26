import { console } from "native:console";
import "native:string";
import { Date } from "native:date";
import { Buffer } from "native:buffer";
import { JSON } from "native:json";
import { Map } from "native:map";

// Familia temp-pool (KNOWN_ISSUES §280): operandos avaliados em sequencia, em
// temporarios, com um operando seguinte que chama funcao TS (`n(...)`/`s(...)`
// nao salvam o pool) ou que da a volta no pool de temporarios (`wrap`). Cada
// linha e um metodo/operador de dois ou mais operandos; a saida e a do Node.
function n(x: number): number { return x; }
function s(x: string): string { return x; }
function arr(x: number[]): number[] { return x; }
function wrap(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number): number {
  return a + (b * (c + (d * (e + (f * (g + (h * (i + j))))))));
}
function join(a: number[]): string { return a.join(","); }

const str = "hello world";
const base = [1, 2, 3, 4, 5];

// Arrays
const a1 = [1, 2, 3];
a1.push(n(4), n(5));
console.log("push " + join(a1));
const a2 = [1, 2, 3];
arr(a2).push(wrap(1, 1, 1, 1, 1, 1, 1, 1, 1, 1), n(9));
console.log("push-wrap " + join(a2));
const a3 = [1, 2, 3, 4, 5];
const removed = a3.splice(n(1), n(2), n(9), n(8), n(7));
console.log("splice " + join(a3) + " | " + join(removed));
console.log("indexOf " + base.indexOf(n(3), n(1)));
console.log("lastIndexOf " + base.lastIndexOf(n(3), n(4)));
console.log("includes " + base.includes(n(3), n(1)));
console.log("slice " + join(base.slice(n(1), n(3))));
console.log("at " + (base.at(n(-1)) ?? -1));
const a4 = [1, 2, 3, 4, 5];
a4.fill(n(7), n(1), n(3));
console.log("fill " + join(a4));
const a5 = [1, 2, 3, 4, 5];
a5[n(1)] = n(5) + n(6);
a5[wrap(0, 1, 0, 1, 0, 1, 0, 1, 0, 1) + n(1)] = n(40);
console.log("index-write " + join(a5));
a5[n(2)] += n(10);
console.log("index-compound " + join(a5));
console.log("join " + base.join(s("-")));
console.log("concat " + join(base.concat([n(6), n(7)])));
console.log("literal " + join([n(1), n(2), n(3)]));

// Strings
console.log("slice " + str.slice(n(1), n(4)));
console.log("substring " + str.substring(n(1), n(4)));
console.log("indexOf " + str.indexOf(s("o"), n(5)));
console.log("lastIndexOf " + str.lastIndexOf(s("o"), n(5)));
console.log("charAt " + str.charAt(n(4)));
console.log("charCodeAt " + str.charCodeAt(n(4)));
console.log("at " + str.at(n(-1)));
console.log("padStart " + str.slice(n(0), n(3)).padStart(n(6), s("*")));
console.log("padEnd " + str.slice(n(0), n(3)).padEnd(n(6), s("*")));
console.log("replace " + str.replace(s("o"), s("0")));
console.log("replaceAll " + str.replaceAll(s("o"), s("0")));
console.log("split " + str.split(s(" "), n(1)).join("|"));
console.log("startsWith " + str.startsWith(s("wor"), n(6)));
console.log("endsWith " + str.endsWith(s("hello"), n(5)));
console.log("includes " + str.includes(s("lo"), n(1)));
console.log("repeat " + s("ab").repeat(n(3)));
console.log("fromCharCode " + String.fromCharCode(n(72), n(105)));
console.log("concat3 " + s("a") + s("b") + s("c"));
console.log("template " + `${s("a")}${n(1)}${s("b")}${n(2)}`);
console.log("less " + (s("a") < s("b")) + " " + (n(1) < n(2) && s("a") < s("b")));
console.log("eq " + (s("a") === s("a")) + " " + (n(1) === n(2)));

// Number e Math
console.log("max " + Math.max(n(1), n(5), n(3)));
console.log("min " + Math.min(n(4), n(2), n(3)));
console.log("floor-div " + Math.floor(n(7) / n(2)));
console.log("parseInt " + Number.parseInt(s("42"), n(10)));
console.log("toString " + n(255).toString(n(16)));
console.log("toFixed " + n(3.14159).toFixed(n(2)));
console.log("mod " + (n(7) % n(3)) + " " + (n(5) ** n(2)));
console.log("bit " + (n(5) & n(3)) + " " + (n(1) << n(4)) + " " + (n(-16) >> n(2)) + " " + (n(-16) >>> n(28)));
console.log("sub-neg " + (n(0) - n(-4.5)) + " " + (n(10) - n(1)) + " " + (n(2) * n(3) + n(4) / n(2)));
console.log("logical " + (n(0) || n(5)) + " " + (n(0) ?? n(5)) + " " + (n(1) ? s("y") : s("n")));

// Typed arrays
const f64 = new Float64Array(8);
f64[n(1)] = n(5);
f64[wrap(0, 1, 0, 1, 0, 1, 0, 1, 0, 1) + n(1)] = n(7) + n(1);
console.log("f64 " + f64[n(1)] + " " + f64[2] + " " + f64.length);
const u8 = new Uint8Array(n(6));
u8.fill(n(9), n(1), n(3));
u8.set([n(1), n(2)], n(4));
console.log("u8 " + u8.join(","));
console.log("u8-sub " + u8.subarray(n(1), n(5)).join(","));
console.log("u8-slice " + u8.slice(n(2), n(6)).join(","));

// Buffer
const buf = Buffer.alloc(n(8));
buf.writeUInt32LE(n(16909060), n(0));
buf.writeUInt8(n(7), n(4));
buf.writeUInt16BE(n(258), n(5));
console.log("buf " + buf.readUInt32LE(n(0)) + " " + buf.readUInt8(n(4)) + " " + buf.readUInt16BE(n(5)));
console.log("buf-hex " + buf.toString("hex", n(0), n(5)));
console.log("buf-slice " + buf.slice(n(1), n(3)).toString("hex"));
buf.fill(n(1), n(0), n(2));
console.log("buf-fill " + buf.toString("hex"));

// Date (UTC)
console.log("utc " + Date.UTC(n(2024), n(1), n(29), n(12), n(30), n(15), n(500)));
const d = new Date(Date.UTC(n(2024), n(1), n(29), n(12), n(30), n(15), n(500)));
d.setUTCHours(n(1), n(2), n(3), n(4));
console.log("setUTCHours " + d.toISOString());
d.setUTCMonth(n(5), n(7));
console.log("setUTCMonth " + d.toISOString());
d.setUTCFullYear(n(2020), n(0), n(31));
console.log("setUTCFullYear " + d.toISOString() + " " + d.getUTCDay());

// Objetos
const m = new Map<string, number>();
m.set(s("a"), n(1));
m.set(s("b") + s("c"), n(2) + n(3));
console.log("map " + m.get(s("a")) + " " + m.get(s("b") + s("c")) + " " + m.size);
console.log("json " + JSON.stringify({ a: n(1), b: s("x"), c: [n(1), n(2)] }));
// Operandos que dao a volta no pool de temporarios SEM chamar funcao: a mesma
// expressao aninhada (vale 1) como primeiro/ultimo operando de cada forma.
let q0 = n(1);
let q1 = n(0);
let q2 = n(0);
let q3 = n(0);
let q4 = n(0);
let q5 = n(0);
let q6 = n(0);
let q7 = n(0);
let q8 = n(0);
let q9 = n(0);
function inlineWrapChecks(): void {
  const lst = [10, 20, 30, 40, 50];
  console.log("w-slice " + str.slice((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))), (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 4));
  console.log("w-substring " + str.substring((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))), (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 4));
  console.log("w-indexOf " + str.indexOf("o", (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 4));
  console.log("w-list-slice " + join(lst.slice((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))), (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 2)));
  console.log("w-list-index " + lst[(q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 1]);
  lst[(q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 2] = (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 90;
  console.log("w-list-write " + join(lst));
  console.log("w-max " + Math.max((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))), (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 4, 3));
  console.log("w-pad " + str.slice(0, 2).padStart((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 5, "*"));
  const bytes = new Uint8Array(6);
  bytes[(q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 1] = (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 8;
  console.log("w-u8 " + bytes.join(","));
  const bb = Buffer.alloc(8);
  bb.writeUInt32LE((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 16909059, (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 1);
  console.log("w-buf " + bb.toString("hex") + " " + bb.readUInt32LE((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 1));
  console.log("w-utc " + Date.UTC((q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 2023, (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))), (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 9, (q0 + (q1 * (q2 + (q3 * (q4 + (q5 * (q6 + (q7 * (q8 + q9))))))))) + 1));
}
inlineWrapChecks();
console.log("OPERANDS_ACROSS_CALLS_VARIANTS_DONE");
