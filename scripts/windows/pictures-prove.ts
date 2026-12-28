#!/usr/bin/env bun
/**
 * Prova, num Windows real, a leitura de imagem da UI: PNG e JPEG, do arquivo e do que foi baixado, no tamanho pedido, com transparencia e nas
 * oito orientacoes de EXIF (`packages/ts-native-ui-gpu/tools/picture-cases.ts`).
 *
 *   NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\...' bun run scripts/windows/pictures-prove.ts
 *
 * Escreve apenas em NTSC_WINDOWS_DIR no PC. Roda de um Mac. Codigo 1 se algo diferir.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createToolchain } from "../../packages/ts-native-module-kit/src/toolchain.ts";
import { linkWindowsLibrary } from "../../packages/ts-native-module-kit/src/windows.ts";
import { PLAIN, pictureCases, pictureFault, plainPng } from "../../packages/ts-native-ui-gpu/tools/picture-cases.ts";

const root = resolve(import.meta.dir, "../.."), host = process.env.NTSC_WINDOWS_SSH, directory = process.env.NTSC_WINDOWS_DIR, outputDirectory = "out/windows-pictures";
if (!host || !directory) throw new Error("NTSC_WINDOWS_SSH e NTSC_WINDOWS_DIR dizem em que Windows rodar");
mkdirSync(resolve(root, outputDirectory), { recursive: true });
const local = resolve(root, outputDirectory, "quarters.png");
writeFileSync(local, plainPng());
const exe = linkWindowsLibrary(createToolchain(root), { entry: "packages/ts-native-ui-gpu/tools/pictures.ts", name: "pictures", shared: false, outputDirectory, optimize: "O2" });
const sent = spawnSync("scp", ["-q", exe, local, `${host}:${directory.replaceAll("\\", "/")}/`], { encoding: "utf8" });
if (sent.status !== 0) throw new Error(sent.stderr);
const read = (source: string, most: number): string =>
  spawnSync("ssh", ["-o", "BatchMode=yes", host, `cd /d ${directory}&& set NTWG_ARG0=${source}&& set NTWG_ARG1=${most}&& pictures.exe`], { encoding: "utf8", timeout: 60000 }).stdout;

let failures = 0;
function say(what: string, fault: string): void {
  if (fault !== "") failures++;
  console.log(fault === "" ? `OK   ${what}` : `DIFF ${what}: ${fault}`);
}
say("PNG do app", pictureFault(read("file:quarters.png", 4096), { size: "64x32", decoded: "64x32", colors: PLAIN }));
for (const one of pictureCases()) say(one.name, pictureFault(read(one.bytes.toString("hex"), one.most), one));
const bad = read(Buffer.from("isto nao e uma imagem").toString("hex"), 16);
say("o que nao e imagem", bad.includes("PICTURE none") ? "" : bad);
process.exit(failures === 0 ? 0 : 1);
