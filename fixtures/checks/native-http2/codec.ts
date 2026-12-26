import { console } from "native:console";
import "native:string";
import { Bytes } from "../../../packages/ts-native-compiler/src/features/tls/runtime/core/bytes";
import { HpackDecoder, encodeHeaders } from "../../../packages/ts-native-compiler/src/features/http2/runtime/core/hpack";
import { decodeHuffman } from "../../../packages/ts-native-compiler/src/features/http2/runtime/core/huffman";
import { FrameReader, appendFrame } from "../../../packages/ts-native-compiler/src/features/http2/runtime/core/frames";

function hex(text: string): Bytes {
  const result = new Bytes();
  for (let i = 0; i < text.length; i = i + 2) {
    let value = 0;
    for (let j = 0; j < 2; j++) {
      const code = text.charCodeAt(i + j);
      value = value * 16 + (code >= 97 ? code - 87 : code - 48);
    }
    result.push(value);
  }
  return result;
}
function equal(actual: number, expected: number): void {
  if (actual !== expected) throw new Error("H2_CODEC_NUMBER");
}
const decoder = new HpackDecoder();
const first = hex("828684418cf1e3c2e5f23a6ba0ab90f4ff");
const headers = decoder.decode(first);
equal(headers.length, 4);
if (headers[3].name !== ":authority" || headers[3].value !== "www.example.com") throw new Error("H2_RFC_HUFFMAN");
const second = hex("828684be58086e6f2d6361636865");
const next = decoder.decode(second);
equal(next.length, 5);
if (next[3].value !== "www.example.com" || next[4].value !== "no-cache") throw new Error("H2_RFC_DYNAMIC");
const encoded = encodeHeaders(next);
const plain = new HpackDecoder();
const roundtrip = plain.decode(encoded);
equal(roundtrip.length, 5);
if (roundtrip[4].value !== "no-cache") throw new Error("H2_HPACK_ROUNDTRIP");
const invalid = hex("ffffffff");
let rejected = false;
try { decodeHuffman(invalid, 0, invalid.length, 100); } catch { rejected = true; }
if (!rejected) throw new Error("H2_HUFFMAN_EOS_ACCEPTED");
const badPadding = hex("18");
rejected = false;
try { decodeHuffman(badPadding, 0, 1, 100); } catch { rejected = true; }
if (!rejected) throw new Error("H2_HUFFMAN_PADDING_ACCEPTED");
const compressed = hex("f1e3c2e5f23a6ba0ab90f4ff");
rejected = false;
try { decodeHuffman(compressed, 0, compressed.length, 5); } catch { rejected = true; }
if (!rejected) throw new Error("H2_HUFFMAN_LIMIT_ACCEPTED");
const evict = hex("20"); decoder.decode(evict);
equal(decoder.entries.length, 0); equal(decoder.size, 0);
const staleIndex = hex("be");
rejected = false;
try { decoder.decode(staleIndex); } catch { rejected = true; }
if (!rejected) throw new Error("H2_STALE_DYNAMIC_ACCEPTED");
const lateUpdate = hex("8220");
rejected = false;
try { plain.decode(lateUpdate); } catch { rejected = true; }
if (!rejected) throw new Error("H2_TABLE_ORDER_ACCEPTED");
const overflow = hex("ffffffffffff00");
rejected = false;
try { plain.decode(overflow); } catch { rejected = true; }
if (!rejected) throw new Error("H2_INTEGER_LIMIT_ACCEPTED");
const tooMany = new Bytes(129);
for (let i = 0; i < 129; i++) tooMany.push(130);
rejected = false;
try { plain.decode(tooMany); } catch { rejected = true; }
if (!rejected) throw new Error("H2_FIELD_LIMIT_ACCEPTED");

const reader = new FrameReader();
const wire = new Bytes();
appendFrame(wire, 1, 4, 1, first);
appendFrame(wire, 99, 0, 0, second);
const fragment = new Bytes(1);
let count = 0;
for (let i = 0; i < wire.length; i++) {
  fragment.length = 0;
  fragment.push(wire.at(i));
  reader.feed(fragment);
  const frame = reader.next();
  if (frame !== null) {
    if (count === 0) { equal(frame.type, 1); equal(frame.stream, 1); equal(frame.payload.length, first.length); }
    else { equal(frame.type, 99); equal(frame.payload.length, second.length); }
    frame.close();
    count++;
  }
}
equal(count, 2);
equal(reader.frames, 2);
first.close(); second.close(); encoded.close(); invalid.close(); badPadding.close();
compressed.close(); evict.close(); staleIndex.close(); lateUpdate.close(); overflow.close(); tooMany.close();
wire.close(); fragment.close(); reader.close(); decoder.close(); plain.close();
console.log("HTTP2_CODEC_PASS");
