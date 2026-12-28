// Objects that gain keys and die give their memory back, and what is remembered of an old one never answers for a new one.
import { console } from "native:console";
import { JSON } from "native:json";
import process from "native:process";
import "native:string";

const names = ["host", "accept", "content-type", "content-length", "user-agent", "cookie", "x-id"] as const;
type Name = (typeof names)[number];
type Made = Partial<Record<Name | "name" | "place" | "other", string | number>>;

// The same text from three places of the program that read it, over objects that list their keys in another order.
function nameOf(from: Made): string | number | undefined { return from.name; }
function hostOf(from: Made): string | number | undefined { return from.host; }
function cookieOf(from: Made): string | number | undefined { return from.cookie; }

function headers(at: number): Made {
  const made: Made = {};
  const first = at % 3;
  for (let i = 0; i < 5; i++) {
    const name = names[(first * 2 + i) % names.length]!;
    made[name] = name + at;
  }
  return made;
}
function person(at: number): Made {
  const made: Made = at % 2 === 0 ? { name: "a" + at, place: at } : { other: at, place: at, name: "a" + at };
  const name = names[at % names.length]!;
  made[name] = name + at;
  return made;
}

let wrong = 0;
const kept: Made[] = [];
function round(count: number): void {
  for (let at = 0; at < count; at++) {
    const got = headers(at);
    const first = at % 3;
    if (hostOf(got) !== (first === 0 || first === 2 ? "host" + at : undefined)) wrong += 1;
    if (cookieOf(got) !== (first === 0 ? undefined : "cookie" + at)) wrong += 1;
    const one = person(at);
    // Read and written again, by the same places of the program: what they remember is of this object.
    for (let again = 0; again < 3; again++) {
      if (nameOf(one) !== "a" + at || one.place !== at + again) wrong += 1;
      one.place = at + again + 1;
    }
    if (hostOf(one) !== (at % 7 === 0 ? "host" + at : undefined)) wrong += 1;
    if (at % 20_000 === 19_999) kept.push(got, one);
  }
}

round(60_000);
const before = process.memoryUsage().rss;
for (let at = 0; at < 6; at++) round(60_000);
const grew = process.memoryUsage().rss - before;
console.log("wrong", wrong);
console.log("kept", kept.length, JSON.stringify(kept[2]), JSON.stringify(kept[27]));
console.log(grew < 30_000_000 ? "bounded" : "grows " + Math.floor(grew / 1_000_000) + " MB");
