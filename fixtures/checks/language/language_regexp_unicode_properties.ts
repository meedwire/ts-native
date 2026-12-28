// \p{…} and \P{…} against Node: every general category by its short and long names, Extended_Pictographic, inside and outside of a class, with the
// flag `i`, from `new RegExp`, and every code point there is, in the runs that each property makes.
import { console } from "native:console";
import "native:string";

// What a menu has.
console.log("🍺 Bar".replace(/\p{Extended_Pictographic}/gu, "").trim(), "❤️ Açaí 🍇🍓".replace(/[\p{Extended_Pictographic}\u{fe0f}]/gu, "").trim());
const name = /^[\p{L}\p{N}\p{M} ]+$/u;
for (const text of ["Açaí 500 ml", "A\u030angstro\u0308m", "c\u030cesky\u0301", "ต้มยำกุ้ง", "हिन्दी", "𐐀𐐨 𠮷野家", "Pão de queijo", "½ Pizza", "X-Burger", "Açaí (P)", "🍺", "", "a_b", "٣٤", "ⅷ"]) {
  console.log(text, name.test(text));
}
console.log("Açaí, pão & 2 cafés: ½ 日本語 𐐀!".match(/[\p{L}\d]+/gu)!.join("|"));
console.log("Açaí, pão & 2 cafés".split(/[^\p{L}\p{N}]+/u).join("|"), "x=1;y=2".replace(/\P{L}+/gu, "_"));
console.log("João da Silva".replace(/\p{Lu}/gu, (letter) => `<${letter}>`), "ÉCLAIR éclair".replace(/(?<=^|\s)(\p{L})(\p{L}*)/gu, "$2$1"));
console.log(/^\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)*$/u.test("Ângela Ésper"), /\p{L}{3,}?/u.exec("ab açaí")![0], /(\p{L})\1/u.exec("carro")![0]);
console.log(/^p{L}$/.test("p{L}"), new RegExp("^\\p{L}$").test("p{L}"), new RegExp("^[\\p{L}]$").test("{"), /\\p{2}/u.test("\\pp"));

// The expressions of a server of restaurants: a title without emoji, the number of a table, words of a message.
const picture = /\p{Extended_Pictographic}\u{fe0f}?/gu;
for (const title of ["🍕 Pedido novo", "⚠️ Pagamento recusado ⚠️", "✅ Pago © ® ™", "👩‍🍳 Cozinha", "👍🏽 ok", "🇧🇷 Brasil", "1️⃣ primeiro", "sem emoji: #1 * 2"]) {
  console.log(`[${title.replace(picture, "").trim()}]`);
}
const table = /^[\p{L}\p{N}][\p{L}\p{N} .'’-]*$/u;
const prefix = /^mesa(?!\p{L})[\s.:#º°ª-]*(?:(?:n[º°ª]|n\.|no\.|nro\.?|num\.?|n[uú]mero|no?(?=[\s.:#-]*\p{N}))(?!\p{L})[\s.:#-]*)?/iu;
for (const text of ["Mesa 12", "MESA Nº 7", "mesa número 3", "Mesa n. ٣", "mesa no 5", "Mesa nova", "mesas", "mesaé", "Mesa: Varanda", "Área 2 - D'Ávila", " 4", "½", "桌子 3", "mesa 🍕"]) {
  console.log(text, table.test(text), `[${text.replace(prefix, "")}]`, text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase());
}
console.log("Quero 2 x-burger 🍔🍔 sem cebola!".toLowerCase().match(/[a-z0-9]+|\p{Extended_Pictographic}/gu)!.join("|"), "Pão, c/ ovo & sal (2x)".replace(/[^\p{L}\p{N} ]+/gu, " "));
console.log("João D'Ávila (Zé) nº 3".replace(/[^\p{L}\p{N}\s]/gu, "").trim().split(/\s+/).join("|"), /^[\p{L}\d_@.+:\\%/-]+$/u.test("--nome=José"), /^[\p{L}\d_@.+:\\%/-]+$/u.test("José@loja.com"));

// The names.
console.log(["é", "ǅ", "ʰ", "ª", "1", "\u0301"].map((text) => [
  /\p{Letter}/u.test(text), /\p{gc=L}/u.test(text), /\p{General_Category=Lowercase_Letter}/u.test(text), /\p{LC}/u.test(text), /\p{Cased_Letter}/u.test(text),
  /\p{Titlecase_Letter}/u.test(text), /\p{gc=Modifier_Letter}/u.test(text), /\p{Mark}/u.test(text), /\p{Combining_Mark}/u.test(text), /\p{digit}/u.test(text),
  /\P{Number}/u.test(text),
].map((yes) => yes ? "1" : "0").join("")).join(" "));
console.log(["!", "$", " ", "\n", "€", "«", "_"].map((text) => [
  /\p{Punctuation}/u.test(text), /\p{punct}/u.test(text), /\p{Symbol}/u.test(text), /\p{Separator}/u.test(text), /\p{Other}/u.test(text), /\p{cntrl}/u.test(text),
  /\p{Control}/u.test(text), /\p{Initial_Punctuation}/u.test(text), /\p{Connector_Punctuation}/u.test(text), /\p{Currency_Symbol}/u.test(text),
].map((yes) => yes ? "1" : "0").join("")).join(" "));

// The case.
const cased = ["a", "A", "é", "É", "ß", "ẞ", "ſ", "K", "Σ", "ς", "ǅ", "ⓜ", "Ⓜ", "𐐀", "𐐨", "1", "ʰ", "İ", "ı", "ﬅ", "ﬆ", "Ꭰ", "ꭰ", "ͅ"];
console.log(cased.map((text) => [
  /\p{Lu}/iu.test(text), /\p{Ll}/iu.test(text), /\P{Lu}/iu.test(text), /[^\p{Lu}]/iu.test(text), /[^\P{Ll}]/iu.test(text), /\p{Lt}/iu.test(text),
  /\p{Extended_Pictographic}/iu.test(text), /[\p{Mn}\p{So}]/iu.test(text), /\P{Extended_Pictographic}/iu.test(text),
].map((yes) => yes ? "1" : "0").join("")).join(" "));

// A pattern that is only known here.
const kind = ["L", "Nd", "Extended_Pictographic"];
for (const one of kind) console.log(one, "a1🍇é٣".replace(new RegExp(`\\p{${one}}`, "gu"), "_"), "a1🍇é٣".replace(new RegExp(`[\\P{${one}}]`, "gu"), "_"));
for (const pattern of ["\\p{Nothing}", "\\p", "\\p{L", "\\p{}", "\\p{L u}", "\\p{l}", "[\\p{L}-z]", "[a-\\p{L}]", "\\p{gc}", "\\p{gc=Extended_Pictographic}", "\\p{gc=}"]) {
  try {
    new RegExp(pattern, "u");
    console.log(pattern, "ok");
  } catch (error) {
    console.log(pattern, error instanceof SyntaxError);
  }
}

// Every code point but the planes 4 to 13, which have none, cut in the runs that a pattern makes: each pattern takes all of them, one match for each run.
const blocks: string[] = [];
for (let from = 0; from < 0x110000; from += 512) {
  if ((from >= 0xd800 && from < 0xe000) || (from >= 0x40000 && from < 0xe0000)) continue;
  const letters: string[] = [];
  for (let code = from; code < from + 512; code += 1) letters.push(String.fromCodePoint(code));
  blocks.push(letters.join(""));
}
const runs = (which: RegExp): string => {
  let count = 0, sum = 7;
  for (const text of blocks) {
    for (const match of text.matchAll(which)) {
      count += 1;
      const group = match.findIndex((part, index) => index > 0 && part !== undefined);
      sum = (sum * 31 + match[0].length * 8191 + group * 127 + match[0].charCodeAt(0)) % 1000003;
    }
  }
  return `${count}:${sum}`;
};
console.log("letters", runs(/(\p{Lu}+)|(\p{Ll}+)|(\p{Lt}+)|(\p{Lm}+)|(\p{Lo}+)|(\P{L}+)/gu));
console.log("marks and numbers", runs(/(\p{Mn}+)|(\p{Mc}+)|(\p{Me}+)|(\p{Nd}+)|(\p{Nl}+)|(\p{No}+)|([^\p{M}\p{N}]+)/gu));
console.log("punctuation", runs(/(\p{Pc}+)|(\p{Pd}+)|(\p{Ps}+)|(\p{Pe}+)|(\p{Pi}+)|(\p{Pf}+)|(\p{Po}+)|(\P{P}+)/gu));
console.log("symbols and spaces", runs(/(\p{Sm}+)|(\p{Sc}+)|(\p{Sk}+)|(\p{So}+)|(\p{Zs}+)|(\p{Zl}+)|(\p{Zp}+)|([^\p{S}\p{Z}]+)/gu));
console.log("other", runs(/(\p{Cc}+)|(\p{Cf}+)|(\p{Co}+)|(\p{Cn}+)|(\P{C}+)/gu), "LC", runs(/(\p{LC}+)|(\P{LC}+)/gu));
console.log("L N M", runs(/(\p{L}+)|(\p{N}+)|(\p{M}+)|([^\p{L}\p{N}\p{M}]+)/gu));
console.log("pictures", runs(/(\p{Extended_Pictographic}+)|(\P{Extended_Pictographic}+)/gu), runs(/([\p{Extended_Pictographic}\p{L}\d]+)|([^\p{Extended_Pictographic}\p{L}\d]+)/gu));
console.log("i", runs(/(\p{Lu}+)|([^\p{Lu}]+)/giu), runs(/(\P{Ll}+)|([^\P{Ll}]+)/giu), runs(/(\p{Lt}+)|([^\p{Lt}]+)/giu), runs(/([\p{Extended_Pictographic}\p{Mn}]+)|([^\p{Extended_Pictographic}\p{Mn}]+)/giu));
console.log("a\u{10ffff}é".replace(/\p{Cn}/gu, ""), "LANGUAGE_REGEXP_UNICODE_PROPERTIES_DONE");
