#!/usr/bin/env bun
// The size of the smallest program that uses each name: `bun benchmarks/js-apis/size.ts [part of a program's name]`. Compiles one at a time in -O2 and
// prints the bytes of the file, which are the ones of ACHADOS.md.
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const ROOT = resolve(import.meta.dir, "../.."), out = scratchFolder("js-apis-size");

const PROGRAMS: Record<string, string> = {
  "nada": `console.log("a");`,
  "process.env": `import { process } from "native:process"; console.log(process.env.HOME === undefined);`,
  "util.styleText": `import { styleText } from "native:util"; console.log(styleText("red", "a"));`,
  "util.parseArgs": `import { parseArgs } from "native:util"; console.log(parseArgs({ args: ["--a"], options: { a: { type: "boolean" } } }).values.a === true);`,
  "util.callbackify": `import { callbackify } from "native:util"; callbackify(async (): Promise<number> => 1)((_error, value) => { console.log(value === 1); });`,
  "util.deprecate": `import { deprecate } from "native:util"; console.log(deprecate((): number => 1, "a")() === 1);`,
  "util.types": `import { types } from "native:util"; console.log(types.isDate(1));`,
  "util.stripVTControlCharacters": `import { stripVTControlCharacters } from "native:util"; console.log(stripVTControlCharacters("a"));`,
  "buffer.Buffer": `import { Buffer } from "native:buffer"; console.log(Buffer.from("a").length === 1);`,
  "buffer.isUtf8": `import { isUtf8 } from "native:buffer"; console.log(isUtf8(new Uint8Array(1)));`,
  "buffer.atob": `import { atob } from "native:buffer"; console.log(atob("YQ=="));`,
  "buffer.transcode": `import { transcode } from "native:buffer"; console.log(transcode(new Uint8Array(1), "utf8", "latin1").length === 1);`,
  "fs.openSync": `import { openSync } from "native:fs"; console.log(openSync("/dev/null") > 0);`,
  "fs.accessSync": `import { accessSync } from "native:fs"; accessSync("/dev/null"); console.log("a");`,
  "fs.realpathSync": `import { realpathSync } from "native:fs"; console.log(realpathSync("/tmp"));`,
  "fs.readvSync": `import { openSync, readvSync } from "native:fs"; console.log(readvSync(openSync("/dev/null"), [new Uint8Array(2)]) === 0);`,
  "fs.copyFileSync": `import { copyFileSync } from "native:fs"; copyFileSync("/etc/hosts", "/tmp/a"); console.log("a");`,
  "fs.mkdtempSync": `import { mkdtempSync } from "native:fs"; console.log(mkdtempSync("/tmp/a"));`,
  "fs.cpSync": `import { cpSync } from "native:fs"; cpSync("/etc/hosts", "/tmp/a"); console.log("a");`,
  "fs.opendirSync": `import { opendirSync } from "native:fs"; console.log(opendirSync("/tmp").path);`,
  "import * as fs, readFileSync": `import * as fs from "native:fs"; console.log(fs.readFileSync("/etc/hosts").length > 0);`,
  "import fs, readFileSync": `import fs from "native:fs"; console.log(fs.readFileSync("/etc/hosts").length > 0);`,
  "import fs, accessSync": `import fs from "native:fs"; fs.accessSync("/dev/null"); console.log("a");`,
};

mkdirSync(out, { recursive: true });
try {
  console.log("| Programa | Bytes |\n| --- | ---: |");
  for (const [name, text] of Object.entries(PROGRAMS).filter(([name]) => name.includes(process.argv[2] ?? ""))) {
    const source = resolve(out, "a.ts"), program = resolve(out, "a");
    writeFileSync(source, `import { console } from "native:console";\n${text}\n`);
    const { stdout, stderr, exitCode } = Bun.spawnSync(["bun", "cli.ts", "compile", source, "-o", program, "-O2"], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
    if (exitCode !== 0) throw new Error(`${name}\n${stdout.toString()}${stderr.toString()}`);
    console.log(`| ${name} | ${statSync(program).size.toLocaleString("pt-BR")} |`);
  }
} finally { removeScratch(out); }
