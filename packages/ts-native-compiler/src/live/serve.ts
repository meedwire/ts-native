/**
 * `ntsc compile ... --live=<folder>`: after it makes the program, the process stays, with what it knows of it, and turns each change into
 * a library (`documentation/reference/HOT_RELOAD.md`).
 *
 * Who started it writes a line of JSON for each request, `{"changed": ["/file.ts"]}`, and reads a line that begins by `@live ` for each
 * answer. It must not open a port nor know the program that runs: who carries the library there is who asks.
 */
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { createInterface } from "node:readline";
import { androidSdk } from "../features/c/sdk.ts";
import type { LiveTarget } from "./assembly.ts";
import type { LiveSession } from "./session.ts";

export const ANSWER = "@live ";

export type LiveAnswer =
  | { readonly kind: "ready" }
  | { readonly kind: "same" }
  | { readonly kind: "patch"; readonly id: number; readonly library: string; readonly compiled: number; readonly linked: number }
  | { readonly kind: "errors"; readonly errors: readonly string[] }
  | { readonly kind: "restart"; readonly reason: string };

export const isInside = (folder: string) => (file: string): boolean => {
  const path = relative(folder, file);
  return path !== "" && !path.startsWith("..") && !path.split(sep).includes("node_modules");
};

export function liveTarget(platform: string, arch: string): LiveTarget | undefined {
  if (arch !== "arm64") return undefined;
  return platform === "darwin" ? "arm64-macho" : platform === "android" ? "arm64-elf" : undefined;
}

function run(command: readonly string[]): void {
  const [program = "", ...args] = command, done = spawnSync(program, args, { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${program}: ${done.stderr || (done.error?.message ?? "")}`);
}

export interface PatchLinker {
  /** What turns a `.s` into a `.o`, up to the names of the files. */
  readonly assemble: readonly string[];
  /** What turns a `.o` into a library, given both. */
  readonly link: (object: string, library: string) => readonly string[];
}

export function macLinker(arch: string, oldest: string): PatchLinker {
  const sdk = spawnSync("xcrun", ["--show-sdk-path"], { encoding: "utf8" }).stdout.trim();
  return {
    assemble: ["clang", "-arch", arch, `-mmacosx-version-min=${oldest}`, "-c"],
    link: (object, library) => ["ld", "-dylib", "-arch", arch, "-platform_version", "macos", oldest, oldest, "-undefined", "dynamic_lookup", object, "-o", library, "-syslibroot", sdk, "-lSystem"],
  };
}

/** Whoever links the program does it with `-z global`: a library of Android finds in itself, or in one of these, what it does not say where to look for. */
export function androidLinker(): PatchLinker {
  const clang = androidSdk("arm64").clang;
  return {
    assemble: [...clang, "-c"],
    link: (object, library) => [...clang, "-shared", "-Wl,-z,max-page-size=16384", "-Wl,--no-as-needed", object, "-o", library, "-landroid", "-llog", "-lm", "-ldl"],
  };
}

const say = (answer: LiveAnswer): void => { process.stdout.write(`${ANSWER}${JSON.stringify(answer)}\n`); };

function answer(session: LiveSession, changed: readonly string[], base: string, linker: PatchLinker): LiveAnswer {
  const start = performance.now(), made = session.update(changed);
  if (made.kind !== "patch") return made;
  const compiled = performance.now(), name = `${base}.live-${made.id}`, assembly = `${name}.s`, object = `${name}.o`;
  writeFileSync(assembly, made.assembly);
  run([...linker.assemble, assembly, "-o", object]);
  run(linker.link(object, name));
  if (process.env.NTSC_LIVE_KEEP !== "1") for (const file of [assembly, object]) rmSync(file);
  return { kind: "patch", id: made.id, library: name, compiled: Math.round(compiled - start), linked: Math.round(performance.now() - compiled) };
}

export async function serveLive(session: LiveSession, base: string, linker: PatchLinker): Promise<void> {
  say({ kind: "ready" });
  setTimeout(() => session.warm(), 0);
  for await (const line of createInterface({ input: process.stdin })) {
    if (line.trim() === "") continue;
    const request: unknown = JSON.parse(line);
    const changed = typeof request === "object" && request !== null && "changed" in request && Array.isArray(request.changed) ? request.changed.filter((file) => typeof file === "string") : [];
    try { say(answer(session, changed, base, linker)); } catch (error) { say({ kind: "restart", reason: error instanceof Error ? error.message : String(error) }); }
  }
}
