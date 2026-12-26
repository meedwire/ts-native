// The byte lane of a string: byteLength, byteAt, byteSlice, byteIndexOf and byteLastIndexOf count UTF-8 bytes, whatever `.length` counts.
// Expected output: Node running this source read as latin1, one character per byte, with each byte method as its own (byteSlice as slice).
import { console } from "native:console";
import "native:string";

function bytes(text: string): string {
  let out = "";
  for (let i = 0; i < text.byteLength; i += 1) out = out + (i > 0 ? "," : "") + String(text.byteAt(i));
  return out;
}

const texts = ["abc", "ação", "あい", "😀", "é", ""];
for (const text of texts) {
  console.log(String(text.byteLength) + " [" + bytes(text) + "]");
  console.log("0,1 [" + bytes(text.byteSlice(0, 1)) + "] 1 [" + bytes(text.byteSlice(1)) + "] -1 [" + bytes(text.byteSlice(-1)) + "] 1,-1 [" + bytes(text.byteSlice(1, -1)) + "]");
  console.log("whole " + String(text.byteSlice() === text && text.byteSlice(0, 99) === text) + " none [" + text.byteSlice(3, 1) + "]");
}

const phrase = "não é só ação, é reação";
console.log("indexOf " + [phrase.byteIndexOf("é"), phrase.byteIndexOf("é", 6), phrase.byteIndexOf("ação"), phrase.byteIndexOf("ação", 12), phrase.byteIndexOf("x"), phrase.byteIndexOf(""), phrase.byteIndexOf("", 99)].join(" "));
console.log("lastIndexOf " + [phrase.byteLastIndexOf("é"), phrase.byteLastIndexOf("é", 10), phrase.byteLastIndexOf("ação"), phrase.byteLastIndexOf("x"), phrase.byteLastIndexOf("")].join(" "));

// A cut inside a character and its rest give the text back when joined.
let same = true;
for (let at = 0; at <= phrase.byteLength; at += 1) {
  const joined = phrase.byteSlice(0, at) + phrase.byteSlice(at);
  if (joined !== phrase || joined.byteLength !== phrase.byteLength) same = false;
}
console.log("cut and join " + String(same));

// What a search finds and what a cut takes do not change with the lane.
console.log("replace " + "ação e reação".replace("ação", "é") + " | " + "ação e reação".replaceAll("ção", "ÇÃO") + " | " + "é, è, ê".split(", ").join("/"));
console.log("ends " + String("ação".startsWith("aç")) + String("ação".endsWith("ão")) + String("ação".includes("çã")) + String("ação".includes("ca")));
