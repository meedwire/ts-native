// util.styleText, stripVTControlCharacters, callbackify, deprecate and the TextEncoder/TextDecoder of the module, against Node.
import { console } from "native:console";
import { JSON } from "native:json";
import "native:string";
import { TextDecoder, TextEncoder, callbackify, deprecate, stripVTControlCharacters, styleText } from "native:util";

const always = { validateStream: false };
const red = styleText("red", "b", always);
console.log(JSON.stringify(red), JSON.stringify(styleText(["bold", "underline"], "a", always)), JSON.stringify(styleText("none", "a", always)), JSON.stringify(styleText([], "a", always)));
console.log(JSON.stringify(styleText("green", "a" + red + "c", always)), JSON.stringify(styleText("green", red, always)), JSON.stringify(styleText(["red", "blue"], red + red + "é", always)));
const bold = styleText("bold", "b", always);
console.log(JSON.stringify(styleText("dim", "a" + bold + "c", always)), JSON.stringify(styleText(["bold", "red"], bold + red + "c", always)), JSON.stringify(styleText("red", "", always)));
for (const style of ["reset", "bold", "dim", "italic", "blink", "inverse", "hidden", "strikethrough", "doubleunderline", "black", "white", "bgBlack", "bgWhite", "framed", "overlined",
  "gray", "whiteBright", "bgGray", "bgWhiteBright", "grey", "blackBright", "bgGrey", "bgBlackBright", "faint", "crossedout", "strikeThrough", "crossedOut", "conceal", "swapColors",
  "swapcolors", "doubleUnderline"] as const) {
  console.log(style, JSON.stringify(styleText(style, "a", always)));
}
// Here the output is a pipe, not a terminal: the text comes plain.
console.log(JSON.stringify(styleText("red", "plain")));

const samples = ["\u001b[31mred\u001b[39m", "\u001b[1;38;5;200mx\u001b[0m", "\u001b]0;title\u0007after", "\u001b]8;;http://a.b/?c=d&e#f\u001b\\link\u001b]8;;\u001b\\", "\u009b31mc1\u009b0m",
  "\u001b[12345m", "\u001b[2J\u001b[Hhome", "\u001b", "\u001b[", "a\u001b[;m", "\u001b(B", "\u001b[?25lé\u001b[?25h", "plain é 😀", "\u001b[1X", "\u001b;-a\u0007b", "\u001b];;a\u009cb"];
for (const sample of samples) console.log(JSON.stringify(stripVTControlCharacters(sample)));
// Sequences by chance, from the pieces that the expression of Node tells apart.
const pieces = ["\u001b", "\u009b", "[", "]", "(", "#", ";", "?", "1", "23", "4567", "m", "X", "a", "z", "-", "/", "\u0007", "\u001b\\", "\u009c", "é", " ", "Q", "=", "~", "_"];
let seed = 7, hash = 0, changed = 0;
const next = (limit: number): number => {
  seed = (seed * 1103 + 12345) % 1048573;
  return seed % limit;
};
for (let round = 0; round < 20000; round++) {
  let text = next(2) === 0 ? "\u001b" : "\u009b";
  const size = 1 + next(9);
  for (let at = 0; at < size; at++) text += pieces[next(pieces.length)]!;
  const plain = stripVTControlCharacters(text);
  if (plain !== text) changed += 1;
  for (let at = 0; at < plain.length; at++) hash = (hash * 31 + plain.charCodeAt(at)) % 1000003;
  hash = (hash * 31 + 1) % 1000003;
  if (round % 2500 === 0) console.log(round, changed, hash);
}
console.log(changed, hash);

console.log(new TextDecoder("utf-8").decode(new TextEncoder().encode("olá")), new TextEncoder().encoding);

const add = deprecate((a: number, b: number): number => a + b, "add() is going away", "DEPX");
console.log(add(1, 2) + 1, add(3, 4));

const half = callbackify(async (value: number): Promise<number> => {
  if (value < 0) throw new Error("negative");
  return value / 2;
});
const falsy = callbackify((name: string): Promise<string> => name === "null" ? Promise.reject(null) : Promise.reject(undefined));
half(5, (error, result) => {
  console.log("half", error, result * 2);
});
half(-1, (error, result) => {
  console.log("negative", error instanceof Error ? error.message : "?", result);
});
falsy("null", (error) => {
  if (error instanceof Error && "code" in error && "reason" in error) console.log(error.name, error.code, error.message, error.reason);
});
falsy("undefined", (error) => {
  if (error instanceof Error && "reason" in error) console.log(error.message, error.reason);
});
console.log("the callbacks come later");
