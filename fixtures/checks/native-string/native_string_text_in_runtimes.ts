// Text above 0x7f, and every byte value, through the runtimes that read text as bytes: fs, child_process, path,
// url, querystring, JSON and util.format. Nothing here prints a count of characters. Compared with Node.
import { execFileSync, execSync, spawnSync } from "native:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "native:fs";
import { basename, dirname, extname, join, normalize, relative } from "native:path";
import { tmpdir } from "native:os";
import process from "native:process";
import { parse, stringify } from "native:querystring";
import { URL, URLSearchParams } from "native:url";
import { format, inspect } from "native:util";
import { Buffer } from "native:buffer";
import { JSON } from "native:json";
import "native:string";
import { console } from "native:console";

const words = "ação €5 🙂";
const every = Buffer.alloc(256);
for (let index = 0; index < 256; index += 1) every[index] = index;

const folder = join(tmpdir(), "ação-" + process.pid);
mkdirSync(folder);
const file = join(folder, "coração 🙂.txt");
writeFileSync(file, words + "\n");
console.log("fs text=" + readFileSync(file, "utf8").trim() + " bytes=" + readFileSync(file).length);
writeFileSync(join(folder, "é.bin"), every);
console.log("fs same=" + readFileSync(join(folder, "é.bin")).equals(every) + " latin1=" + Buffer.from(readFileSync(join(folder, "é.bin"), "latin1"), "latin1").equals(every));
console.log("fs names=" + readdirSync(folder).join("|"));

console.log("exec text=" + execSync("cat", { input: words, encoding: "utf8" }));
console.log("exec same=" + execFileSync("cat", [join(folder, "é.bin")]).equals(every));
console.log("exec args=" + execFileSync("printf", ["%s", words], { encoding: "utf8" }));
const spawned = spawnSync("cat", [], { input: every });
console.log("spawn same=" + spawned.stdout.equals(every) + " status=" + spawned.status);
rmSync(folder, { recursive: true });

const path = "/tmp/ação/../coração/🙂 é.tar.gz";
console.log("path " + [basename(path), basename(path, ".gz"), dirname(path), extname(path), normalize(path), relative("/tmp/ação/é", "/tmp/ação/ü/ç"), join("ã", "../õ", "€")].join(" | "));

const address = new URL("http://usuário:sênha@exemplo.com/ação/é 🙂?q=coração&x=%C3%A9#parte-ç");
console.log("url " + address.href);
console.log("url " + [address.username, address.password, address.pathname, address.search, address.hash].join(" | "));
console.log("url q=" + address.searchParams.get("q") + " x=" + address.searchParams.get("x"));
const params = new URLSearchParams({ "ação": words, b: "a+b&c" });
console.log("params " + params.toString() + " back=" + new URLSearchParams(params.toString()).get("ação"));

const query = stringify({ "ação": words, "é": ["ü", "€"] });
const back = parse(query);
console.log("query " + query + " back=" + back["ação"] + " " + inspect(back["é"]));
console.log("query broken=" + parse("a=%C3%A7%zz%e2%82").a);

interface Note {
  title: string;
  tags: string[];
}
const note: Note = { title: words + "\n\"é\"\u0001", tags: ["ç", "\u2028", "🙂"] };
const json = JSON.stringify(note);
const read = JSON.parse<Note>(json);
console.log("json " + json + " same=" + (read.title === note.title && read.tags.join() === note.tags.join()));
const escaped = JSON.parse<Note>("{\"title\":\"\\u00e7\\u20ac\\ud83d\\ude42 é\",\"tags\":[]}");
console.log("json escapes=" + escaped.title);

console.log(format("ação %s é %d%% ü %j", words, 5, { "ç": "é" }));
console.log(inspect("it's 'ação' \"é\"\t🙂") + " " + inspect({ "ação": "é", b: ["ü"] }));
