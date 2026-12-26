// `delete` removes the key, as in JavaScript: a key added at run time leaves the
// object's own descriptor (the later values move down), and an optional field of
// a typed layout loses its presence bit. Compared with Node.
import { console } from "native:console";

interface Headers { host?: string; "content-length"?: string; "x-a"?: string; y?: string; missing?: string }
const store: Record<string, string> = {};
store["host"] = "localhost";
store["content-length"] = "5";
store["x-a"] = "1";
const headers: Headers = store;
console.log(Object.keys(headers).join(","));
const removed = delete headers.host;
console.log(removed, Object.keys(headers).join(","), store["content-length"], store["x-a"], store["host"]);
console.log("host" in headers);
delete headers["x-a"];
console.log(Object.keys(headers).join(","), store["content-length"]);
store["y"] = "2";
console.log(Object.keys(headers).join(","), store["y"], store["content-length"]);
console.log(delete headers.missing, Object.keys(headers).length);

interface Opt { a: number; b?: string; c?: number }
const o: Opt = { a: 1, b: "x", c: 3 };
delete o.b;
console.log(Object.keys(o).join(","), o.b, "b" in o, o.c, o.a);
o.b = "again";
console.log(o.b, "b" in o, Object.keys(o).length);

store["k0"] = "v0";
store["k1"] = "v1";
store["k2"] = "v2";
store["k3"] = "v3";
store["k4"] = "v4";
store["k5"] = "v5";
delete headers.y;
delete headers["content-length"];
console.log(Object.keys(headers).join(","), store["k5"], store["k4"], store["k0"]);
store["host"] = "again";
console.log(Object.keys(headers).join(","), store["host"], store["k5"]);
