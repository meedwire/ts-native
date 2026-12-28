/** For the tests: a program without a window that is changed while it runs, as `ts-native dev` changes an app. */
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { macLinker } from "./serve.ts";
import { LiveSession, type LiveUpdate } from "./session.ts";

/** Where a program can be tried: the other systems have their own way to load a patch. */
export const RUNS = process.platform === "darwin" && process.arch === "arm64";

/** The program's own part: it loads the patches in order, tells what came with them, and calls `show` after each. */
export const LOADER = `import "native:string";
import { foreign } from "native:ffi";
import type { i32, ptr, usize, utf8 } from "native:ffi";
import { setInterval } from "native:timers";
import { loadImage } from "LOAD_IMAGE";
const c = foreign.lib("c");
const open = c.fn<(path: utf8, how: utf8) => ptr>("fopen"), close = c.fn<(file: ptr) => i32>("fclose");
const read = c.fn<(into: usize, size: usize, count: usize, file: ptr) => usize>("fread"), room = c.fn<(bytes: usize) => usize>("malloc");
const MOST = 1 << 24, bytes = room(MOST);
let next = 1;
function __ntsc_live_applied(): void {}
show();
setInterval((): void => {
  const file = open("__FOLDER__/patch-" + String(next), "rb");
  if (file === 0) return;
  const why = loadImage(bytes, read(bytes, 1, MOST, file));
  close(file);
  if (why !== "") console.log("not loaded: " + why);
  __ntsc_live_applied();
  next += 1;
  show();
}, 10);
`.replace("LOAD_IMAGE", join(import.meta.dir, "load-image.ts"));

async function* linesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  let rest = "";
  const decoder = new TextDecoder();
  for await (const bytes of stream) {
    const all = (rest + decoder.decode(bytes)).split("\n");
    rest = all.pop() ?? "";
    yield* all;
  }
}

const run = (command: readonly string[]): void => {
  const { exitCode, stderr } = Bun.spawnSync([...command]);
  if (exitCode !== 0) throw new Error(stderr.toString());
};

export class TestProgram {
  readonly folder = mkdtempSync(join(tmpdir(), "ntsc-live-"));
  private readonly linker = macLinker("arm64", "14.0");
  private readonly texts: Map<string, string>;
  private readonly live: LiveSession;
  private readonly app: Bun.Subprocess<"ignore", "pipe", "inherit">;
  private readonly lines: AsyncIterator<string>;

  /** `files`: the text of each one; `main.ts` is where the program starts. `__FOLDER__` in them is the folder of the program. */
  constructor(files: Readonly<Record<string, string>>) {
    const { folder } = this;
    this.texts = new Map(Object.entries(files).map(([name, text]) => [name, text.replaceAll("__FOLDER__", folder)]));
    for (const [name, text] of this.texts) writeFileSync(join(folder, name), text);
    const entry = join(folder, "main.ts");
    this.live = new LiveSession({ compile: { entry, arch: "arm64", platform: "darwin" }, isOpen: (path) => path.startsWith(folder) || path.startsWith(`/private${folder}`), target: "arm64-macho" });
    const base = this.live.start();
    if (!base.success) throw new Error(base.diagnostics.map((one) => one.formatted).join("\n"));
    writeFileSync(`${entry}.s`, base.assembly);
    run(["clang", "-arch", "arm64", `${entry}.s`, "-o", join(folder, "app"), "-Wl,-export_dynamic"]);
    this.app = Bun.spawn([join(folder, "app")], { stdout: "pipe", stderr: "inherit", stdin: "ignore" });
    this.lines = linesOf(this.app.stdout);
  }

  /** The next line that the program writes. */
  async line(): Promise<unknown> { return (await this.lines.next()).value; }

  /** What the program looks for with `existsSync`. */
  put(name: string): void { writeFileSync(join(this.folder, name), ""); }

  /** Asks for the same text again. */
  again(name: string): LiveUpdate { return this.live.update([join(this.folder, name)]); }

  /** Saves the file with the change, and gives the program what came of it. */
  save(name: string, change: (text: string) => string): LiveUpdate {
    const before = this.texts.get(name) ?? "", text = change(before);
    if (text === before) throw new Error("nothing changed");
    const file = join(this.folder, name);
    writeFileSync(file, text);
    const update = this.live.update([file]);
    if (update.kind !== "patch") return update;
    this.texts.set(name, text);
    const made = join(this.folder, "made");
    writeFileSync(`${made}.s`, update.assembly);
    this.linker.assemble(`${made}.s`, `${made}.o`);
    this.linker.link(`${made}.o`, made);
    // Whole at once: the program is looking for it.
    renameSync(made, join(this.folder, `patch-${update.id}`));
    return update;
  }

  /** The last text that the program took goes back to the file. */
  restore(name: string): void { writeFileSync(join(this.folder, name), this.texts.get(name) ?? ""); }

  close(): void {
    this.app.kill();
    rmSync(this.folder, { recursive: true, force: true });
  }
}
