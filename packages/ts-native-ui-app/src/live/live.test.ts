// An app of macOS from the first compilation to the last change, with no window: `main.swift --shot` draws it and does what a person does.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { cacheEntries } from "@meedwire/ts-native-compiler/cache";
import { macPlace, putMacApp, type AppBuild } from "../hosts.ts";
import { LiveServer } from "./server.ts";

const HOME = `import "native:string";
import { console } from "native:console";
import { push, signal, type UINode, type UIPointerEvent } from "@meedwire/ts-native-ui";
import { label, type Label } from "../label.ts";
const taps = signal(0);
const typed = signal("");
const shown: Label = label("home");
function tap(): void { taps.set(taps.get() + 1); }
function type(event: UIPointerEvent): void { typed.set(event.value ?? ""); }
function go(): void { push("/second"); }
export default function Home(): UINode {
  console.log("draws", "Um", shown.text, taps.get(), typed.get());
  return (
    <main className="page">
      <div className="tap" onClick={tap}>tap</div>
      <input className="field" onInput={type} />
      <div className="go" onClick={go}>go</div>
    </main>
  );
}
`;
const SECOND = `import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
export default function Second(): UINode {
  console.log("draws second");
  return <main className="page"><h1>second</h1></main>;
}
`;
const LABEL = `export interface Label { text: string }
export function label(text: string): Label { return { text }; }
`;
const CSS = `.page { position: relative; width: 400px; height: 300px; background-color: #ffffff; }
.tap { position: absolute; left: 0; top: 0; width: 100px; height: 40px; }
.field { position: absolute; left: 0; top: 50px; width: 200px; height: 40px; }
.go { position: absolute; left: 0; top: 100px; width: 100px; height: 40px; }
`;

const runs = process.platform === "darwin" && process.arch === "arm64";
// In this package, from where the app finds the ones that it imports.
const PACKAGE = join(import.meta.dir, "../..");
function isAlive(pid: number): boolean { try { process.kill(pid, 0); return true; } catch { return false; } }
// The name has who made it: what a run that was killed could not take away goes in the next one.
for (const left of readdirSync(PACKAGE)) {
  const pid = /^live-test-(\d+)-/.exec(left)?.[1];
  if (pid !== undefined && !isAlive(Number(pid))) rmSync(join(PACKAGE, left), { recursive: true, force: true });
}
const root = runs ? mkdtempSync(join(PACKAGE, `live-test-${process.pid}-`)) : "";
const app: AppBuild = { entry: join(root, "ui.tsx"), out: join(root, "dist"), name: "Live test", id: "dev.ntui.livetest", opt: "O0" };
const home = join(root, "app/index.tsx"), second = join(root, "app/second.tsx"), css = join(root, "app.css"), picture = join(root, "dist/end.png");
const lines: string[] = [], waiting: { is: (line: string) => boolean; done: (line: string) => void; failed: () => void }[] = [];
let server: LiveServer, running: ReturnType<typeof spawn> | undefined, steps: string[] = [], opened = 0;

// The line of the terminal that says how far a compilation is, each time it was written.
const drawn: string[] = [], terminal = { isTTY: true, columns: 120, write: (text: string): void => { drawn.push(text); } };
const percents = (from: number): number[] => drawn.slice(from).flatMap((text) => { const [, percent] = / · (\d+)%/.exec(text) ?? []; return percent === undefined ? [] : [Number(percent)]; });
const ERASE = "\r\u001b[K";

function came(line: string): void {
  lines.push(line);
  if (line.includes("Compilation failed")) for (const one of waiting.splice(0)) one.failed();
  for (const one of waiting.splice(0)) if (one.is(line)) one.done(line); else waiting.push(one);
}
// The next line that is so: ask before what brings it.
const line = (is: RegExp): Promise<string> => new Promise((done, failed) => {
  const none = (): void => failed(new Error(`no ${is} in:\n${lines.join("\n")}`)), late = setTimeout(none, 580_000);
  waiting.push({ is: (text) => is.test(text), done: (text) => { clearTimeout(late); done(text); }, failed: none });
});
function edit(file: string, from: string, to: string): void {
  const text = readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error(`${file} does not have ${from}`);
  writeFileSync(file, text.replace(from, to));
}
function open(bundle = putMacApp(app)): void {
  opened += 1;
  running = spawn(join(bundle, "Contents/MacOS/app"), ["--shot", picture, "400", "300", "1", ...steps], { cwd: dirname(app.out), stdio: ["ignore", "pipe", "inherit"] });
  createInterface({ input: running.stdout! }).on("line", came);
}
const ended = (): Promise<void> => new Promise((done) => { if (running?.exitCode !== null) done(); else running.on("close", () => done()); });
// The color of the pixel, as "r,g,b".
function pixel(x: number, y: number): string {
  const bitmap = join(root, "dist/end.bmp");
  spawnSync("sips", ["-s", "format", "bmp", picture, "--out", bitmap]);
  const bytes = readFileSync(bitmap), height = bytes.readInt32LE(22), size = bytes.readUInt16LE(28) / 8, row = Math.ceil((bytes.readInt32LE(18) * size) / 4) * 4;
  const at = bytes.readUInt32LE(10) + (height < 0 ? y : height - 1 - y) * row + x * size;
  return `${bytes[at + 2]},${bytes[at + 1]},${bytes[at]}`;
}

beforeAll(async () => {
  if (!runs) return;
  mkdirSync(join(root, "app"), { recursive: true });
  const about = JSON.stringify({ name: "live-test", private: true, dependencies: { "@meedwire/ts-native-ui": "workspace:*", "@meedwire/ts-native-ui-app": "workspace:*" } });
  for (const [file, text] of [[join(root, "package.json"), about], [join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { jsx: "react-jsx", jsxImportSource: "@meedwire/ts-native-ui" } })], [app.entry, 'import "./app.css";\nimport "@meedwire/ts-native-ui";\n'], [css, CSS], [home, HOME], [join(root, "app/second.tsx"), SECOND], [join(root, "label.ts"), LABEL]] as const) writeFileSync(file, text);
  mkdirSync(app.out, { recursive: true });
  // Long enough between the steps for a computer that does other things.
  steps = ["click 20 20", "click 20 20", "click 20 70", "type ab", "wait 25000", "type c", "click 20 20", "wait 45000"];
  server = new LiveServer({ ...macPlace(app, root, open), say: came, terminal });
}, 10_000);
function clean(): void {
  if (!runs) return;
  server?.close();
  running?.kill();
  rmSync(root, { recursive: true, force: true });
}
afterAll(clean);
for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) process.once(signal, () => { clean(); process.exit(code); });

test.skipIf(!runs)("code, style and mistakes get to an app that goes on running", async () => {
  const typed = line(/^draws Um home 2 ab$/);
  await server.start();
  await typed;
  expect(drawn.some((text) => /^\r\u001b\[K\[ts-native dev\] gerando o código · \d+ de \d+ funções · \d+ s$/.test(text))).toBe(true);
  expect(drawn.at(-1)).toBe(ERASE);
  const compiled = drawn.length;
  const process = running?.pid, changed = line(/^draws Dois home 2 ab$/), after = line(/^draws Dois home 3 abc$/);
  edit(home, '"Um"', '"Dois"');
  // What the person did is there, and the field goes on from where it was.
  await changed;
  await after;

  const handler = line(/^codigo na tela/);
  edit(home, "taps.get() + 1", "taps.get() + 10");
  await handler;
  const styled = line(/^estilo na tela/);
  edit(css, "#ffffff", "#00ff00");
  await styled;
  const mistake = line(/TS2345/);
  edit(home, "taps.get() + 10", '"ten"');
  await mistake;
  expect(running?.pid).toBe(process);
  expect(running?.exitCode).toBe(null);
  expect(opened).toBe(1);
  // What is quick has no line.
  expect(drawn.length).toBe(compiled);

  await ended();
  expect(pixel(390, 10)).toBe("0,255,0");
  // The mistake is on the screen, over the page.
  expect(pixel(395, 297)).toBe("143,29,29");
}, 600_000);

test.skipIf(!runs)("a change that does not fit in the app that runs opens another, where the person was", async () => {
  steps = ["click 20 120", "wait 60000"];
  const second = line(/^draws second$/), heard = lines.length, compiled = drawn.length;
  open();
  await second;
  const before = running, reason = line(/^compila tudo de novo/), again = line(/^draws second$/);
  steps = ["wait 60000"];
  edit(home, '"ten"', "taps.get() + 10");
  writeFileSync(join(root, "label.ts"), LABEL.replace("text: string }", "text: string; more: number }").replace("{ text }", "{ text, more: 1 }"));
  await reason;
  await again;
  // The last time of this app tells how much is left.
  const counted = percents(compiled);
  expect(counted.length).toBeGreaterThan(5);
  expect(counted).toEqual([...counted].sort((a, b) => a - b));
  expect(counted.at(-1)).toBeLessThan(100);
  expect(drawn.at(-1)).toBe(ERASE);
  expect(running).not.toBe(before);
  expect(before?.exitCode ?? before?.signalCode).not.toBe(null);
  // It has the style that the other app was given, and that is not said to be a change of now.
  expect(lines.slice(heard).filter((one) => one.startsWith("estilo na tela"))).toEqual([]);
}, 600_000);

test.skipIf(!runs)("the next `dev` opens the same app at once, and its first change opens the one that has them all", async () => {
  // A change that stays: the text of the page.
  const changed = line(/^draws second time$/);
  edit(second, '"draws second"', '"draws second time"');
  await changed;
  server.close();
  running?.kill();
  await ended();

  steps = ["click 20 120", "wait 120000"];
  const heard = lines.length, again = line(/^draws second time$/), ready = line(/^compilador pronto/);
  server = new LiveServer({ ...macPlace(app, root, open), say: came, terminal });
  await server.start();
  await again;
  expect(lines.slice(heard).some((one) => one.startsWith("pronto em"))).toBe(false);
  await ready;
  const count = opened, last = line(/^draws second at last$/);
  steps = ["wait 60000"];
  edit(second, '"draws second time"', '"draws second at last"');
  await last;
  expect(opened).toBe(count + 1);
  expect(lines.slice(heard).some((one) => one.startsWith("compila tudo de novo"))).toBe(false);
}, 600_000);

test.skipIf(!runs)("another app that exports the same takes the program of the window that is made", () => {
  const programs = (): string[] => cacheEntries().filter(({ kind }) => kind === "mac-host").map(({ name }) => name).sort(), before = programs();
  const other: AppBuild = { ...app, out: join(root, "dist-other"), name: "Other", id: "dev.ntui.other" };
  for (const part of ["app.dylib", "NativeApp.swiftmodule", "NativeApp.build"]) cpSync(join(app.out, part), join(other.out, part), { recursive: true });
  const bundle = putMacApp(other);
  expect(programs()).toEqual(before);
  expect(spawnSync("codesign", ["--verify", "--deep", bundle]).status).toBe(0);
}, 60_000);
