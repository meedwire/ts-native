// toLowerCase, toUpperCase, toLocaleLowerCase and toLocaleUpperCase as JavaScript gives them: every code point, what becomes more than one letter, and the final sigma.
import "native:string";
import { console } from "native:console";

function mix(sum: number, text: string): number {
  let out = sum;
  for (let i = 0; i < text.length; i++) out = (out * 31 + text.charCodeAt(i)) % 1000003;
  return out;
}
const isHalf = (code: number) => code >= 0xd800 && code <= 0xdfff;

// Every code point, alone and in a text of its block. Planes 4 to 13 have nothing: a block in 16.
for (let plane = 0; plane < 17; plane++) {
  let alone = 0, together = 0, changed = 0;
  const step = plane > 3 && plane < 14 ? 4096 : 256;
  for (let block = plane * 65536; block < (plane + 1) * 65536; block += step) {
    let text = "";
    for (let code = block; code < block + 256; code++) {
      if (isHalf(code)) continue;
      const letter = String.fromCodePoint(code), low = letter.toLowerCase(), up = letter.toUpperCase();
      text += letter;
      if (low === letter && up === letter) continue;
      changed++;
      alone = mix(mix(alone, low), up + "|" + String(low.length) + "," + String(up.length));
    }
    together = mix(mix(together, text.toLowerCase()), text.toUpperCase());
  }
  console.log(plane, changed, alone, together);
}

// ASCII, which has its own way: every sign, in a short text and in a long one.
let signs = "";
for (let code = 0; code < 128; code++) {
  const pair = "k" + String.fromCharCode(code) + "K";
  signs += pair.toLowerCase() + pair.toUpperCase();
}
console.log(mix(0, signs), mix(0, signs.toLowerCase()), mix(0, signs.toUpperCase()), signs.toLowerCase().length, "GET /Menu?Mesa=7&nome=[Ze]_{9}@`~".toLowerCase());

// What becomes more than one letter, or takes another number of bytes.
for (const text of ["İ", "ŉ", "ẞ", "ß", "ı", "ſ", "ǰ", "ΐ", "և", "ẖ", "ﬀ", "ﬃ", "ﬗ", "ᾀ", "ᾼ", "ῷ", "ͅ", "Ⱥ", "ⱥ", "K", "Å", "Ω", "ǅ", "ᲀ", "Ა", "ა", "𐐀", "𐐨", "𞤀", "µ", "ÿ", "Ꭰ", "ꭰ"]) {
  const low = text.toLowerCase(), up = text.toUpperCase();
  console.log(text, low, low.length, up, up.length, `a${text}B${text}`.toLowerCase(), `a${text}B${text}`.toUpperCase());
}

// The sigma that ends a word: after a letter, with no letter after it; marks and some signs do not count.
for (const text of ["Σ", "ΟΔΥΣΣΕΥΣ", "ΟΔΥΣΣΕΥΣ ΚΑΙ ΑΣ.", "ΑΣ.Β", "ΑΣ. Β", "Α.Σ", "ΑΣ\u00ad", "Α\u0301Σ", "ΑΣ\u0301Β", "1Σ", "ΑʰΣ", "ʰΣ", "Α:Σ", "ΣΣ", "ΣΣΣ", "aΣ", "aΣb", "aΣ1", "日Σ", "𐐀Σ", "Σ𐐀", "A🙂Σ", "ΑΣ'", "ΑΣ'Α", "ᾼΣ", "ΜΆΪΟΣ–ΙΟΎΝΙΟΣ"]) {
  console.log(text.toLowerCase(), text.toLowerCase().toUpperCase());
}
// Each letter of the planes that have some, before and after it.
let before = 0, after = 0, skipped = 0;
for (let code = 0; code < 0x1f000; code++) {
  if (isHalf(code)) continue;
  const letter = String.fromCodePoint(code);
  if ((letter + "Σ").toLowerCase().endsWith("ς")) before = (before * 31 + code) % 1000003;
  if (("aΣ" + letter).toLowerCase().includes("ς")) after = (after * 31 + code) % 1000003;
  if (("a" + letter + "Σ").toLowerCase().endsWith("ς")) skipped = (skipped * 31 + code) % 1000003;
}
console.log(before, after, skipped);

// A menu, and texts that need no change.
const names = ["Açaí (P)", "PÃO DE AÇÚCAR", "½ Pizza Ñandú", "crème brûlée", "🍕 Pizza Nº 1", "日本語 Menu", "", "abc", "ABC", "123 ()", "STRASSE straße"];
for (const name of names) console.log(name.toLowerCase(), "|", name.toUpperCase(), "|", name.toLocaleLowerCase(), "|", name.toLocaleUpperCase("pt-BR"));
const language: "pt-BR" | "en" = names.length > 3 ? "pt-BR" : "en", none: string | undefined = names.length > 3 ? undefined : "a";
console.log("ÁREA İ".toLocaleLowerCase(language), "área ŉ".toLocaleUpperCase("en-US"), "Mesa Nº 7".normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR"), none?.toLocaleLowerCase());

// Half of a character stays half, and joins the other half afterwards.
const face = "𐐀", first = face.charAt(0), second = face.charAt(1);
console.log(first.toLowerCase() === first, (first.toLowerCase() + second.toLowerCase()) === face, ("É" + first).toLowerCase().length, ("ŉ" + second).toUpperCase().length);

// A long text, where the letters change of size: lower case costs what the text has.
let long = "ŉ Ⱥ Σ Straße ";
for (let i = 0; i < 10; i++) long += long;
console.log(long.length, long.toUpperCase().length, mix(0, long.toUpperCase()), long.toLowerCase().length, mix(0, long.toLowerCase()));
