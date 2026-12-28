#!/usr/bin/env bun
/**
 * Prova de execucao do native:os no Windows: compila `fixtures/checks/native-os` (O0 e O2) no Mac, liga com zig, copia para o PC e roda.
 * `os_basics` tem que sair igual ao que o Node DO PC responde; `os_system`, igual ao Node daqui ate as interfaces de rede, que o Windows ainda nao tem.
 *
 *   NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\rnw088\ntsc-os' bun run scripts/windows/os-prove.ts
 *
 * Sem NTSC_WINDOWS_SSH so compila e liga. Escreve apenas em NTSC_WINDOWS_DIR no PC.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createToolchain } from "../../packages/ts-native-module-kit/src/toolchain.ts";
import { linkWindowsLibrary } from "../../packages/ts-native-module-kit/src/windows.ts";

const root = resolve(import.meta.dir, "../.."), outputDirectory = "out/windows-os", kit = createToolchain(root);
mkdirSync(resolve(root, outputDirectory), { recursive: true });
const programs = ["os_basics", "os_system"].flatMap((name) => (["O0", "O2"] as const).map((optimize) =>
  linkWindowsLibrary(kit, { entry: `fixtures/checks/native-os/${name}.ts`, name: `${name}_${optimize}`, shared: false, outputDirectory, optimize })));
console.log(`built ${programs.map((path) => basename(path)).join(" ")}`);

const host = process.env.NTSC_WINDOWS_SSH, directory = process.env.NTSC_WINDOWS_DIR;
if (!host || !directory) {
  console.log("NTSC_WINDOWS_SSH/NTSC_WINDOWS_DIR ausentes: execucao no Windows PULADA");
  process.exit(0);
}

const oracle = `const os = require("os"), j = JSON.stringify;
console.log("EOL " + j(os.EOL) + " devNull " + os.devNull + "\\nendianness " + os.endianness() + "\\nplatform " + os.platform() + " type " + os.type());
console.log("arch same as process.arch true known true\\nrelease " + os.release() + "\\nhostname " + os.hostname() + "\\ntmpdir " + os.tmpdir() + "\\nhomedir " + os.homedir());
`;
const oracleFile = resolve(root, outputDirectory, "oracle.cjs");
writeFileSync(oracleFile, oracle);
const here = spawnSync("node", ["--import", resolve(root, "scripts/node-compat/register-native.mjs"), "--experimental-transform-types", "--no-warnings", "fixtures/checks/native-os/os_system.ts"], { cwd: root, encoding: "utf8" });
if (here.status !== 0) { console.error(here.stderr); process.exit(1); }
const remote = (command: string) => spawnSync("ssh", ["-o", "BatchMode=yes", "-o", "LogLevel=ERROR", host, command], { encoding: "utf8", timeout: 60_000 });
remote(`if not exist ${directory} mkdir ${directory}`);
const copy = spawnSync("scp", ["-q", oracleFile, ...programs.map((path) => resolve(root, path)), `${host}:${directory.replace(/\\/g, "/")}/`], { encoding: "utf8", env: { ...process.env, COPYFILE_DISABLE: "1" } });
if (copy.status !== 0) { console.error(copy.stderr); process.exit(1); }

const lines = (text: string): string => text.replaceAll("\r\n", "\n").trimEnd(), beforeNetwork = (text: string): string => lines(text).split("\nlocal:")[0] ?? "";
const there = remote(`cd /d ${directory} && node oracle.cjs`);
if (there.status !== 0) { console.error("sem Node no PC: " + there.stderr); process.exit(1); }
let failed = false;
for (const program of programs.map((path) => basename(path))) {
  const run = remote(`cd /d ${directory} && ${program}`), basics = program.startsWith("os_basics");
  const got = lines(run.stdout), want = basics ? lines(there.stdout) : beforeNetwork(here.stdout), same = basics ? run.status === 0 && got === want : got === want;
  console.log(`${program}: ${same ? "igual ao Node" : `DIFERENTE (codigo ${run.status})\n${got}\n${run.stderr}\n--- Node\n${want}`}`);
  if (!same) failed = true;
}
process.exit(failed ? 1 : 0);
