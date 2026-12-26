import { console } from "native:console";
import { JSON } from "native:json";
import { Buffer } from "native:buffer";
import "native:string";

const row = (name: string, op: string, value: string): void => {
  console.log(name + " | " + op + " | " + value);
};

const report = (name: string, s: string, needle: string): void => {
  const n = s.length;
  row(name, "length", "" + n);
  row(name, "charAt(0)", s.charAt(0));
  row(name, "charAt(1)", s.charAt(1));
  row(name, "charCodeAt(0)", "" + s.charCodeAt(0));
  row(name, "charCodeAt(1)", "" + s.charCodeAt(1));
  row(name, "charCodeAt(len-1)", "" + s.charCodeAt(n - 1));
  row(name, "slice(0,1)", s.slice(0, 1));
  row(name, "slice(1)", s.slice(1));
  row(name, "slice(-1)", s.slice(-1));
  row(name, "substring(0,1)", s.substring(0, 1));
  row(name, "substring(1)", s.substring(1));
  row(name, "indexOf(needle)", "" + s.indexOf(needle));
  row(name, "lastIndexOf(needle)", "" + s.lastIndexOf(needle));
  row(name, "includes(needle)", "" + s.includes(needle));
  const parts = s.split("");
  row(name, "split('').length", "" + parts.length);
  const spread = [...s];
  row(name, "[...s].length", "" + spread.length);
  try {
    let forOf = 0;
    for (const ch of s) forOf = forOf + ch.length;
    row(name, "for..of sum(ch.length)", "" + forOf);
  } catch (e) {
    row(name, "for..of sum(ch.length)", "THROW");
  }
  row(name, "padStart(6,'*')", s.padStart(6, "*"));
  row(name, "padEnd(6,'*')", s.padEnd(6, "*"));
  row(name, "repeat(3)", s.repeat(3));
  row(name, "repeat(3).length", "" + s.repeat(3).length);
  row(name, "at(-1)", "" + s.at(-1));
  row(name, "toUpperCase", s.toUpperCase());
  row(name, "trim", (" " + s + " ").trim());
  row(name, "(' '+s+' ').trim().length", "" + (" " + s + " ").trim().length);
  row(name, "s < 'b'", "" + (s < "b"));
  row(name, "fromCharCode(cc(0))", String.fromCharCode(s.charCodeAt(0)));
  row(name, "Buffer.byteLength", "" + Buffer.byteLength(s));
  row(name, "Buffer.from(s).length", "" + Buffer.from(s).length);
  row(name, "TextEncoder.encode.length", "" + new TextEncoder().encode(s).length);
  row(name, "JSON.stringify", JSON.stringify(s));
  const t = `${s}!`;
  row(name, "template.length", "" + t.length);
  let rebuilt = "";
  for (let i = 0; i < s.length; i++) rebuilt = rebuilt + s.charAt(i);
  row(name, "loop s[i] rebuilt===s", "" + (rebuilt === s));
  row(name, "loop s[i] rebuilt.length", "" + rebuilt.length);
  let codes = "";
  for (let i = 0; i < s.length; i++) codes = codes + s.charCodeAt(i) + ",";
  row(name, "loop charCodeAt codes", codes);
};

report("ascii", "abc", "c");
report("latin", "ação", "o");
report("cjk", "あい", "い");
report("emoji", "😀", "😀");
report("comb-precomposed", "é", "é");
report("comb-decomposed", "é", "́");
report("surrogate-lone", "\ud83d", "\ud83d");
row("pair", "\\ud83d\\ude00 === 😀", "" + ("😀" === "😀"));
row("big", "'あ'.repeat(1000).length", "" + "あ".repeat(1000).length);
