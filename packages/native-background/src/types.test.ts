import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileToAssembly } from "@meedwire/ts-native-compiler";
import ts from "typescript";

/** Each line that ends in `// bad` is refused in every system, one in `// bad ios` only there, and no other line is. */
const PROGRAM = `import { background, BackgroundService, registerBackground, type ServiceRun } from "@meedwire/native-background";
class Printer extends BackgroundService { static readonly kind = "connected-device"; static readonly notification = { title: "Printer" }; async start({ signal }: ServiceRun) { signal.throwIfAborted(); } }
class Kindless extends BackgroundService { static readonly notification = { title: "Printer" }; async start() {} }
class Film extends BackgroundService { static readonly kind = "camera"; static readonly notification = { title: "Filming" }; async start() {} }
registerBackground("printer", Printer);
registerBackground("kindless", Kindless); // bad
registerBackground("film", Film); // bad ios
void background.start(Printer);
void background.start(Film); // bad ios
void background.unregister(Printer);
self.addEventListener("sync", (event) => { event.waitUntil(send(event.tag, event.lastChance)); });
self.addEventListener("periodicsync", (event: PeriodicSyncEvent) => { event.waitUntil(send(event.tag, event.lastChance)); }); // bad
self.addEventListener("fetch", () => {}); // bad
self.addEventListener("install", (event) => { event.waitUntil(self.skipWaiting()); });
async function send(tag: string, last: boolean): Promise<void> { if (last) throw new Error(tag); }
async function page(): Promise<void> {
  const { sync, periodicSync } = await navigator.serviceWorker.ready;
  await sync.register("send");
  await sync.register("send", { orderId: "42" }); // bad
  await periodicSync.register("refresh", { minInterval: 900_000 });
  await periodicSync.register("refresh", { minInterval: "hour" }); // bad
  const tags: string[] = [...await sync.getTags(), ...await periodicSync.getTags()];
  await periodicSync.unregister(tags[0] ?? "");
  await navigator.serviceWorker.register(new URL("./other.ts", import.meta.url), { type: "module" });
  await navigator.serviceWorker.register("/sw.js"); // bad
}
void page();
interface State { phase: string }
const channel = new BroadcastChannel<State>("chat");
channel.onmessage = ({ data }) => { channel.postMessage({ phase: data.phase }); };
channel.addEventListener("message", ({ data }) => { data.phase.trim(); });
channel.postMessage({ phase: 1 }); // bad
const plain: BroadcastChannel = new BroadcastChannel("chat");
plain.onmessage = (event) => { const data: unknown = event.data; if (data === "end") plain.close(); };
plain.postMessage({ phase: 1 });
void navigator.locks.request("session", { ifAvailable: true }, (lock) => lock?.name);
void navigator.locks.request("session", async (lock) => { lock.name.trim(); });
void navigator.locks.request("session", { steal: true }, () => {}); // bad
`;
// In the package, so that it is found by its name, and gives its names of the web to who depends on it.
const folder = mkdtempSync(join(import.meta.dir, "../.types-")), file = join(folder, "page.ts");
afterAll(() => rmSync(folder, { recursive: true, force: true }));

test("the names of the web take what they take there, and a service says its kind, which iOS may not have", () => {
  writeFileSync(join(folder, "package.json"), '{ "dependencies": { "@meedwire/native-background": "*" } }');
  writeFileSync(join(folder, "other.ts"), "export {};\n");
  writeFileSync(file, PROGRAM);
  const lines = PROGRAM.split("\n"), marked = (...ends: readonly string[]): number[] => lines.flatMap((line, at) => ends.some((end) => line.endsWith(end)) ? [at + 1] : []);
  const refused = (target: Parameters<typeof compileToAssembly>[0]): { lines: number[]; text: string } => {
    const errors = compileToAssembly(target).diagnostics.filter((one) => one.severity === "error");
    return { lines: [...new Set(errors.map((one) => Number(/:(\d+):\d+/.exec(one.formatted ?? one.message)?.[1])))].sort((a, b) => a - b), text: errors.map((one) => one.message).join("\n") };
  };
  expect(refused({ entry: file, diagnosticsOnly: true, platform: "darwin", arch: "arm64" }).lines).toEqual(marked("// bad"));
  const phone = refused({ entry: file, diagnosticsOnly: true, platform: "ios", arch: "arm64", artifactMode: "shared", iosDeploymentTarget: "15.1" });
  expect(phone.lines).toEqual(marked("// bad", "// bad ios"));
  expect(phone.text).toContain("iOS takes the camera from an app that leaves the front");
}, 120_000);

test("an editor with `native-background/globals` refuses the same lines, and no other with the libraries of the browser", () => {
  const web = join(folder, "web.ts"), lines = PROGRAM.slice(PROGRAM.indexOf("self.")).split("\n"), bad = lines.flatMap((line, at) => line.endsWith("// bad") ? [at + 1] : []);
  writeFileSync(web, "export {}; declare const self: ServiceWorkerGlobalScope; " + lines.join("\n"));
  const refused = (lib: string[], source = web): number[] => {
    const files = [join(import.meta.dir, "../../ts-native-types/index.d.ts"), join(import.meta.dir, "../globals.d.ts"), source];
    const program = ts.createProgram(files, { lib, types: [], strict: true, noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.Preserve });
    return [...new Set(ts.getPreEmitDiagnostics(program).map((one) => (one.file?.getLineAndCharacterOfPosition(one.start ?? 0).line ?? -1) + 1))].sort((a, b) => a - b);
  };
  expect(refused(["lib.esnext.d.ts"])).toEqual(bad);
  // The browser takes more: a script by its address, and `fetch`. Its `BroadcastChannel` does not say what it carries.
  const browser = join(folder, "browser.ts");
  writeFileSync(browser, "export {}; declare const self: ServiceWorkerGlobalScope; " + lines.map((line) => /\bchannel\b/.test(line) ? "" : line).join("\n"));
  expect(refused(["lib.esnext.d.ts", "lib.dom.d.ts", "lib.webworker.d.ts"], browser).every((line) => bad.includes(line))).toBe(true);
}, 60_000);
