#!/usr/bin/env bun
/**
 * The apps against Chrome. Each screen of the `screens.json` of an app (`examples/`, `fixtures/screens/`) is driven on the engine as a person would; after every step
 * the elements that are on the page are built in Chrome with the same stylesheets, and the two are compared: the box of every element,
 * and the mean color of each 16 px tile of the window (the engine's by the software model of the GPU program, with the real glyphs).
 *
 *   bun run scripts/ui-chrome.ts [example[/screen]…] [--png=dir] [--gpu] [--verbose] [--update]
 *
 * --png     keeps the pictures of the two
 * --gpu     draws the same quads on the GPU of this Mac too, and asks for the same picture
 * --update  writes what is apart now to `scripts/ui-chrome.known.json`: only more than that fails
 *
 * screens.json: `entry` (the file the app is compiled from), `viewport`, and `screens`: `name`, `route`, `viewport`, `steps`. Without
 * `screens`, one for each route with a fixed address. `levels` and `tiles` ask for a closer picture than the usual 36 levels in all but 5
 * tiles, `density` for a screen with that many device px in one, `focus` asks that no tile is that many levels from Chrome's px by px (letters that
 * are out of focus have the same mean), `chromeGpu` for a Chrome that draws with the GPU, and `gpuLevels` says how far --gpu may be from the software (3). A step is one of
 *   {"tap": "#id"} {"tapText": "words"} {"tapAt": ["#id", dx, dy]} {"type": ["#id", "text"]} {"scroll": ["#id", dy]} {"see": "words"} {"no": "words"}
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { scratchFolder } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { appFolder, appFolders } from "./lib/app-folder.ts";
import { routesOf } from "./lib/example-routes.ts";
import { chromeFile, openTab, startChrome, writePng, type Picture } from "./lib/chrome.ts";

export type Step = { tap: string } | { tapText: string } | { tapAt: [string, number, number] } | { type: [string, string] } | { scroll: [string, number] } | { see: string } | { no: string };
export interface ScreenToSee { name: string; route?: string; viewport?: { width: number; height: number }; steps: Step[] }
export interface Screens { entry: string; viewport: { width: number; height: number }; density?: number; focus?: number; levels?: number; tiles?: number; chromeGpu?: boolean; gpuLevels?: number; screens?: ScreenToSee[] }
// What is apart in one step.
// LATE: how many more pictures it took until Chrome had painted all of the page.
interface Apart { step: string; boxes: string[]; tiles: string[]; allowed: number; gpu: string; wrong: string; late: number }

const ROOT = resolve(import.meta.dir, ".."), KNOWN = resolve(ROOT, "scripts/ui-chrome.known.json");
const PRELOAD = resolve(ROOT, "scripts/dev/bun-engine-preload.ts");
// In px; in levels of 255; in tiles.
const NEAR = 0.25, TILE = 16, APART = 36, ALLOWED = 5, MORE_PICTURES = 4, PAINT_MS = 250, SCREEN_MS = 75_000;
const option = (name: string): string => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? "", flag = (name: string): boolean => process.argv.includes(`--${name}`);

function screensOf(example: string): Screens { return JSON.parse(readFileSync(resolve(appFolder(example), "screens.json"), "utf8")) as Screens; }
function namesOf(example: string): string[] {
  const about = screensOf(example);
  if (about.screens !== undefined) return about.screens.map((screen) => screen.name);
  return routesOf(resolve(appFolder(example), about.entry)).map((route) => route.routePath).filter((path) => !path.includes(":") && !path.includes("["));
}

// One screen, in a process of its own: the state of an app is in its modules.
async function seeOne(example: string, name: string, address: string): Promise<Apart[]> {
  const about = screensOf(example), dir = appFolder(example), out: Apart[] = [];
  const screen: ScreenToSee = about.screens?.find((one) => one.name === name) ?? { name, route: name, steps: [] };
  const { width, height } = screen.viewport ?? about.viewport, density = about.density ?? 1, { ExamplePage } = await import("./lib/example-page.ts");
  const tab = await openTab(address), page = await ExamplePage.open(resolve(dir, about.entry), width, height, screen.route, density, true, await tab.value<string>("navigator.language"));
  const file = resolve(scratchFolder("page"), `${example}-${name.replace(/\W+/g, "-")}.html`);
  writeFileSync(file, page.chromeDocument());
  await tab.show(file, width, height, density);
  for (const [i, step] of [undefined, ...screen.steps].entries()) {
    const said = step === undefined ? "start" : JSON.stringify(step), apart: Apart = { step: `${i} ${said}`, boxes: [], tiles: [], allowed: about.tiles ?? ALLOWED, gpu: "", wrong: "", late: 0 };
    try { if (step !== undefined) page.act(step); } catch (error) { apart.wrong = error instanceof Error ? error.message : String(error); }
    if (apart.wrong !== "" || step !== undefined && ("see" in step || "no" in step)) { if (apart.wrong !== "") out.push(apart); continue; }
    const mine = page.boxes(), theirs = await tab.value<number[][]>(`page(${JSON.stringify(page.picture())})`);
    for (const [at, box] of mine.entries()) {
      const want = theirs[at], got = [box.x, box.y, box.width, box.height];
      if (want === undefined || got.some((v, k) => Math.abs(v - want[k]!) > NEAR)) apart.boxes.push(`${box.name} ${got.map(short).join(",")} for ${want?.map(short).join(",") ?? "nothing"}`);
    }
    const drawn: Picture = page.drawn(), levels = about.levels ?? APART;
    let wanted = await tab.picture();
    apart.tiles = tilesApart(drawn, wanted, levels, about.focus);
    // On a busy machine Chrome may give a picture before all of it is painted. Only its picture is taken again: the
    // engine's stays, so what the engine draws wrong is as wrong in the last one.
    while (apart.tiles.length > apart.allowed && apart.late < MORE_PICTURES) {
      await Bun.sleep(PAINT_MS);
      wanted = await tab.picture();
      apart.tiles = tilesApart(drawn, wanted, levels, about.focus);
      apart.late += 1;
    }
    if (flag("gpu")) apart.gpu = page.onGpu(drawn, option("gpu-tool"), file, about.gpuLevels);
    const kept = option("png");
    if (kept !== "") {
      mkdirSync(resolve(ROOT, kept), { recursive: true });
      const base = resolve(ROOT, kept, `${example}-${name.replace(/\W+/g, "-")}-${i}`);
      writeFileSync(`${base}.engine.png`, writePng(drawn));
      writeFileSync(`${base}.chrome.png`, writePng(wanted));
    }
    if (apart.boxes.length > 0 || apart.tiles.length > apart.allowed || apart.gpu !== "" || apart.late > 0) out.push(apart);
  }
  await tab.close();
  return out;
}
const short = (v: number): string => String(Math.round(v * 10) / 10);

function tilesApart(a: Picture, b: Picture, levels: number, focus = Infinity): string[] {
  const out: string[] = [];
  for (let ty = 0; ty < a.height; ty += TILE) for (let tx = 0; tx < a.width; tx += TILE) {
    const sum = [0, 0, 0], far = [0, 0, 0], right = Math.min(tx + TILE, a.width), bottom = Math.min(ty + TILE, a.height);
    for (let y = ty; y < bottom; y++) for (let x = tx; x < right; x++) for (let k = 0; k < 3; k++) {
      const by = a.data[(y * a.width + x) * 4 + k]! - b.data[(y * a.width + x) * 4 + k]!;
      sum[k]! += by;
      far[k]! += Math.abs(by);
    }
    const many = (right - tx) * (bottom - ty);
    if (sum.some((v) => Math.abs(v) / many > levels) || far.some((v) => v / many > focus)) out.push(`${tx},${ty}`);
  }
  return out;
}

if (option("one") !== "") {
  const [example, name] = option("one").split("::") as [string, string];
  console.log(`UI_CHROME ${JSON.stringify(await seeOne(example, name, option("chrome")))}`);
  process.exit(0);
}

const started = performance.now(), asked = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (chromeFile() === undefined) { console.log("ui-chrome SKIPPED: no Chrome here"); process.exit(0); }
const gpuTool = flag("gpu") ? resolve(scratchFolder("quads"), "quad-page") : "";
if (gpuTool !== "") {
  const built = spawnSync("bun", ["run", "cli.ts", "compile", "packages/ts-native-ui-gpu/tools/quad-page.ts", "-o", gpuTool, "--platform=darwin", "--format=macho"], { cwd: ROOT, encoding: "utf8" });
  if (built.status !== 0) throw new Error(built.stderr + built.stdout);
}
const jobs: { example: string; name: string }[] = [];
for (const [example, folder] of appFolders()) {
  if (!existsSync(resolve(folder, "screens.json")) || (asked.length > 0 && !asked.some((a) => a.split("/")[0] === example))) continue;
  for (const name of namesOf(example)) if (asked.length === 0 || asked.includes(example) || asked.includes(`${example}/${name}`)) jobs.push({ example, name });
}
const wantsGpu = (example: string): boolean => screensOf(example).chromeGpu === true;
const chrome = jobs.some((job) => !wantsGpu(job.example)) ? await startChrome() : undefined, withGpu = jobs.some((job) => wantsGpu(job.example)) ? await startChrome(true) : undefined;
const known = (existsSync(KNOWN) ? JSON.parse(readFileSync(KNOWN, "utf8")) : {}) as Record<string, { boxes: number; tiles: number }>, now: typeof known = {};
let next = 0, failed = 0, better = 0, late = 0, again = 0;
// What the process of a screen says; undefined when it did not end in time.
async function seeApart(args: string[]): Promise<string | undefined> {
  const child = spawn("bun", args, { cwd: ROOT, timeout: SCREEN_MS });
  let said = "";
  child.stdout.on("data", (part: Buffer) => { said += part.toString(); });
  child.stderr.on("data", (part: Buffer) => { said += part.toString(); });
  await new Promise((done) => child.on("close", done));
  return child.killed ? undefined : said;
}
async function work(): Promise<void> {
  for (let job = jobs[next++]; job !== undefined; job = jobs[next++]) {
    const args = ["--preload", PRELOAD, import.meta.path, `--one=${job.example}::${job.name}`, `--chrome=${(wantsGpu(job.example) ? withGpu : chrome)!.address}`, `--gpu-tool=${gpuTool}`, ...process.argv.slice(2).filter((a) => a.startsWith("--png=") || a === "--gpu")];
    const where = `${job.example}/${job.name}`;
    let said = await seeApart(args);
    // Chrome may never answer a tab: the screen is seen again in a new one, once, and the end says how many were.
    if (said === undefined) { again += 1; console.log(`again ${where}: Chrome did not answer in ${SCREEN_MS / 1000} s`); said = await seeApart(args) ?? "error: Chrome did not answer, twice"; }
    const line = said.split("\n").find((one) => one.startsWith("UI_CHROME "));
    if (line === undefined) { failed += 1; console.log(`FAIL ${where}: ${said.trim().split("\n").filter((one) => /rror/.test(one)).slice(0, 3).join(" | ").slice(0, 400) || said.slice(-300)}`); continue; }
    let bad = false;
    for (const apart of JSON.parse(line.slice(10)) as Apart[]) {
      if (apart.late > 0 && apart.wrong === "" && apart.gpu === "" && apart.boxes.length === 0 && apart.tiles.length <= apart.allowed) {
        late += 1;
        console.log(`late  ${where} ${apart.step}: the same after ${apart.late} more pictures of Chrome`);
        continue;
      }
      const key = `${where} ${apart.step}`, was = known[key] ?? { boxes: 0, tiles: apart.allowed }, more = apart.wrong !== "" || apart.gpu !== "" || apart.boxes.length > was.boxes || apart.tiles.length > was.tiles;
      if (apart.wrong === "") now[key] = { boxes: apart.boxes.length, tiles: Math.max(apart.allowed, apart.tiles.length) };
      if (more) bad = true;
      if (more || flag("verbose")) {
        console.log(`${more ? "FAIL" : "known"} ${key}: ${apart.wrong}${apart.boxes.length} boxes, ${apart.tiles.length} tiles ${apart.gpu}`);
        for (const box of apart.boxes.slice(0, flag("verbose") ? 40 : 4)) console.log(`       ${box}`);
        if (apart.tiles.length > apart.allowed) console.log(`       tiles ${apart.tiles.slice(0, 12).join(" ")}`);
      }
    }
    if (bad) failed += 1;
  }
}
await Promise.all([work(), work(), work(), work()]);
chrome?.stop();
withGpu?.stop();
const looked = (key: string): boolean => jobs.some((job) => key.startsWith(`${job.example}/${job.name} `));
if (flag("update")) {
  for (const key of Object.keys(known)) if (!looked(key)) now[key] = known[key]!;
  writeFileSync(KNOWN, `${JSON.stringify(Object.fromEntries(Object.entries(now).sort(([a], [b]) => (a < b ? -1 : 1))), null, 1)}\n`);
} else for (const [key, was] of Object.entries(known)) if (looked(key) && (now[key]?.boxes ?? 0) < was.boxes) { better += 1; console.log(`better ${key}: write it with --update`); }
console.log(`ui-chrome ${failed > 0 ? "FAILED" : "OK"}: ${jobs.length} screens, ${failed} apart, ${Object.keys(now).length} steps with known differences, ${better} better, ${late} painted late, ${again} seen again, ${((performance.now() - started) / 1000).toFixed(1)} s`);
process.exitCode = failed > 0 && !flag("update") ? 1 : 0;
