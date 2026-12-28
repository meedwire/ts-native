import "native:string";
import { console } from "native:console";
import { performance } from "native:performance";

const order: string[] = [];
class Item {
  name: string;
  constructor(name: string) { this.name = name; }
  toString(): string { order.push(this.name); return "<" + this.name + ">"; }
}

const counts = [0, 1, 2, 15, 16, 17, 31, 32, 33, 100];
for (const count of counts) {
  const values: number[] = [];
  for (let index = 0; index < count; index++) values.push(index);
  let expected = "";
  for (let index = 0; index < count; index++) expected += (index > 0 ? ", " : "") + String(index);
  console.log(count, values.join(", ") === expected, values.join("").length);
}

const mixed: (string | number | boolean | null | undefined | number[])[] = [];
for (let index = 0; index < 6; index++) mixed.push("é", index, null, undefined, [1, 2, index], true);
console.log(mixed.join("|"));

const halves: string[] = [];
for (let index = 0; index < 20; index++) halves.push("\ud83d", "\ude00");
const faces = halves.join("");
console.log(faces.length, faces === "😀".repeat(20), faces.charCodeAt(38), faces.charCodeAt(39));

const items: Item[] = [];
for (let index = 0; index < 20; index++) items.push(new Item("i" + String(index)));
console.log(items.join(""));
console.log(order.join(" "));

const bytes = new Uint8Array(40);
for (let index = 0; index < bytes.length; index++) bytes[index] = index;
console.log(bytes.join("-"));

const many: string[] = [];
for (let index = 0; index < 40000; index++) many.push("abcdefghij");
const start = performance.now();
const text = many.join(",");
const took = performance.now() - start;
console.log(text.length, text.slice(-12), took < 500 ? "fast" : "slow " + String(took));
const wide = new Uint8Array(40000);
const wideStart = performance.now();
const wideText = wide.join(",");
const wideTook = performance.now() - wideStart;
console.log(wideText.length, wideTook < 500 ? "fast" : "slow " + String(wideTook));
