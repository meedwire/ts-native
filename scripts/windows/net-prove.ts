#!/usr/bin/env bun
/**
 * Prova de execucao do native:net no Windows: compila `fixtures/checks/native-net/net_client_life.ts` (O0 e O2) no Mac, liga com zig,
 * copia para a maquina Windows, roda e compara a saida com a do Node desta maquina.
 *
 *   NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\rnw088\ntsc-net' bun run scripts/windows/net-prove.ts [<host> <porta>]...
 *
 * Cada par `<host> <porta>` e uma maquina de verdade vista do PC (a impressora na 9100, ou um IP da rede sem ninguem): o programa conecta
 * la, manda uma linha de texto, encerra, e a prova so mostra o que ele contou.
 * Sem NTSC_WINDOWS_SSH so compila e liga. Escreve apenas em NTSC_WINDOWS_DIR no PC.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import { createToolchain } from "../../packages/ts-native-module-kit/src/toolchain.ts";
import { linkWindowsLibrary } from "../../packages/ts-native-module-kit/src/windows.ts";

const root = resolve(import.meta.dir, "../..");
const entry = "fixtures/checks/native-net/net_client_life.ts";
const outputDirectory = "out/windows-net";
const machines = process.argv.slice(2);
if (machines.length % 2 !== 0 || machines.some((text) => !/^[\w.:-]+$/.test(text))) {
  console.error("uso: net-prove.ts [<host> <porta>]...");
  process.exit(2);
}

const kit = createToolchain(root);
mkdirSync(resolve(root, outputDirectory), { recursive: true });
const programs = [
  linkWindowsLibrary(kit, { entry, name: "net_client_O0", shared: false, outputDirectory, optimize: "O0" }),
  linkWindowsLibrary(kit, { entry, name: "net_client_O2", shared: false, outputDirectory, optimize: "O2" }),
];
console.log(`built ${programs.join(" ")}`);

const host = process.env.NTSC_WINDOWS_SSH;
const directory = process.env.NTSC_WINDOWS_DIR;
if (!host || !directory) {
  console.log("NTSC_WINDOWS_SSH/NTSC_WINDOWS_DIR ausentes: execucao no Windows PULADA");
  process.exit(0);
}

const node = spawnSync("node", ["--import", resolve(root, "scripts/node-compat/register-native.mjs"), "--experimental-transform-types", "--no-warnings", entry], { cwd: root, encoding: "utf8" });
if (node.status !== 0) { console.error(node.stderr); process.exit(1); }
const remote = (command: string) => spawnSync("ssh", ["-o", "BatchMode=yes", host, command], { encoding: "utf8", timeout: 120_000 });
remote(`if not exist ${directory} mkdir ${directory}`);
const copy = spawnSync("scp", ["-q", ...programs, `${host}:${directory.replace(/\\/g, "/")}/`], { encoding: "utf8", env: { ...process.env, COPYFILE_DISABLE: "1" } });
if (copy.status !== 0) { console.error(copy.stderr); process.exit(1); }

let failed = false;
for (const program of programs.map((path) => basename(path))) {
  const run = remote(`cd /d ${directory} && ${program}`);
  const same = run.status === 0 && run.stdout.replaceAll("\r\n", "\n") === node.stdout;
  console.log(`${program}: ${same ? "igual ao Node" : `DIFERENTE (codigo ${run.status})\n${run.stdout}${run.stderr}\n--- Node\n${node.stdout}`}`);
  if (!same) failed = true;
  for (let index = 0; index < machines.length; index += 2) {
    const real = remote(`cd /d ${directory} && ${program} ${machines[index]} ${machines[index + 1]}`);
    console.log(`${program} ${machines[index]} ${machines[index + 1]}: codigo ${real.status}\n${real.stdout}${real.stderr}`);
  }
}
process.exit(failed ? 1 : 0);
