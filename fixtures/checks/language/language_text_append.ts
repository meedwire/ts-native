// A text that a loop puts together grows in place; every text given away on the way stays what it was.
import "native:string";
import { Map } from "native:map";
import { console } from "native:console";

const parts = ["a", "", "bc", "é", "ç", "😀", "d", "0123456789012345678901234567890123456789012345678901234567890123456789"];

function sum(text: string): number {
  let out = 7;
  for (let i = 0; i < text.length; i++) out = (out * 31 + text.charCodeAt(i)) % 1000003;
  return out;
}

function kept(turns: number): string[] {
  const all: string[] = [];
  let text = "";
  for (let i = 0; i < turns; i++) {
    text += parts[i % parts.length] ?? "?";
    if (i % 3 === 0) all.push(text);
  }
  all.push(text);
  return all;
}

function another(): string {
  let text = "x", before = "";
  for (let i = 0; i < 40; i++) {
    const a = text;
    text += "-" + i;
    if (i === 20) before = text;
    if (a === text) return "the same";
    text += parts[i % 4] ?? "?";
  }
  return before + "|" + text;
}

function itself(): string {
  let text = "ab";
  for (let i = 0; i < 6; i++) { text += text; text += "."; text = text + text.length + ":" + i; }
  return text;
}

function kinds(): string {
  let text = "";
  for (let i = 0; i < 12; i++) {
    text += i;
    text += i / 4;
    text += i % 2 === 0;
    text = text + 1 + 2 + null + undefined;
    text = `${text}<${i}>${i * 2}`;
    text = `${text}`;
    text = `${text}!`;
  }
  return text;
}

function before(): string {
  let text = "z";
  for (let i = 0; i < 5; i++) text = i + text;
  for (let i = 0; i < 5; i++) text = `[${text}]`;
  return text;
}

function flushed(): string[] {
  const lines: string[] = [];
  let line = "";
  for (let i = 0; i < 300; i++) {
    line += "w" + i + " ";
    if (line.length > 40) { lines.push(line); line = ""; }
  }
  if (line) lines.push(line);
  return lines;
}

function until(size: number): string {
  let text = "";
  while (text.length < size) text += "éa";
  do text += "<"; while (text.length < size + 5);
  return text;
}

function repeated(): number {
  let text = "", calls = 0;
  const seen = (value: string): boolean => { calls += value.length; return value.length < 50; };
  while (seen(text)) text += "abc";
  return calls;
}

function halves(): string {
  const high = "\uD83D", low = "\uDE00";
  let text = "", out = "";
  for (let i = 0; i < 5; i++) { text += "a"; text += high; out += text.length + ","; text += low; out += text.length + ";"; }
  text += high;
  return out + sum(text) + "," + text.length;
}

function thrown(): string {
  let text = "";
  const fail = (at: number): string => { if (at === 7) throw new Error("seven"); return "" + at; };
  try {
    for (let i = 0; i < 20; i++) { text = text + "." + fail(i); }
  } catch (error) {
    text += "|" + (error instanceof Error ? error.message : "?");
  } finally {
    text += "|end";
  }
  return text;
}

function captured(): string {
  let text = "";
  const add = (part: string): void => { text += part; };
  for (let i = 0; i < 20; i++) { add("" + i); text += ","; }
  return text;
}

function chosen(kind: number): string {
  let text = "";
  for (let i = 0; i < 30; i++) {
    switch ((i + kind) % 4) {
      case 0: text += "zero"; break;
      case 1: text = ""; break;
      case 2: { const copy = text; text += "two" + copy.length; break; }
      default: if (i > 25) return text; text += "d";
    }
  }
  return text;
}

function nested(): string {
  let all = "";
  for (let i = 0; i < 5; i++) {
    let row = "";
    for (let j = 0; j < 30; j++) row += j % 10;
    all += row;
    all += "\n";
    const all2 = all;
    row += all2.length;
    all += row;
  }
  return all;
}

function missing(): string {
  const list: string[] = ["a"];
  let text = list[0] ?? "";
  let other = "";
  for (let i = 0; i < 3; i++) { other += "b"; text = other; other += "c"; }
  return text + "/" + other;
}

function pieces(turns: number): number {
  const all = new Map<string, number>();
  let key = "";
  for (let i = 0; i < turns; i++) { key += "k" + (i % 10); if (key.length > 60) key = ""; all.set(key, i); }
  let out = 0;
  for (const [name, at] of all) out = (out * 31 + name.length * at) % 1000003;
  return out;
}

async function waits(): Promise<string> {
  let text = "";
  const copies: string[] = [];
  for (let i = 0; i < 10; i++) { text += i; await Promise.resolve(); copies.push(text); text += "w"; }
  return copies.join("|");
}

function* steps(): Generator<string> {
  let text = "";
  for (let i = 0; i < 6; i++) { text += i; yield text; }
}

let outside = "";
function touch(): void { outside += "t"; }
for (let i = 0; i < 10; i++) { outside += i; touch(); }

const all = kept(200);
let total = 0;
for (const one of all) total = (total * 31 + sum(one)) % 1000003;
console.log(all.length, total, all[0] ?? "", all[3] ?? "");
console.log(another());
const own = itself();
console.log(own.length, sum(own));
console.log(kinds());
console.log(before());
console.log(flushed().join("\n"));
console.log(until(33), until(33).length);
console.log(repeated());
console.log(halves());
console.log(thrown());
console.log(captured());
console.log([0, 1, 2, 3].map(chosen).join("|"));
console.log(nested());
console.log(missing());
console.log(pieces(400));
console.log([...steps()].join("|"));
console.log(outside);
let long = 0;
for (let turn = 0; turn < 4; turn++) { const made = kept(6000); long = (long + sum(made[made.length - 1] ?? "") + (made[1000] ?? "").length) % 1000003; }
console.log(long);
waits().then((text) => { console.log(text); console.log("LANGUAGE_TEXT_APPEND_DONE"); });
