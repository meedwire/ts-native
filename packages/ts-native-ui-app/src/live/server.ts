// `ts-native dev`: builds an app that can be changed, opens it, looks at its files and brings to it what changed, while it runs
// (`documentation/reference/HOT_RELOAD.md`). What runs in the app is `client.ts`; what turns a file into code is `ntsc compile --live`.
//
// It listens only in this computer, and whoever connects and does not begin by the key of the session is let go with no answer.
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, watch, type FSWatcher } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { dirname, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { writeSheet } from "../engine-in-bun.ts";
import { isOfApp } from "../app-sources.ts";
import { fileOf } from "../packages.ts";
import type { VirtualModuleContext } from "../index.ts";
import { KeptProgram, type Base, type KeptApp, type Last, type Shown } from "./kept.ts";
import { errorTerminal, ProgressView, readProgress, type ProgressState, type Terminal } from "@meedwire/ts-native-compiler/progress";
import { digestOf } from "@meedwire/ts-native-compiler/reuse";

const ANSWER = "@live ", COMPILER = fileOf("@meedwire/ts-native-compiler", "src/cli.ts");
// A program that saves writes more than once.
const SETTLE = 12;

type Answer =
  | { readonly kind: "ready"; readonly assembly: string; readonly linked: boolean }
  | { readonly kind: "same" }
  | { readonly kind: "patch"; readonly id: number; readonly library: string; readonly compiled: number; readonly linked: number }
  | { readonly kind: "errors"; readonly errors: readonly string[] }
  | { readonly kind: "restart"; readonly reason: string };

export interface LivePlace {
  // Of the app: its `.tsx`, and the folder whose files may change.
  readonly entry: string;
  readonly root: string;
  // What the compiler is told besides the entry, up to `--live`.
  readonly compile: readonly string[];
  readonly platform: "darwin" | "android" | "windows" | "ios-simulator";
  readonly env?: Record<string, string>;
  // Puts the app that was compiled before the person, in the place of the one that is open.
  readonly open: (port: number) => void | Promise<void>;
  readonly say?: (line: string) => void;
  // Where it is said how far a compilation of the whole program is. Left out, the one of this process.
  readonly terminal?: Terminal;
  // Where the app stays for the next time. Left out, each time compiles it.
  readonly kept?: KeptApp;
}

// The bytes of a message as `client.ts` reads them.
export function message(name: string, argument: string, body: string | Buffer = ""): Buffer {
  const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : body;
  return Buffer.concat([Buffer.from(`${name} ${argument} ${bytes.length}\n`), bytes]);
}
export function sheetMessage(css: string): Buffer {
  const { sheet, rules, words, numbers } = writeSheet(css);
  return message("sheet", "-", [sheet, rules, words.join("\u0001"), numbers.join(",")].join("\u0002"));
}

const isKey = (said: string, key: string): boolean => said.length === key.length && timingSafeEqual(Buffer.from(said), Buffer.from(key));

// The one that the app connects to.
export class LiveWire {
  private readonly says = randomBytes(16).toString("hex");
  private readonly hears = randomBytes(16).toString("hex");
  private readonly server: Server;
  // One in each place where it is open.
  private readonly apps = new Set<Socket>();
  // Of the program that runs: an app that lost the connection asks for the ones it does not have.
  private patches: Buffer[] = [];
  private sheet: Buffer | undefined;
  private said: Buffer | undefined;
  private stack: Buffer | undefined;
  port = 0;

  constructor(private readonly heard: (line: string) => void) { this.server = createServer((socket) => this.meet(socket)); }

  get channel(): string { return `${this.port}:${this.says}:${this.hears}`; }
  get connected(): boolean { return this.apps.size > 0; }

  listen(): Promise<void> {
    return new Promise((done, failed) => {
      this.server.once("error", failed);
      this.server.listen(0, "127.0.0.1", () => {
        const address = this.server.address();
        if (typeof address === "object" && address !== null) this.port = address.port;
        done();
      });
    });
  }
  close(): void { for (const app of this.apps) app.destroy(); this.server.close(); }
  private send(bytes: Buffer): void { for (const app of this.apps) app.write(bytes); }

  private meet(socket: Socket): void {
    let line = "", known = false;
    const late = setTimeout(() => { if (!known) socket.destroy(); }, 2000);
    socket.setNoDelay(true);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => { clearTimeout(late); this.apps.delete(socket); });
    socket.on("data", (bytes) => {
      line += bytes.toString("utf8");
      if (line.length > 1 << 16) { socket.destroy(); return; }
      for (let end = line.indexOf("\n"); end >= 0; end = line.indexOf("\n")) {
        const one = line.slice(0, end);
        line = line.slice(end + 1);
        if (known) { this.heard(one); continue; }
        const [key = "", has = ""] = one.split(" ");
        if (!isKey(key, this.says)) { socket.destroy(); return; }
        known = true;
        this.apps.add(socket);
        socket.write(`${this.hears}\n`);
        for (const patch of this.patches.slice(Number(has) || 0)) socket.write(patch);
        for (const one of [this.sheet, this.stack, this.said]) if (one !== undefined) socket.write(one);
        this.stack = undefined;
        this.heard("open");
      }
    });
  }

  patch(id: number, library: Buffer): void { const made = message("patch", String(id), library); this.patches.push(made); this.send(made); }
  changeSheet(css: string): void { this.sheet = sheetMessage(css); this.send(this.sheet); }
  // "" takes it away.
  tell(text: string, error: boolean): void {
    if (text === "" && this.said === undefined) return;
    const made = message("say", error ? "error" : "info", text);
    this.said = text === "" ? undefined : made;
    this.send(made);
  }
  askRoute(): void { this.send(message("route", "-")); }
  // Ends the app that is open. The next one begins at `stack`.
  leave(stack: string | undefined): void {
    for (const app of this.apps) app.end(message("leave", "-"));
    this.apps.clear();
    this.stack = stack === undefined ? undefined : message("go", "-", stack);
  }
  // What the app that is about to open has to take first.
  restore(patches: readonly Buffer[], css: string | undefined): void {
    this.patches = patches.map((patch, at) => message("patch", String(at + 1), patch));
    if (css !== undefined) this.sheet = sheetMessage(css);
  }
  // The app that comes next is another program.
  renew(stack: string | undefined): void {
    this.leave(stack);
    this.patches = [];
    this.sheet = undefined;
    this.said = undefined;
  }
}

// `ntsc compile --live`, which stays.
class LiveCompiler {
  private process: ChildProcess | undefined;
  private answered: ((answer: Answer) => void) | undefined;
  constructor(private readonly place: LivePlace, private readonly advanced: (state: ProgressState) => void) {}

  start(channel: string, bun: readonly string[] = [], traced: Readonly<Record<string, string>> = {}): Promise<Answer> {
    this.stop();
    const { entry, root, compile, env } = this.place;
    const started = spawn("bun", [...bun, COMPILER, "compile", entry, ...compile, `--live=${root}`], { cwd: dirname(entry), env: { ...process.env, ...env, ...traced, NTSC_LIVE_CHANNEL: channel }, stdio: ["pipe", "pipe", "pipe"] });
    this.process = started;
    const errors: string[] = [];
    createInterface({ input: started.stderr }).on("line", (line) => { errors.push(line); });
    createInterface({ input: started.stdout }).on("line", (line) => {
      if (!line.startsWith(ANSWER)) {
        const state = this.process === started ? readProgress(line) : undefined;
        if (state !== undefined) this.advanced(state);
        return;
      }
      const answer: Answer = JSON.parse(line.slice(ANSWER.length)), answered = this.answered;
      this.answered = undefined;
      answered?.(answer);
    });
    return new Promise((done) => {
      this.answered = done;
      started.on("close", () => {
        if (this.process !== started) return;
        this.process = undefined;
        const answered = this.answered;
        this.answered = undefined;
        answered?.({ kind: "errors", errors: errors.length > 0 ? errors : ["the compiler ended with no word"] });
      });
    });
  }
  change(files: readonly string[]): Promise<Answer> {
    const running = this.process;
    if (running?.stdin == null) return Promise.resolve({ kind: "restart", reason: "the compiler is not there" });
    return new Promise((done) => { this.answered = done; running.stdin?.write(`${JSON.stringify({ changed: files })}\n`); });
  }
  stop(): void { const running = this.process; this.process = undefined; this.answered = undefined; running?.kill(); }
}

const isCode = (file: string): boolean => /\.[cm]?tsx?$/.test(file) && !/\.(test|d)\.tsx?$/.test(file);

// Which text a file has, with no need to read it. "" = there is no such file.
function versionOf(file: string): string {
  const about = statSync(file, { throwIfNoEntry: false });
  return about === undefined ? "" : `${about.ino} ${about.mtimeMs} ${about.size}`;
}

// Runs until `close`. One thing at a time: what is saved meanwhile waits for its turn, all together.
export class LiveServer {
  private readonly wire = new LiveWire((line) => this.heard(line));
  private readonly compiler: LiveCompiler;
  private readonly say: (line: string) => void;
  private readonly progress: ProgressView;
  private advance: ProgressState = { step: "read" };
  // The compiler is busy while it compiles, so the clock that goes on is here.
  private clock: ReturnType<typeof setInterval> | undefined;
  private readonly changed = new Set<string>();
  // The system tells late, and also of a file that was only read.
  private readonly versions = new Map<string, string>();
  private program: Shown | undefined;
  private readonly kept: KeptProgram | undefined;
  // The app that is open is the one of the last time, and the compiler gets ready.
  private warming: Promise<void> | undefined;
  // What the compiler knows, when it is not the program that is open but one to open in its place, made of the same files.
  private next: Base | "unknown" | undefined;
  private restyled = false;
  // Of the files that the compiler refused: what they were then.
  private pending: ReturnType<KeptProgram["read"]> = [];
  private watcher: FSWatcher | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy = false;
  // There is no program to change: the last one could not be made.
  private lacking = true;
  private savedAt = 0;
  private sentAt = 0;
  // What was sent because of a file that was saved. The app also tells of the ones it takes again when it opens.
  private sent: string | undefined;
  private routed: ((stack: string) => void) | undefined;
  private failed = false;
  private meet = (): void => {};
  // An app connected, or none did for a time.
  private readonly met = new Promise<void>((done) => { this.meet = done; });

  constructor(private readonly place: LivePlace) {
    this.compiler = new LiveCompiler(place, (state) => { this.advance = state; });
    this.progress = new ProgressView(place.terminal ?? errorTerminal, "ts-native dev", true);
    this.kept = place.kept === undefined ? undefined : new KeptProgram(place.kept, [place.entry, place.root, place.compile, place.env]);
    const say = place.say ?? ((line) => console.log(`[ts-native dev] ${line}`));
    this.say = (line) => { this.progress.clear(); say(line); };
  }
  async start(): Promise<void> {
    await this.wire.listen();
    this.remember(this.place.root);
    this.watcher = watch(this.place.root, { recursive: true }, (_event, name) => { if (name !== null) this.saved(name.toString()); });
    const last = this.kept?.last();
    if (last === undefined) await this.exclusive(() => this.begin(undefined)); else this.openLast(last);
  }
  private get channel(): string { return this.kept?.writeChannel(this.wire.channel) ?? this.wire.channel; }

  private openLast({ shown, patches, restyled, assembly }: Last): void {
    const start = performance.now();
    this.program = shown;
    this.restyled = restyled;
    this.lacking = false;
    this.wire.restore(patches, restyled ? shown.css : undefined);
    const channel = this.channel;
    this.kept?.open();
    // The app comes first: the compiler takes the whole computer.
    this.warming = Promise.race([this.met, new Promise<void>((done) => { setTimeout(done, 3000); })]).then(() => {
      // Something else than code changed meanwhile, and the whole program is being compiled.
      if (this.warming === undefined) return;
      this.say(`aberto em ${Math.round(performance.now() - start)} ms, como estava; o compilador se prepara`);
      return this.warm(channel, assembly);
    });
  }
  private async warm(channel: string, assembly: string): Promise<void> {
    const start = performance.now(), tracer = this.kept?.trace(dirname(this.place.entry));
    const compiled = this.watched(start, () => this.compiler.start(channel, tracer?.bun, { ...tracer?.env, NTSC_LIVE_HAS: assembly }));
    // The first change needs it.
    void import("../program.ts");
    const answer = await compiled;
    this.warming = undefined;
    if (answer.kind !== "ready") { this.lacking = true; this.fail(answer.kind === "errors" ? answer.errors : [answer.kind]); return; }
    // The same program, or one that has in it what was brought to the last one: that one opens at the first change.
    if (answer.linked) this.next = this.baseOf(tracer, answer.assembly) ?? "unknown";
    this.say(`compilador pronto em ${((performance.now() - start) / 1000).toFixed(1)} s`);
  }
  private baseOf(tracer: ReturnType<KeptProgram["trace"]> | undefined, assembly: string): Base | undefined {
    const seen = tracer === undefined ? undefined : this.kept?.readSeen(tracer);
    return seen === undefined ? undefined : { seen, assembly };
  }
  // Says how far a compilation of the whole program is while it goes. One that is left in the middle never ends, and the next one takes its line.
  private async watched<Made>(start: number, compile: () => Promise<Made>): Promise<Made> {
    this.unwatch();
    this.advance = { step: "read" };
    const show = (): void => this.progress.show(this.advance, performance.now() - start);
    show();
    this.clock = setInterval(show, 100);
    try { return await compile(); } finally { this.unwatch(); }
  }
  private unwatch(): void { clearInterval(this.clock); this.progress.stop(); }
  close(): void {
    this.unwatch();
    clearTimeout(this.timer);
    this.watcher?.close();
    this.compiler.stop();
    this.kept?.forgetChannel();
    this.wire.close();
  }

  private async describe(): Promise<Shown | undefined> {
    const { entry, root, platform, env } = this.place, context: VirtualModuleContext = { entryPath: entry, compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform, env: { ...process.env, ...env } };
    // It brings the compiler of TypeScript, which an app that only opens does not need.
    const { describeProgram } = await import("../program.ts"), made = describeProgram(context);
    return made === undefined ? undefined : { css: made.css, program: digestOf(made.module.source) };
  }
  private remember(folder: string): void {
    for (const one of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, one.name);
      if (!isOfApp(one.name)) continue;
      if (one.isDirectory()) this.remember(path); else this.versions.set(path, versionOf(path));
    }
  }
  private saved(name: string): void {
    if (!isOfApp(name)) return;
    const file = resolve(this.place.root, name);
    if (statSync(file, { throwIfNoEntry: false })?.isDirectory()) return;
    const version = versionOf(file);
    if (version === (this.versions.get(file) ?? "")) return;
    this.versions.set(file, version);
    if (this.changed.size === 0) this.savedAt = performance.now();
    this.changed.add(file);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.exclusive(() => this.follow()), SETTLE);
  }
  private async exclusive(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await work();
      while (this.changed.size > 0) await this.follow();
    } catch (error) { this.fail([error instanceof Error ? error.message : String(error)]); } finally { this.busy = false; }
  }
  private fail(errors: readonly string[]): void {
    // The colors are of the terminal.
    const text = errors.join("\n").replace(/\u001b\[[0-9;]*m/g, "");
    this.say(text);
    this.failed = true;
    this.wire.tell(text, true);
  }

  // Compiles the whole program and opens it, where the last one was.
  private async begin(reason: string | undefined): Promise<void> {
    const start = performance.now(), stack = reason === undefined ? undefined : await this.route();
    if (reason !== undefined) {
      this.say(`compila tudo de novo: ${reason}`);
      this.wire.tell(`Compilando o app de novo: ${reason}`, false);
    }
    this.lacking = true;
    this.warming = undefined;
    this.next = undefined;
    const { shown, tracer, answer } = await this.watched(start, async () => {
      const shown = await this.describe(), tracer = this.kept?.trace(dirname(this.place.entry));
      this.program = shown;
      return { shown, tracer, answer: await this.compiler.start(this.channel, tracer?.bun, tracer?.env) };
    });
    if (answer.kind !== "ready") { this.fail(answer.kind === "errors" ? answer.errors : [answer.kind]); return; }
    this.lacking = false;
    this.failed = false;
    await this.put(stack, this.baseOf(tracer, answer.assembly), shown);
    this.say(`pronto em ${((performance.now() - start) / 1000).toFixed(1)} s; salve um arquivo de ${this.place.root}`);
  }
  private async put(stack: string | undefined, base: Base | undefined, shown: Shown | undefined): Promise<void> {
    this.kept?.forget();
    this.wire.renew(stack);
    this.restyled = false;
    this.pending = [];
    this.sent = undefined;
    await this.place.open(this.wire.port);
    if (shown !== undefined) this.kept?.opened(base, shown);
  }
  // Where the person is, to begin there again. An app that is closed says nothing.
  private route(): Promise<string | undefined> {
    if (!this.wire.connected) return Promise.resolve(undefined);
    return new Promise((done) => {
      const late = setTimeout(() => { this.routed = undefined; done(undefined); }, 500);
      this.routed = (stack) => { clearTimeout(late); this.routed = undefined; done(stack); };
      this.wire.askRoute();
    });
  }
  private heard(line: string): void {
    const space = line.indexOf(" "), what = space < 0 ? line : line.slice(0, space), rest = space < 0 ? "" : line.slice(space + 1);
    if (what === "open") this.meet();
    else if (what === "route") this.routed?.(rest);
    else if (what === "failed") void this.exclusive(() => this.begin(`o app nao carregou a mudanca ${rest.replace(" ", ": ")}`));
    else if (what === "done" && rest === this.sent) {
      // An app that opens later is given the same again, and that is no change of now.
      this.sent = undefined;
      this.say(`${rest.startsWith("sheet") ? "estilo" : "codigo"} na tela em ${Math.round(performance.now() - this.savedAt)} ms (${Math.round(performance.now() - this.sentAt)} ms no app)`);
    }
  }

  private async follow(): Promise<void> {
    const files = [...this.changed].filter((file) => file === this.place.entry || !this.isNoise(file));
    this.changed.clear();
    if (files.length === 0) return;
    if (this.lacking) return this.begin("a ultima versao nao pode ser trocada");
    const code = files.filter((file) => isCode(file) && existsSync(file)), before = this.program, seen = [...this.pending, ...this.kept?.read(files) ?? []];
    // Its pages, its stylesheets, its fonts and its drawings are in the program itself.
    if (code.length < files.length || code.includes(this.place.entry) || code.some((file) => !this.known.has(file))) {
      const now = await this.describe();
      this.program = now;
      if (now === undefined || before === undefined || now.program !== before.program) return this.begin("as paginas, as fontes ou os desenhos do app mudaram");
      if (now.css !== before.css) {
        this.sentAt = performance.now();
        this.sent = "sheet -";
        this.wire.changeSheet(now.css);
        this.restyled = true;
        this.kept?.took(seen.filter(([dep]) => !isCode(dep)), { css: now.css });
      }
      for (const file of code) this.known.add(file);
    }
    if (files.some((file) => this.isAsset(file))) return this.reopen();
    if (code.length === 0) { if (this.failed) this.calm(); return; }
    if (this.warming !== undefined) {
      this.say("o compilador ainda se prepara: a mudanca espera por ele");
      this.wire.tell("Preparando o compilador: a mudanca ja vem", false);
      await this.warming;
      if (this.lacking) return;
    }
    const answer = await this.compiler.change(code);
    if (answer.kind === "errors") { this.pending = seen; this.fail(answer.errors); }
    else if (answer.kind === "restart") await this.begin(answer.reason);
    else {
      this.calm();
      this.pending = [];
      if (this.next !== undefined) await this.openNext(this.next);
      if (answer.kind !== "patch") { this.kept?.took(seen, {}); return; }
      this.say(`mudanca ${answer.id}: compilada em ${answer.compiled} ms, ligada em ${answer.linked} ms`);
      this.sentAt = performance.now();
      this.sent = `patch ${answer.id}`;
      const patch = readFileSync(answer.library);
      this.wire.patch(answer.id, patch);
      this.kept?.took(seen, { patch });
      rmSync(answer.library, { force: true });
    }
  }
  private calm(): void { this.failed = false; this.wire.tell("", false); }
  // A change is made for the program that the compiler knows.
  private async openNext(next: Base | "unknown"): Promise<void> {
    this.next = undefined;
    const stack = await this.route(), css = this.restyled ? this.program?.css : undefined;
    this.say("a primeira mudanca depois de abrir: o app abre de novo, com todas dentro dele");
    await this.put(stack, next === "unknown" ? undefined : next, this.program);
    if (css === undefined) return;
    this.wire.changeSheet(css);
    this.restyled = true;
    this.kept?.took([], { css });
  }
  // The same program with other pictures: it takes its changes again when it is back.
  private async reopen(): Promise<void> {
    await this.warming;
    if (this.next !== undefined) return this.openNext(this.next);
    const stack = await this.route();
    this.say("as imagens mudaram: o app abre de novo");
    this.wire.leave(stack);
    await this.place.open(this.wire.port);
    this.kept?.putAgain();
  }
  private readonly known = new Set<string>();
  private isAsset(file: string): boolean { return relative(this.place.root, file).split(sep).includes("assets") && !isCode(file) && !file.endsWith(".svg"); }
  private isNoise(file: string): boolean { return !isCode(file) && !file.endsWith(".css") && !file.endsWith(".svg") && !this.isAsset(file); }
}
