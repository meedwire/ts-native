// One name that binds different things of `native:` modules in different modules of the program: the default and the
// namespace of one module, and two exports under one alias. It stopped at "duas declarações de topo com o mesmo nome".
import { console } from "native:console";
import http from "native:http";
import path from "native:path";
import * as url from "native:url";
import { basename as pick } from "native:path";
import { early, name, status, text } from "./native_import_two_ways_a.ts";
import { shared } from "./native_import_two_ways_b.ts";

const held = { path };

function local(http: string): string {
  return http + "!";
}

console.log(early, status(), name("/x/y.ts"), text("https://a.com/b c"));
console.log(http.STATUS_CODES[200], path.join("a", "b"), url.pathToFileURL("/a b").href, pick("/c/d.ts"), local("http"));
console.log(held.path.extname("e.txt"), shared());
