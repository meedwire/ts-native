#!/usr/bin/env bun
/**
 * Prova de execucao do FFI do Windows: compila `fixtures/checks/native-ffi-windows/win_ffi_probe.ts`
 * no Mac, liga com zig (DLL de importacao por DLL), copia para a maquina Windows e roda cada
 * `probe_*` pelo carregador de teste (`harness/loader.c`, C so como harness).
 *
 *   NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\rnw088\ntsc-ui\win-ffi' bun run scripts/windows/windows-ffi-prove.ts
 *
 * Sem NTSC_WINDOWS_SSH so compila e liga. Escreve apenas em NTSC_WINDOWS_DIR no PC.
 * Rode sob a trava de CPU (`.cache/coord/cpu-lock.sh`).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createToolchain } from "../../packages/ts-native-module-kit/src/toolchain.ts";
import { linkWindowsLibrary } from "../../packages/ts-native-module-kit/src/windows.ts";

const root = resolve(import.meta.dir, "../..");
const outputDirectory = "out/windows-ffi";
const probes = ["probe_time", "probe_memory", "probe_com_dxgi", "probe_callback", "probe_window_message=0xDEADBEEF0000000F", "probe_window_word=0x12340000000F"];

const kit = createToolchain(root);
mkdirSync(resolve(root, outputDirectory), { recursive: true });
const dll = linkWindowsLibrary(kit, {
  entry: "fixtures/checks/native-ffi-windows/win_ffi_probe.ts", name: "win_ffi_probe", shared: true, outputDirectory, optimize: "O2",
});
const loader = resolve(root, outputDirectory, "loader.exe");
kit.runOrFail(["zig", "cc", "-target", "x86_64-windows-gnu", "-O2", "-Werror",
  "fixtures/checks/native-ffi-windows/harness/loader.c", "-o", loader]);
const exe = linkWindowsLibrary(kit, {
  entry: "fixtures/checks/native-ffi-windows/win_exe_entry.ts", name: "win_exe_entry", shared: false, outputDirectory, optimize: "O2",
});
console.log(`built ${dll} ${exe}`);

const host = process.env.NTSC_WINDOWS_SSH;
const directory = process.env.NTSC_WINDOWS_DIR;
if (!host || !directory) {
  console.log("NTSC_WINDOWS_SSH/NTSC_WINDOWS_DIR ausentes: execucao no Windows PULADA");
  process.exit(0);
}
const copy = spawnSync("scp", ["-q", dll, loader, exe, `${host}:${directory.replace(/\\/g, "/")}/`], { encoding: "utf8", env: { ...process.env, COPYFILE_DISABLE: "1" } });
if (copy.status !== 0) { console.error(copy.stderr); process.exit(1); }
const run = spawnSync("ssh", ["-o", "BatchMode=yes", host, `cd /d ${directory} && loader.exe win_ffi_probe.dll ${probes.join(" ")}`], { encoding: "utf8" });
process.stdout.write(run.stdout);
const exeRun = spawnSync("ssh", ["-o", "BatchMode=yes", host, `cd /d ${directory} && powershell -NoProfile -Command "& .\\win_exe_entry.exe; Write-Output exit=$LASTEXITCODE"`], { encoding: "utf8" });
process.stdout.write(exeRun.stdout);
const exeOk = exeRun.stdout.includes("exe: soma ok") && exeRun.stdout.includes("exit=42");
if (!exeOk) console.error("win_exe_entry: saida/codigo inesperados");
if (run.stderr.length > 0) process.stderr.write(run.stderr.split("\n").filter((line) => !line.startsWith("**")).join("\n"));
process.exit(run.status === 0 && exeOk ? 0 : 1);
