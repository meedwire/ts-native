#!/usr/bin/env bun
// The size of a program by what it imports: `bun benchmarks/binary-size/measure.ts`. Prints the table of README.md.
// The first program also goes through `bun build --compile` and `node`, for the size of a program that carries a JavaScript engine.
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const ROOT = resolve(import.meta.dir, "../.."), PROGRAMS = resolve(import.meta.dir, "programs"), out = scratchFolder("binary-size"), RUNS = 20;
mkdirSync(out, { recursive: true });

async function run(argv: string[]): Promise<{ code: number; text: string }> {
  const child = Bun.spawn(argv, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, text: stdout + stderr };
}
/** From the start of the process to its end: the median, and the most memory it held. */
function start(argv: string[]): { ms: number; mb: number } {
  const times: number[] = [];
  let bytes = 0;
  for (let i = 0; i <= RUNS; i++) {
    const at = performance.now(), { resourceUsage, exitCode } = Bun.spawnSync(argv, { stdout: "ignore", stderr: "ignore" });
    if (exitCode !== 0) throw new Error(`${argv.join(" ")}: ${exitCode}`);
    if (i > 0) times.push(performance.now() - at); // The first one reads the disk.
    bytes = Math.max(bytes, resourceUsage?.maxRSS ?? 0);
  }
  return { ms: times.sort((a, b) => a - b)[RUNS >> 1] ?? 0, mb: bytes / 1e6 };
}
const size = (file: string): string => { const bytes = statSync(file).size; return bytes < 1e6 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`; };

try {
  const waiting = readdirSync(PROGRAMS).filter((file) => file.endsWith(".ts")).sort(), rows = new Map<string, string>();
  await Promise.all([1, 2, 3].map(async () => {
    for (let file = waiting.shift(); file !== undefined; file = waiting.shift()) {
      const name = basename(file, ".ts"), built = await run(["bun", "cli.ts", "compile", resolve(PROGRAMS, file), "-o", resolve(out, name), "-O2"]);
      if (built.code !== 0) throw new Error(`${file}\n${built.text}`);
      rows.set(name, size(resolve(out, name)));
    }
  }));
  console.log(`| Programa (${process.platform} ${process.arch}, -O2) | Binário |\n| --- | ---: |`);
  for (const [name, one] of [...rows].sort(([a], [b]) => a < b ? -1 : 1)) console.log(`| \`${name.slice(3)}\` | ${one} |`);

  const plain = resolve(out, "plain.js"), bundled = resolve(out, "plain-bun");
  await Bun.write(plain, `console.log("olá");\n`);
  await run(["bun", "build", "--compile", plain, "--outfile", bundled]);
  const native = resolve(out, "01-nothing");
  console.log(`\n| \`console.log("olá")\` | Tamanho | Início ao fim | Memória |\n| --- | ---: | ---: | ---: |`);
  for (const [who, argv, weight] of [["ts-native", [native], size(native)], ["`bun build --compile`", [bundled], size(bundled)], [`Node ${process.versions.node === undefined ? "" : (await run(["node", "--version"])).text.trim()}`, ["node", plain], "precisa do Node"]] as const) {
    const { ms, mb } = start([...argv]);
    console.log(`| ${who} | ${weight} | ${ms.toFixed(1)} ms | ${mb.toFixed(1)} MB |`);
  }
} finally { removeScratch(out); }
