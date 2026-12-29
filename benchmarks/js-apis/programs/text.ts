// One line per call: name, tab, nanoseconds (the best of seven rounds). `[name]` is the older operation the new one leans on.
import { console } from "native:console";
import { performance } from "native:performance";
import "native:string";

let sink = 0;
function bench(name: string, count: number, body: (count: number) => number): void {
  let best = Infinity;
  for (let round = 0; round < 7; round++) {
    const start = performance.now();
    sink += body(count);
    const took = performance.now() - start;
    if (took < best) best = took;
  }
  console.log(`${name}\t${((best * 1e6) / count).toFixed(1)}`);
}

const ascii = "The quick brown fox jumps over the lazy dog. ".repeat(20), wide = "ação 中文 😀 fim. ".repeat(60);
const la = ascii.length, lw = wide.length;
bench("[laço]", 5000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += i % la; }
  return sum;
});
bench("[charCodeAt ascii]", 2000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += ascii.charCodeAt(i % la); }
  return sum;
});
bench("codePointAt ascii", 2000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (ascii.codePointAt(i % la) ?? 0); }
  return sum;
});
bench("[charCodeAt não-ascii]", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += wide.charCodeAt(i % lw); }
  return sum;
});
bench("codePointAt não-ascii", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (wide.codePointAt(i % lw) ?? 0); }
  return sum;
});
bench("isWellFormed ascii", 2000000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (ascii.isWellFormed() ? i & 1 : 0); }
  return sum;
});
bench("isWellFormed não-ascii", 10000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (wide.isWellFormed() ? i & 1 : 0); }
  return sum;
});
const words: string[] = ["um", "dois", "três", "quatro"];
const many: string[] = [];
for (let i = 0; i < 500; i++) many.push("item" + i);
bench("[a + b + c + d]", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += ("a" + words[i & 3]! + "-" + "b").length; }
  return sum;
});
bench("concat fixo", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += "a".concat(words[i & 3]!, "-", "b").length; }
  return sum;
});
bench("[join 4]", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += words.join("").length; }
  return sum;
});
bench("concat(...4)", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += "a".concat(...words).length; }
  return sum;
});
bench("[join 500]", 3000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += many.join("").length; }
  return sum;
});
bench("concat(...500)", 3000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += "a".concat(...many).length; }
  return sum;
});
bench("[template]", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += `C:\\x${i & 7}\\n`.length; }
  return sum;
});
bench("String.raw", 500000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += String.raw`C:\x${i & 7}\n`.length; }
  return sum;
});
bench("[toFixed(3)]", 100000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (i * 1234.567).toFixed(3).length; }
  return sum;
});
bench("[String(n)]", 100000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += String(i * 1234.567).length; }
  return sum;
});
bench("toLocaleString pt-BR", 50000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (i * 1234.567).toLocaleString("pt-BR").length; }
  return sum;
});
bench("toLocaleString R$", 50000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += (i * 12.34).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).length; }
  return sum;
});
bench("toLocaleString inteiro", 50000, (count) => {
  let sum = 0;
  for (let i = 0; i < count; i++) { sum += i.toLocaleString("en-US").length; }
  return sum;
});
console.log(sink === 0 ? "zero" : "ok");
