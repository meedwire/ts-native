/**
 * Assembles the parts of a program (`packages/ts-native-asm/src/parallel-assemble.ts`), several at a time, and keeps the object of each one
 * in the cache of the machine. A part has the text of its functions and nothing of the rest of the program, so a change in a screen
 * assembles the part of that screen and the data.
 *
 * The key of an object is the text of the part and what the driver says it runs to assemble it: the assembler with its path and version, the
 * target, the SDK and the flags, with what the environment changes in them.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keep, kept, removeScratch, scratchFolder } from "./cache-root.ts";
import { runWhole } from "./run-whole.ts";

export interface Assembled {
  /** The object of each part, in order. They are of the cache: whoever links them does not remove them. */
  readonly objects: readonly string[];
  /** How many were not in the cache. */
  readonly made: number;
}

/** On Apple systems the driver runs the C preprocessor on a `.s` unless told that it is only assembly. The compiler writes nothing for it. */
const ASSEMBLE = ["-x", "assembler", "-c"];

/** The command that the driver runs for a file, without the folder where it was asked. */
function assemblerOf(driver: readonly string[], work: string): string | null {
  const [command = "clang", ...flags] = driver;
  writeFileSync(join(work, "part.s"), "");
  const shown = spawnSync(command, [...flags, "-###", ...ASSEMBLE, "part.s", "-o", "part.o"], { cwd: work, encoding: "utf8" });
  return shown.status === 0 && shown.stderr !== "" ? shown.stderr.replaceAll(realpathSync(work), "").replaceAll(work, "") : null;
}

/**
 * How many assemblers at once: the processors that are free, and never less than half of them. The load is a queue, not what is in use: a computer
 * that is busy with other things would assemble one part at a time, and take twice as long.
 */
export function assemblyJobs(processors: number, load: number): number {
  return Math.max(1, Math.ceil(processors / 2), Math.min(8, Math.floor(processors - load)));
}

const isObject = (path: string): boolean => existsSync(path) && statSync(path).size > 0;

/** Null if a part does not assemble: its text goes to `rejected` with the number of the part, to be looked at. */
export function assembleParts(parts: readonly string[], driver: readonly string[], jobs: number, rejected: (index: number) => string): Assembled | null {
  const work = scratchFolder("assemble");
  try {
    const assembler = assemblerOf(driver, work);
    if (assembler === null) return null;
    const all = parts.map((text, index) => ({
      text, index, source: join(work, `part${index}.s`), object: join(work, `part${index}.o`),
      place: kept("object", `${createHash("sha256").update(assembler).update("\0").update(text).digest("hex")}.o`),
    }));
    // The biggest first: the last one to end is a small one.
    const missing = all.filter((part) => !isObject(part.place)).sort((a, b) => b.text.length - a.text.length);
    if (missing.length > 0) {
      for (const part of missing) writeFileSync(part.source, part.text);
      const status = runWhole("xargs", ["-P", String(Math.max(1, jobs)), "-I", "{part}", ...driver, ...ASSEMBLE, "part{part}.s", "-o", "part{part}.o"], {
        cwd: work, input: missing.map((part) => `${part.index}\n`).join(""),
      });
      if (status !== 0) {
        for (const part of missing) if (!isObject(part.object)) writeFileSync(rejected(part.index), part.text);
        return null;
      }
      for (const part of missing) keep(part.object, part.place);
    }
    return { objects: all.map((part) => part.place), made: missing.length };
  } finally {
    removeScratch(work);
  }
}
