// `obj["name"]` of a getter or a setter calls it, as `obj.name` does.
import { console } from "native:console";
import { Map } from "native:map";

class Headers {
  private readonly all = new Map<string, string>();
  private reads = 0;
  get "content-type"(): string { this.reads++; return this.all.get("content-type") ?? "none"; }
  set "content-type"(value: string) { this.all.set("content-type", value); }
  get Accept(): string { return `accept ${this.reads}`; }
  get count(): number { return this.all.size; }
  get maybe(): string | undefined { return this.all.get("maybe"); }
  set maybe(value: string | undefined) { this.all.set("maybe", value ?? "undefined"); }
  size = 1;
  "plain-method"(): string { return `method ${this["content-type"]}`; }
}
class Own extends Headers {
  private step = 1;
  get by(): number { return this.step; }
  set by(value: number) { this.step = value * 10; }
}
interface Answer { headers: Headers }

const own = new Own(), answer: Answer = { headers: own }, key = "content-type";
console.log(own["content-type"], own["Accept"], own.Accept);
own["content-type"] = "text/html";
console.log(own["content-type"], answer.headers["content-type"], own[key], own["plain-method"](), own["size"]);
own["content-type"] += "; x";
own["by"] = 2;
own["by"]++;
console.log(own[key], own["by"], own["count"]);
own["maybe"] ??= "first";
own["maybe"] ??= "second";
console.log(own["maybe"], own.maybe);
const absent: Answer | undefined = own.count > 100 ? answer : undefined, present: Answer | undefined = own.count > 0 ? answer : undefined;
console.log(absent?.headers["content-type"], present?.headers["content-type"], present?.headers.Accept);
const { "content-type": taken, Accept: accepted } = own;
console.log(taken, accepted);
let sum = 0;
for (let i = 0; i < 1000; i++) sum += own["count"];
console.log(sum);
