// What `ts-native dev` leaves for the next time (`documentation/reference/HOT_RELOAD.md`, "A segunda abertura"): the app that was put before
// the person, what was brought to it since, and all the files that this came from. If none of them changed, the next `dev` opens the same
// app and brings it the same changes, and the compiler gets ready behind it.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildKey, currentRecord, digestOf, filesIn, forgetRecord, madeOf, seenNow, traceBuild, writeRecord, type Seen, type Tracer } from "@meedwire/ts-native-compiler/reuse";

// Where the app is, as `hosts.ts` puts it.
export interface KeptApp {
  // Only for what is kept.
  readonly folder: string;
  // What the app was asked to be, besides what the compiler was.
  readonly asked: unknown;
  // What opens, and what goes in it with no compiler.
  readonly bundle: string;
  readonly parts: () => readonly string[];
  // What the compiler makes for it.
  readonly library: readonly string[];
  readonly open: () => void;
}
// What tells a program from another: its stylesheet goes to the app by itself.
export interface Shown { readonly css: string; readonly program: string }
export interface Base { readonly seen: readonly Seen[]; readonly assembly: string }
export interface Last { readonly shown: Shown; readonly patches: readonly Buffer[]; readonly restyled: boolean; readonly assembly: string }

export const forDevelopment = /^NTUI_/;

export class KeptProgram {
  private readonly file: string;
  private readonly key: string;
  private seen: Map<string, Seen> | undefined;
  private notes: Record<string, string> = {};
  private patches: string[] = [];

  constructor(private readonly app: KeptApp, compiled: unknown) {
    this.file = join(app.folder, "dev.json");
    this.key = buildKey([app.asked, compiled], forDevelopment);
  }

  // The program knows the file and not what is in it, which is of one session and only for this person.
  writeChannel(channel: string): string {
    const path = this.channelFile;
    mkdirSync(this.app.folder, { recursive: true });
    rmSync(path, { force: true });
    writeFileSync(path, channel, { mode: 0o600, flag: "wx" });
    return path;
  }
  get channelFile(): string { return join(this.app.folder, "channel"); }
  forgetChannel(): void { rmSync(this.channelFile, { force: true }); }

  trace(folder: string): Tracer { return traceBuild(join(this.app.folder, "trace.json"), folder); }
  readSeen(tracer: Tracer): readonly Seen[] | undefined { return tracer.seen(join(this.app.folder, "..")); }

  // The app of the last time, if it is still what these files say.
  last(): Last | undefined {
    const record = currentRecord(this.file, this.key);
    if (record === undefined) return undefined;
    const { css = "", program = "", restyled = "", assembly = "", library = "", patches = "" } = record.notes;
    this.seen = new Map(record.deps.map((one) => [one[0], one]));
    this.notes = { ...record.notes };
    this.patches = patches === "" ? [] : patches.split("\n");
    return {
      shown: { css, program }, patches: this.patches.map((path) => readFileSync(path)), restyled: restyled !== "",
      // Another compilation may have written its library in the place of the one that this app has.
      assembly: library === this.libraryMark() && this.patches.length === 0 ? assembly : "",
    };
  }
  open(): void { this.app.open(); }

  // Before the app is put again: until `opened` there is nothing to come back to.
  forget(): void {
    forgetRecord(this.file);
    this.seen = undefined;
    for (const path of this.patches) rmSync(path, { force: true });
    this.patches = [];
  }
  // With no `base` (a file changed while it was compiled) the next `dev` compiles.
  opened(base: Base | undefined, shown: Shown): void {
    if (base === undefined) return;
    this.seen = new Map(base.seen.map((one) => [one[0], one]));
    this.notes = { css: shown.css, program: shown.program, restyled: "", assembly: base.assembly, library: this.libraryMark() };
    this.save();
  }
  // The files as they are before the compiler reads them.
  read(files: readonly string[]): readonly Seen[] { return seenNow(files.map((file) => `f:${file}`)); }
  // The app has now what these files say. One that was saved again since comes again too.
  took(files: readonly Seen[], change: { readonly patch?: Buffer; readonly css?: string }): void {
    if (this.seen === undefined) return;
    const now = new Map(this.read(files.map(([dep]) => dep.slice(2))).map((one) => [one[0], one]));
    for (const one of files) if (this.seen.has(one[0]) && now.get(one[0])?.[1] === one[1]) this.seen.set(one[0], now.get(one[0]) ?? one);
    if (change.css !== undefined) this.notes = { ...this.notes, css: change.css, restyled: "1" };
    if (change.patch !== undefined) {
      const path = join(this.app.folder, `patch-${this.patches.length + 1}`);
      writeFileSync(path, change.patch);
      this.patches.push(path);
    }
    this.save();
  }
  // The same program was put again, with other pictures.
  putAgain(): void { this.save(); }

  private libraryMark(): string { return digestOf(JSON.stringify(madeOf(this.app.library))); }
  private save(): void {
    if (this.seen === undefined) return;
    for (const one of seenNow(this.app.parts())) this.seen.set(one[0], one);
    writeRecord(this.file, {
      version: 1, key: this.key, deps: [...this.seen.values()], made: madeOf([...filesIn(this.app.bundle), ...this.patches]), notes: { ...this.notes, patches: this.patches.join("\n") },
    });
  }
}
