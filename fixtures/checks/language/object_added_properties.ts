import { console } from "native:console";
import "native:string";

// Properties added to an object after it was created — through a type with a
// string index signature, the typed way to reach a key the object's shape does
// not have — with JavaScript's results. Checked against Node.

const env: Record<string, string> = {};
env["HOME"] = "/home/x";
env.PATH = "/bin";
console.log("added " + env.HOME + " " + env["PATH"] + " missing " + env.NOPE);
env.HOME = "/root";
console.log("overwritten " + env.HOME + " in " + ("HOME" in env) + " " + ("NOPE" in env));

const headers: Record<string, string | number> = { host: "localhost" };
headers["content-length"] = 12;
headers.accept = "*/*";
headers.host = "example.com";
console.log("mixed " + headers.host + " " + headers["content-length"] + " " + headers.accept);

const grown: Record<string, number> = { a: 1 };
grown.b = 2;
grown.c = 3;
grown.d = 4;
grown.e = 5;
grown.f = 6;
grown.g = 7;
grown.h = 8;
grown.b = 20;
console.log("grown " + grown.a + grown.b + grown.c + grown.d + grown.e + grown.f + grown.g + grown.h);

function tally(target: Record<string, number>): void {
  target.calls = (target.calls ?? 0) + 1;
}
const stats: Record<string, number> = {};
tally(stats);
tally(stats);
console.log("through a parameter " + stats.calls);

console.log("OBJECT_ADDED_PROPERTIES_DONE");
