/**
 * How long each step of a compilation took the last time, in the cache of the machine. It is only for the percentage that a person sees: a
 * file that is not there, or is of another version, is no last time.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { kept } from "./pipeline/cache-root.ts";
import type { StepTimes } from "./progress.ts";
import { digestOf } from "./reuse/record.ts";

/** `asked`: all that makes one compilation take another time than the next. */
export class KeptTimes {
  private readonly place: string;
  constructor(asked: unknown) { this.place = kept("progress", `${digestOf(JSON.stringify(asked))}.json`); }

  read(): StepTimes | undefined {
    try {
      const times: StepTimes = JSON.parse(readFileSync(this.place, "utf8"));
      return times;
    } catch { return undefined; }
  }
  write(times: StepTimes): void {
    try {
      mkdirSync(dirname(this.place), { recursive: true });
      const half = `${this.place}.${process.pid}`;
      writeFileSync(half, JSON.stringify(times));
      renameSync(half, this.place);
    } catch { /* A disk that is full does not end a compilation that is done. */ }
  }
}
