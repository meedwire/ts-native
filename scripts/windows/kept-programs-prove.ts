#!/usr/bin/env bun
/**
 * Prova, num Windows real, que os programas de video da UI nao sao compilados ao abrir: os estagios vem prontos na biblioteca
 * (`packages/ts-native-ui-gpu/src/generated/*-dxbc.ts`) e o que o driver montou fica num arquivo entre duas aberturas.
 *
 *   NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\...' bun run scripts/windows/kept-programs-prove.ts [adaptador...]
 *
 * Escreve apenas em NTSC_WINDOWS_DIR no PC. Codigo 1 se algo diferir.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createToolchain } from "../../packages/ts-native-module-kit/src/toolchain.ts";
import { linkWindowsLibrary } from "../../packages/ts-native-module-kit/src/windows.ts";

const root = resolve(import.meta.dir, "../.."), host = process.env.NTSC_WINDOWS_SSH, directory = process.env.NTSC_WINDOWS_DIR, outputDirectory = "out/kept-programs";
if (!host || !directory) throw new Error("NTSC_WINDOWS_SSH e NTSC_WINDOWS_DIR dizem em que Windows rodar");
mkdirSync(resolve(root, outputDirectory), { recursive: true });
const exe = linkWindowsLibrary(createToolchain(root), { entry: "packages/ts-native-ui-gpu/tools/kept-programs.ts", name: "kept-programs", shared: false, outputDirectory, optimize: "O2" });
const sent = spawnSync("scp", ["-q", exe, `${host}:${directory.replaceAll("\\", "/")}/`], { encoding: "utf8" });
if (sent.status !== 0) throw new Error(sent.stderr);
const there = (command: string): string => spawnSync("ssh", ["-o", "BatchMode=yes", host, `cd /d ${directory}&& ${command}`], { encoding: "utf8", timeout: 60000 }).stdout;

let failures = 0;
const adapters = process.argv.length > 2 ? process.argv.slice(2) : ["intel", "nvidia", "basic"];
for (const adapter of adapters) {
  const file = `programs-${adapter}.bin`;
  // O terceiro caso: um arquivo que nao e de programas nao impede nada.
  for (const [what, before, kept] of [["primeira abertura", `del ${file} 2>nul&`, 0], ["segunda", "", 13], ["arquivo estragado", `echo isto nao e um programa> ${file}&`, 0], ["depois dele", "", 13]] as const) {
    const said = there(`${before} set NTWG_D3D12_ADAPTER=${adapter}&& set NTWG_ARG0=ready&& set NTWG_ARG1=${file}&& kept-programs.exe`);
    const got = /PROGRAMS (\d+) COMPILED (\d+) READY (\d+) KEPT (\d+)/.exec(said)?.slice(1).map(Number), time = /TIME (.*)/.exec(said)?.[1] ?? "", ok = got !== undefined && got[0] === 13 && got[1] === 0 && got[2] === 12 && got[3] === kept;
    if (!ok) failures++;
    console.log(`${ok ? "OK  " : "DIFF"} ${what} [${adapter}] ${ok ? time : said.slice(-300)}`);
  }
}
process.exit(failures === 0 ? 0 : 1);
