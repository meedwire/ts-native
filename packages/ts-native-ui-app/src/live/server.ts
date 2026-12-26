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
import { fileOf } from "../packages.ts";
import { describeProgram, type AppProgram } from "../program.ts";
import type { VirtualModuleContext } from "../index.ts";

const ANSWER = "@live ", COMPILER = fileOf("@meedwire/ts-native-compiler", "src/cli.ts");
// A program that saves writes more than once.
const SETTLE = 12;

type Answer =
  | { readonly kind: "ready" | "same" }
  | { readonly kind: "patch"; readonly id: number; readonly library: string; readonly compiled: number; readonly linked: number }
  | { readonly kind: "errors"; readonly errors: readonly string[] }
  | { readonly kind: "restart"; readonly reason: string };

export interface LivePlace {
  // Of the app: its `.tsx`, and the folder whose files may change.
  readonly entry: string;
  readonly root: string;
  // What the compiler is told besides the entry, up to `--live`.
  readonly compile: readonly string[];
  readonly platform: "darwin" | "android" | "windows";
  readonly env?: Record<string, string>;
  // Puts the app that was compiled before the person, in the place of the one that is open.
  readonly open: (port: number) => void | Promise<void>;
  readonly say?: (line: string) => void;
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
  constructor(private readonly place: LivePlace) {}

  start(channel: string): Promise<Answer> {
    this.stop();
    const { entry, root, compile, env } = this.place;
    const started = spawn("bun", [COMPILER, "compile", entry, ...compile, `--live=${root}`], { cwd: dirname(entry), env: { ...process.env, ...env, NTSC_LIVE_CHANNEL: channel }, stdio: ["pipe", "pipe", "pipe"] });
    this.process = started;
    const errors: string[] = [];
    createInterface({ input: started.stderr }).on("line", (line) => { errors.push(line); });
    createInterface({ input: started.stdout }).on("line", (line) => {
      if (!line.startsWith(ANSWER)) return;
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
const isOfApp = (path: string): boolean => !path.split(sep).some((part) => part === "node_modules" || part === "dist" || part.startsWith("."));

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
  private readonly changed = new Set<string>();
  // The system tells late, and also of a file that was only read.
  private readonly versions = new Map<string, string>();
  private program: AppProgram | undefined;
  private watcher: FSWatcher | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy = false;
  // There is no program to change: the last one could not be made.
  private lacking = true;
  private savedAt = 0;
  private sentAt = 0;
  private routed: ((stack: string) => void) | undefined;
  private failed = false;

  constructor(private readonly place: LivePlace) {
    this.compiler = new LiveCompiler(place);
    this.say = place.say ?? ((line) => console.log(`[ts-native dev] ${line}`));
  }
  async start(): Promise<void> {
    await this.wire.listen();
    this.remember(this.place.root);
    this.watcher = watch(this.place.root, { recursive: true }, (_event, name) => { if (name !== null) this.saved(name.toString()); });
    await this.exclusive(() => this.begin(undefined));
  }
  close(): void {
    clearTimeout(this.timer);
    this.watcher?.close();
    this.compiler.stop();
    this.wire.close();
  }

  private describe(): AppProgram | undefined {
    const { entry, root, platform, env } = this.place, context: VirtualModuleContext = { entryPath: entry, compilerOptions: {}, projectRoot: root, artifactMode: "shared", platform, env: { ...process.env, ...env } };
    return describeProgram(context);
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
    this.program = this.describe();
    const answer = await this.compiler.start(this.wire.channel);
    if (answer.kind !== "ready") { this.fail(answer.kind === "errors" ? answer.errors : [answer.kind]); return; }
    this.lacking = false;
    this.failed = false;
    this.wire.renew(stack);
    await this.place.open(this.wire.port);
    this.say(`pronto em ${((performance.now() - start) / 1000).toFixed(1)} s; salve um arquivo de ${this.place.root}`);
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
    if (what === "route") this.routed?.(rest);
    else if (what === "failed") void this.exclusive(() => this.begin(`o app nao carregou a mudanca ${rest.replace(" ", ": ")}`));
    else if (what === "done" && /^(patch|sheet) /.test(rest)) this.say(`${rest.startsWith("sheet") ? "estilo" : "codigo"} na tela em ${Math.round(performance.now() - this.savedAt)} ms (${Math.round(performance.now() - this.sentAt)} ms no app)`);
  }

  private async follow(): Promise<void> {
    const files = [...this.changed].filter((file) => file === this.place.entry || !this.isNoise(file));
    this.changed.clear();
    if (files.length === 0) return;
    if (this.lacking) return this.begin("a ultima versao nao pode ser trocada");
    const code = files.filter((file) => isCode(file) && existsSync(file)), before = this.program;
    // Its pages, its stylesheets, its fonts and its drawings are in the program itself.
    if (code.length < files.length || code.includes(this.place.entry) || code.some((file) => !this.known.has(file))) {
      const now = this.describe();
      this.program = now;
      if (now === undefined || before === undefined || now.module.source !== before.module.source) return this.begin("as paginas, as fontes ou os desenhos do app mudaram");
      if (now.css !== before.css) { this.sentAt = performance.now(); this.wire.changeSheet(now.css); }
      for (const file of code) this.known.add(file);
    }
    if (files.some((file) => this.isAsset(file))) return this.reopen();
    if (code.length === 0) { if (this.failed) this.calm(); return; }
    const answer = await this.compiler.change(code);
    if (answer.kind === "errors") this.fail(answer.errors);
    else if (answer.kind === "restart") await this.begin(answer.reason);
    else {
      this.calm();
      if (answer.kind !== "patch") return;
      this.say(`mudanca ${answer.id}: compilada em ${answer.compiled} ms, ligada em ${answer.linked} ms`);
      this.sentAt = performance.now();
      this.wire.patch(answer.id, readFileSync(answer.library));
      rmSync(answer.library, { force: true });
    }
  }
  private calm(): void { this.failed = false; this.wire.tell("", false); }
  // The same program with other pictures: it takes its changes again when it is back.
  private async reopen(): Promise<void> {
    const stack = await this.route();
    this.say("as imagens mudaram: o app abre de novo");
    this.wire.leave(stack);
    await this.place.open(this.wire.port);
  }
  private readonly known = new Set<string>();
  private isAsset(file: string): boolean { return relative(this.place.root, file).split(sep).includes("assets") && !isCode(file) && !file.endsWith(".svg"); }
  private isNoise(file: string): boolean { return !isCode(file) && !file.endsWith(".css") && !file.endsWith(".svg") && !this.isAsset(file); }
}
