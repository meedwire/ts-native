// Every position of a text, in any order and between two texts: the runtime keeps the last place it found, and a place
// kept wrong shows here. Compared with Node.
import { console } from "native:console";
import "native:string";

const codes = (text: string): string => {
  let out = "";
  for (let i = 0; i < text.length; i++) out = out + text.charCodeAt(i).toString(16) + " ";
  return out;
};

const texts: string[] = ["🙂🙃a🙂", "aé日🙂", "🙂".charAt(1) + "é🙃" + "🙂".charAt(0), "ação🙂fim", "🙂".repeat(3) + "x" + "é".repeat(4)];

for (const text of texts) {
  const n = text.length;
  console.log("== " + n + " " + codes(text));
  for (let from = 0; from <= n; from++) {
    let line = from + ":";
    for (let to = n; to > from; to--) {
      const cut = text.slice(from, to);
      if (cut.length !== to - from) line = line + " LENGTH " + cut.length;
      if (text.substring(0, from) + cut + text.substring(to) !== text) line = line + " JOIN " + to;
      if (text.indexOf(cut) > from || text.lastIndexOf(cut) < from) line = line + " FIND " + to;
      line = line + " " + codes(cut) + "/" + text.indexOf(cut) + "," + text.lastIndexOf(cut);
    }
    console.log(line);
  }
}

// Jumps back and forth, and two texts that take turns.
for (const one of texts) {
  for (const other of texts) {
    let line = "";
    for (let step = 0; step < 24; step++) {
      const at = (step * 7 + 3) % one.length, there = (step * 5 + 1) % other.length;
      line = line + one.charCodeAt(at).toString(16) + "," + other.charCodeAt(there).toString(16) + "," + (one.at(at - one.length) === one.charAt(at)) + ";";
    }
    console.log(line);
  }
}

// The same place asked again after the text was joined to another.
let grown = "é";
for (let i = 0; i < 12; i++) {
  const before = grown.charCodeAt(grown.length - 1);
  grown = grown + (i % 3 === 0 ? "🙂" : i % 3 === 1 ? "z" : "日");
  console.log(before + " " + grown.length + " " + grown.charCodeAt(grown.length - 1) + " " + grown.charCodeAt(1) + " " + grown.slice(1, -1).length);
}
