// TextEncoder and TextDecoder as Node's globals (no import): encode gives a
// Uint8Array of the UTF-8 bytes, encodeInto writes whole characters and counts
// UTF-16 code units read, decode replaces each maximal invalid subpart with
// U+FFFD (or throws with fatal), strips a BOM unless ignoreBOM, keeps an
// unfinished character across { stream: true } calls and starts over (BOM too)
// after a decode without it; utf-16le and windows-1252 (latin1) labels; the
// errors' codes and messages. Checked against Node.
import { console } from "native:console";
import "native:string";

const bytesOf = (view: Uint8Array): string => {
  const out: number[] = [];
  for (let i = 0; i < view.length; i++) out.push(view[i]!);
  return out.join(",");
};

const encoder = new TextEncoder();
const encoded = encoder.encode("h€😀");
console.log(encoder.encoding, encoded.length, bytesOf(encoded), encoder.encode().length);
const target = new Uint8Array(5);
const result = encoder.encodeInto("a€😀", target);
console.log(result.read, result.written, bytesOf(target));

const decoder = new TextDecoder();
console.log(decoder.encoding, decoder.fatal, decoder.ignoreBOM);
console.log(decoder.decode(encoded) === "h€😀", decoder.decode(new Uint8Array([0x41, 0xff, 0xe2, 0x82, 0x42])));
console.log(decoder.decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])), new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])) === "\uFEFFA");
console.log(decoder.decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0xe2, 0x82]), { stream: true }) + "|" +
  decoder.decode(new Uint8Array([0xac, 0x42])) + "|" + decoder.decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x43])));
console.log(decoder.decode(new Uint8Array([0xe2]), { stream: true }).length, decoder.decode(new Uint8Array([0x41])));
console.log(decoder.decode(new Uint8Array([0x41, 0x42, 0x43]).buffer), decoder.decode(new DataView(new Uint8Array([0x41, 0x42, 0x43]).buffer, 1)), decoder.decode().length);

console.log(new TextDecoder(" UTF8 ").encoding, new TextDecoder("utf-16").encoding, new TextDecoder("latin1").encoding);
console.log(new TextDecoder("latin1").decode(new Uint8Array([0x41, 0x80, 0x9f, 0xe9])));
console.log(new TextDecoder("utf-16le").decode(new Uint8Array([0xff, 0xfe, 0x41, 0, 0x3d, 0xd8, 0, 0xde, 0x42])));

function attempt(run: () => void): string {
  try {
    run();
    return "ok";
  } catch (error) {
    if (!(error instanceof Error)) return "non-error";
    const e = error as Error & { code?: string };
    return e.name + " " + e.code + " " + e.message;
  }
}
const fatal = new TextDecoder("utf-8", { fatal: true });
console.log(attempt(() => { fatal.decode(new Uint8Array([0x41, 0xc3])); }));
console.log(fatal.decode(new Uint8Array([0xc3, 0xa9])));
console.log(attempt(() => { new TextDecoder("klingon"); }));
