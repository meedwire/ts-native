/**
 * `ntsc compile ... --live=<folder>`: after it makes the program, the process stays, with what it knows of it, and turns each change into
 * a library (`documentation/reference/HOT_RELOAD.md`).
 *
 * Who started it writes a line of JSON for each request, `{"changed": ["/file.ts"]}`, and reads a line that begins by `@live ` for each
 * answer; the ones that begin by `@progress ` say how far the first compilation is (`progress.ts`). It must not open a port nor know the program that runs: who carries the library there is who asks.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { createInterface } from "node:readline";
import { androidSdk } from "../features/c/sdk.ts";
import type { LiveTarget } from "./assembly.ts";
import { imageOf } from "./image.ts";
import type { LiveSession } from "./session.ts";

export const ANSWER = "@live ";

export type LiveAnswer =
  /** `assembly`: the digest of the program. `linked`: it was made now, and not by a compilation of before. */
  | { readonly kind: "ready"; readonly assembly: string; readonly linked: boolean }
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
  return platform === "darwin" || platform === "ios-simulator" ? "arm64-macho" : platform === "android" ? "arm64-elf" : undefined;
}

function run(command: readonly string[]): void {
  const [program = "", ...args] = command, done = spawnSync(program, args, { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${program}: ${done.stderr || (done.error?.message ?? "")}`);
}

export interface PatchLinker {
  /** Turns a `.s` into a `.o`. */
  readonly assemble: (assembly: string, object: string) => void;
  /** Writes what the program loads out of a `.o`. */
  readonly link: (object: string, library: string) => void;
}

// The driver looks for the file it is asked about.
const NONE = "/dev/null";
/**
 * The assembler that a driver runs, with no driver: `clang` takes 40 ms to find itself and the system each time, and says with `-###` what
 * it found. A driver that says something else is run whole.
 */
export function assemblerOf(driver: readonly string[]): PatchLinker["assemble"] {
  const [program = "", ...flags] = driver, whole = (from: string, to: string): string[] => [...driver, "-x", "assembler", "-c", from, "-o", to];
  const said = spawnSync(program, [...flags, "-###", "-x", "assembler", "-c", NONE, "-o", "live-out.o"], { encoding: "utf8" }).stderr ?? "";
  const line = said.trim().split("\n").at(-1) ?? "", words = [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, word = ""]) => word.replace(/\\(.)/g, "$1"));
  const alone = words[1] === "-cc1as" && words.includes(NONE) && words.includes("live-out.o");
  return (from, to) => run(alone ? words.map((word) => word === NONE ? from : word === "live-out.o" ? to : word) : whole(from, to));
}

export function macLinker(arch: string, oldest: string): PatchLinker {
  return {
    assemble: assemblerOf(["clang", "-arch", arch, `-mmacosx-version-min=${oldest}`]),
    link: (object, library) => writeFileSync(library, imageOf(readFileSync(object))),
  };
}

/** Whoever links the program does it with `-z global`: a library of Android finds in itself, or in one of these, what it does not say where to look for. */
export function androidLinker(): PatchLinker {
  const clang = androidSdk("arm64").clang;
  return {
    assemble: assemblerOf(clang),
    link: (object, library) => run([...clang, "-shared", "-Wl,-z,max-page-size=16384", "-Wl,--no-as-needed", object, "-o", library, "-landroid", "-llog", "-lm", "-ldl"]),
  };
}

const say = (answer: LiveAnswer): void => { process.stdout.write(`${ANSWER}${JSON.stringify(answer)}\n`); };

function answer(session: LiveSession, changed: readonly string[], base: string, linker: PatchLinker): LiveAnswer {
  const start = performance.now(), made = session.update(changed);
  if (made.kind !== "patch") return made;
  const compiled = performance.now(), name = `${base}.live-${made.id}`, assembly = `${name}.s`, object = `${name}.o`;
  writeFileSync(assembly, made.assembly);
  linker.assemble(assembly, object);
  linker.link(object, name);
  if (process.env.NTSC_LIVE_KEEP !== "1") for (const file of [assembly, object]) rmSync(file);
  return { kind: "patch", id: made.id, library: name, compiled: Math.round(compiled - start), linked: Math.round(performance.now() - compiled) };
}

export async function serveLive(session: LiveSession, base: string, linker: PatchLinker, program: { readonly assembly: string; readonly linked: boolean }): Promise<void> {
  say({ kind: "ready", ...program });
  setTimeout(() => session.warm(), 0);
  for await (const line of createInterface({ input: process.stdin })) {
    if (line.trim() === "") continue;
    const request: unknown = JSON.parse(line);
    const changed = typeof request === "object" && request !== null && "changed" in request && Array.isArray(request.changed) ? request.changed.filter((file) => typeof file === "string") : [];
    try { say(answer(session, changed, base, linker)); } catch (error) { say({ kind: "restart", reason: error instanceof Error ? error.message : String(error) }); }
  }
}
