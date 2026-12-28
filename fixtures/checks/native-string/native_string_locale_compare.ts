/**
 * `string.localeCompare` in the order of Node: without a language, in Portuguese and in English, in each `sensitivity` and with `numeric`. The names
 * of a menu, pair by pair; punctuation, fractions and emoji; every letter up to U+33FF against its neighbours; marks, contractions and numbers mixed.
 */
import { console } from "native:console";
import "native:string";

/** The answers of one pair in the four sensitivities, without and with `numeric`. */
function answers(one: string, two: string): string {
  return [
    one.localeCompare(two, "pt-BR", { sensitivity: "base" }), one.localeCompare(two, "pt-BR", { sensitivity: "accent" }),
    one.localeCompare(two, "pt-BR", { sensitivity: "case" }), one.localeCompare(two, "pt-BR", { sensitivity: "variant" }),
    one.localeCompare(two, "pt-BR", { sensitivity: "base", numeric: true }), one.localeCompare(two, "pt-BR", { sensitivity: "accent", numeric: true }),
    one.localeCompare(two, "pt-BR", { sensitivity: "case", numeric: true }), one.localeCompare(two, "pt-BR", { numeric: true }),
  ].map((answer) => answer < 0 ? "<" : answer > 0 ? ">" : "=").join("");
}

function sum(text: string, from: number): number {
  let out = from;
  for (let i = 0; i < text.length; i += 1) out = (out * 31 + text.charCodeAt(i)) % 1000003;
  return out;
}

const pairs = [
  ["Açaí (P)", "Açaí - P"], ["½ Pizza", "X-Burger"], ["Açaí", "Acai"], ["Açaí", "açaí"], ["açai", "Acaí"], ["Pão", "Pao"], ["co-op", "coop"], ["a b", "ab"],
  ["Pizza 2", "Pizza 10"], ["Pizza 02", "Pizza 2"], ["½", "1/2"], ["²", "2"], ["ª", "a"], ["ß", "ss"], ["æ", "ae"], ["🍺 Bar", "Bar"], ["🍺", "🍕"],
  ["Ac\u0327ai\u0301", "Açaí"], ["", "a"], ["", ""], ["a", "a\u0301"], ["Z", "a"], ["-", "_"], [" ", "\u00a0"], ["日本", "中文"], ["ｶﾞ", "が"], ["l·l", "ll"],
  ["เก", "กเ"], ["क्ष", "कष"], ["각", "\u1100\u1161\u11a8"], ["a\u200d", "a"], ["10\u0301", "9"], ["１０", "9"], ["1²", "12"], ["Œ", "œ"], ["\u{1f1e7}\u{1f1f7}", "\u{1f1e6}\u{1f1f7}"],
];
for (const [one = "", two = ""] of pairs) {
  console.log(one + " | " + two + " | " + answers(one, two) + " " + answers(two, one) + " " + [one.localeCompare(two), one.localeCompare(two, undefined), one.localeCompare(two, "en-US"), one.localeCompare(two, "pt-PT", undefined)].join(" "));
}

const menu = [
  "X-Burger", "½ Pizza", "Açaí (P)", "Açaí - P", "Açaí", "Acai", "AÇAÍ", "açaí 500 ml", "Açaí 1 L", "Água com gás", "Agua sem gás", "água", "Coca-Cola 2L", "Coca Cola 350 ml",
  "Coca-Cola", "Pão de queijo", "Pao de Queijo", "PÃO DE QUEIJO", "Pão na chapa", "Pizza 1/2 calabresa", "Pizza ¼", "Pizza grande", "Pizza (grande)", "🍺 Bar", "🍕 Pizza", "Órgãos",
  "Suco d'água", "Suco dágua", "Suco d’água", "10 un.", "2 un.", "02 un.", "1ª rodada", "1º prato", "R$ 10", "R$ 9", "#1", "*promoção*", "Éclair", "eclair", "É", "e", "ê", "E",
  "Café", "Cafe", "café c/ leite", "café com leite", "Ñoquis", "Nhoque", "Filé à parmegiana", "File a Parmegiana", "Müsli", "musli", "", " ", "_oculto", "Vinho 1998", "Vinho 200",
];
console.log(menu.slice().sort((one, two) => one.localeCompare(two)).join(" ; "));
console.log(menu.slice().sort((one, two) => one.localeCompare(two, "pt-BR", { numeric: true })).join(" ; "));
console.log(menu.slice().sort((one, two) => one.localeCompare(two, "pt-BR", { sensitivity: "base" })).join(" ; "));
let crossed = 0;
for (const one of menu) for (const two of menu) crossed = sum(answers(one, two), crossed);
console.log("menu " + String(crossed));

let near = 0;
for (let code = 1; code < 0x3400; code += 1) {
  near = sum(answers(String.fromCharCode(code), String.fromCharCode(code - 1)), near);
  if (code % 1024 === 0) console.log(code.toString(16) + " " + String(near));
}
for (let code = 0x3400; code < 0x110000; code += code < 0x30000 ? 61 : 6007) {
  if (code < 0xd700 || code > 0xdfff) near = sum(answers(String.fromCodePoint(code), String.fromCodePoint(code + 1)), near);
}
console.log("letters " + String(near));

// Pieces that change the weight of one another, in texts that start the same and in texts that do not.
const pieces = ["a", "A", "á", "a\u0301", "ç", "c\u0327", "\u0323", "\u0300", "l", "L", "·", "0", "1", "9", "٣", "２", "²", "-", " ", "\u0e40", "\u0e01", "\u09c7", "\u09be", "\u0fb2", "\u0f71", "\u0f80",
  "\u0438", "\u0306", "\u0627", "\u0653", "か", "\u3099", "ー", "ｶ", "가", "\u11a8", "一", "丁", "\u{20000}", "🍺", "\u{1f3fd}", "\u200d", "ß", "ﬁ", "\ufffd", "\u0378"];
let seed = 7;
function piece(): string {
  seed = (seed * 48271) % 2147483647;
  return pieces[seed % pieces.length] ?? "";
}
let mixed = 0;
for (let turn = 1; turn <= 20000; turn += 1) {
  const start = turn % 3 === 0 ? piece() + piece() : "", middle = piece();
  mixed = sum(answers(start + piece() + middle + piece(), start + middle + (turn % 2 === 0 ? piece() : "") + piece()), mixed);
  if (turn % 4000 === 0) console.log("mixed " + String(mixed));
}

const long = "Açaí com granola e banana ".repeat(2000);
console.log([long.localeCompare(long + "!"), (long + "ж").localeCompare(long + "д"), ("ж" + long + "b").localeCompare("ж" + long + "a"), "9".repeat(300).localeCompare("9".repeat(299) + "8", "pt-BR", { numeric: true })].join(" "));
const half = "😀".slice(0, 1);
console.log(answers("a" + half, "a" + half + "b"), answers(half, "😀"), answers(half, "\ufffd"));
