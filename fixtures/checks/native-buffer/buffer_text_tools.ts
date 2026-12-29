// atob, btoa, isUtf8, isAscii and transcode of native:buffer against Node: the tables of each error, every code point, and sequences by chance.
import { Buffer, atob, btoa, isAscii, isUtf8, transcode } from "native:buffer";
import { console } from "native:console";
import "native:string";

let seed = 11, hash = 0, refused = 0;
const next = (limit: number): number => {
  seed = (seed * 1103 + 12345) % 1048573;
  return seed % limit;
};
const mix = (text: string): void => {
  for (let at = 0; at < text.length; at++) hash = (hash * 31 + text.charCodeAt(at)) % 1000003;
  hash = (hash * 31 + 7) % 1000003;
};
function said(run: () => string): string {
  try {
    return run();
  } catch (error) {
    if (error instanceof DOMException) return error.name + " " + error.code + " " + error.message;
    if (error instanceof Error && "code" in error && "errno" in error) return error.name + " " + error.code + " " + error.errno + " " + error.message;
    return "?";
  }
}

for (const text of ["", "YQ", "YQ=", "YQ==", "YQ===", "Y", "YWI=", "YWI==", "YW Jj\n\t\f\r ", " Y Q = = ", "YQ==YQ==", "=", "==", "YR", "Y-_a", "a+/b", "é", "YWJjZ", "YWJjZA", "gIH/"]) {
  console.log(text.trim(), "=>", said(() => Buffer.from(atob(text)).toString("hex")));
}
for (const text of ["", "a", "ab", "abc", "\u0000\u007f\u0080\u00bf\u00c0\u00ff", "\u0100", "a€", "😀"]) console.log(said(() => btoa(text)));
const letters = ["A", "z", "0", "9", "+", "/", "=", " ", "\n", "-", "Q", "g", "é"];
for (let round = 0; round < 20000; round++) {
  let text = "";
  const size = next(10);
  // Mostly good letters, so that both answers happen.
  for (let at = 0; at < size; at++) text += letters[next(next(3) === 0 ? letters.length : 6)]!;
  const answer = said(() => atob(text));
  if (answer.startsWith("Invalid")) refused += 1;
  mix(answer);
  let bytes = "";
  for (let at = 0; at < size; at++) bytes += String.fromCharCode(next(258));
  const coded = said(() => btoa(bytes));
  mix(coded);
  if (!coded.startsWith("Invalid") && atob(coded) !== bytes) console.log("lost", coded);
}
console.log(refused, hash);

console.log(isUtf8(Buffer.from("é😀")), isUtf8(new Uint8Array(0)), isAscii(new Uint8Array(0)), isAscii(new ArrayBuffer(3)), isUtf8(new Uint16Array([0xd800])), isAscii(new Uint32Array([0x01020380])));
let good = 0, plain = 0;
for (let first = 0; first < 256; first++) {
  for (let second = 0; second < 256; second++) {
    const pair = new Uint8Array([first, second]);
    if (isUtf8(pair)) good += 1;
    if (isAscii(pair)) plain += 1;
  }
}
console.log(good, plain);
const edges = [0x41, 0x7f, 0x80, 0x8f, 0x90, 0x9f, 0xa0, 0xbf, 0xc1, 0xc2, 0xdf, 0xe0, 0xe2, 0xed, 0xef, 0xf0, 0xf1, 0xf4, 0xf5, 0xff, 0xd8, 0xdc, 0x00, 0xad];
good = 0;
for (let round = 0; round < 30000; round++) {
  const bytes = new Uint8Array(1 + next(12));
  for (let at = 0; at < bytes.length; at++) bytes[at] = next(3) === 0 ? 0x41 : edges[next(edges.length)]!;
  if (isUtf8(bytes)) good += 1;
  if (isAscii(bytes)) good += 1;
}
console.log(good);

const encodings = ["utf8", "utf16le", "latin1", "ascii"] as const;
const samples: number[][] = [[0xef, 0xbb, 0xbf, 0x61], [0xff, 0xfe, 0x61, 0], [0x61, 0, 0x62], [0x61], [0, 0xdc, 0x61, 0], [0x61, 0, 0, 0xd8], [0x3d, 0xd8, 0, 0xde], [0xe2, 0x82], [0xf0, 0x9f, 0x98, 0x61],
  [0xc0, 0x80, 0xe0, 0x80, 0x80], [0xed, 0xa0, 0x80], [0x80, 0x9f, 0xa0, 0xff], [0xf5, 0x80, 0x80, 0x80], [0xf4, 0x90, 0x80, 0x80], []];
for (const sample of samples) {
  for (const from of encodings) {
    for (const to of encodings) console.log(sample.join(","), from, to, said(() => transcode(Buffer.from(sample), from, to).toString("hex")));
  }
}
hash = 0;
for (let round = 0; round < 20000; round++) {
  const bytes = Buffer.alloc(1 + next(9));
  for (let at = 0; at < bytes.length; at++) bytes[at] = edges[next(edges.length)]!;
  mix(said(() => transcode(bytes, encodings[next(4)]!, encodings[next(4)]!).toString("hex")));
}
console.log(hash);
// Every character, a block at a time.
hash = 0;
for (let block = 0; block < 0x1100; block++) {
  if (block >= 0xd8 && block < 0xe0) continue;
  let text = "";
  for (let at = 0; at < 256; at++) text += String.fromCodePoint(block * 256 + at);
  const utf8 = Buffer.from(text);
  const wide = transcode(utf8, "utf8", "ucs2");
  if (!transcode(wide, "utf-16le", "UTF8").equals(utf8)) console.log("lost block", block);
  mix(transcode(utf8, "utf8", "ascii").toString("latin1"));
  mix(transcode(wide, "ucs-2", "binary").toString("latin1"));
}
console.log(hash);
const answer = transcode(new Uint8Array([0xe9]), "latin1", "utf8");
console.log(Buffer.isBuffer(answer), answer.length, answer.toString());
