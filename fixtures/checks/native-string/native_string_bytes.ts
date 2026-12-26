import { console } from "native:console";
import { describe, it, expect } from "native:test";
import "native:string";

// UTF-8 byte lane: byteLength/byteAt expose the string's UTF-8 byte view.
//
// `length` and `charCodeAt` count UTF-16 units, as in JavaScript, and the two agree at the end of the text: a literal once
// counted characters while `charCodeAt` read bytes, and a loop over it lost the last bytes in silence.
describe("native-string-bytes", () => {
  it("byteLength/byteAt on pure ASCII match the code-unit view", () => {
    expect("abc".byteLength).toBe(3);
    expect("abc".length).toBe(3);
    expect("abc".byteAt(0)).toBe(97);
    expect("abc".byteAt(1)).toBe(98);
    expect("abc".byteAt(2)).toBe(99);

    const past = "abc".byteAt(3);
    expect(past !== past).toBe(true);
    const negative = "abc".byteAt(-1);
    expect(negative !== negative).toBe(true);

    expect("".byteLength).toBe(0);
    const empty = "".byteAt(0);
    expect(empty !== empty).toBe(true);
  });

  it("byteAt reads multi-byte pt-BR sequences byte by byte", () => {
    // "Ação" = A(0x41) ç(0xC3 0xA7) ã(0xC3 0xA3) o(0x6F): 4 units, 6 bytes.
    const s = "Ação";
    expect(s.byteLength).toBe(6);
    expect(s.length).toBe(4);
    expect(s.byteAt(0)).toBe(65);
    expect(s.byteAt(1)).toBe(195);
    expect(s.byteAt(2)).toBe(167);
    expect(s.byteAt(3)).toBe(195);
    expect(s.byteAt(4)).toBe(163);
    expect(s.byteAt(5)).toBe(111);
  });

  it("os bytes finais de texto acentuado sao alcancaveis pelos DOIS caminhos", () => {
    // "AçãoNão": 7 code units, 10 bytes UTF-8.
    const t = "AçãoNão";
    expect(t.byteLength).toBe(10);
    expect(t.length).toBe(7);
    expect(t.charCodeAt(4)).toBe(78);
    expect(t.charCodeAt(5)).toBe(227);
    expect(t.charCodeAt(6)).toBe(111);
    const pastEnd = t.charCodeAt(7);
    expect(pastEnd !== pastEnd).toBe(true);
    expect(t.byteAt(6)).toBe(78); // 'N'
    expect(t.byteAt(7)).toBe(195); // 'ã' byte 0 — index >= .length
    expect(t.byteAt(8)).toBe(163); // 'ã' byte 1
    expect(t.byteAt(9)).toBe(111); // 'o'
    const outOfRange = t.byteAt(10);
    expect(outOfRange !== outOfRange).toBe(true);

    console.log("NATIVE_STRING_BYTES_DONE");
  });
});
