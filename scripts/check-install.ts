// `bun run check:install [--app] [--keep]`: what a person who installs ts-native gets. Every package of `packages/` is packed as it would be
// published, the CLI is installed from the packs in a folder out of the repository, and the projects it creates install, pass `tsc` and run.
// Only that finds a file left out of a pack, or a path that is only right inside this repository. `--app` also builds the app, which takes a minute.
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { scratchFolder } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const PACKAGES = resolve(import.meta.dir, "../packages");
const place = realpathSync(scratchFolder("ts-native-install")), packs = join(place, "packs"), tool = join(place, "tool");
const app = process.argv.includes("--app"), keep = process.argv.includes("--keep");

function run(what: string, args: string[], cwd: string): string {
  const { exitCode, stdout, stderr } = Bun.spawnSync(args, { cwd, stdout: "pipe", stderr: "pipe" });
  if (exitCode !== 0) throw new Error(`${what} (${exitCode}) in ${cwd}\n${stdout}${stderr}`);
  console.log(`ok  ${what}`);
  return stdout.toString();
}

interface Manifest { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; overrides?: Record<string, string> }
// There is no registry yet: each package of the family, asked for by anyone, is its pack.
function install(what: string, folder: string, files: Record<string, string>): void {
  const path = join(folder, "package.json"), manifest: Manifest = JSON.parse(readFileSync(path, "utf8"));
  const fromPacks = (wanted: Record<string, string> = {}): Record<string, string> =>
    Object.fromEntries(Object.entries(wanted).map(([name, version]) => [name, files[name] ?? version]));
  writeFileSync(path, JSON.stringify({ ...manifest, dependencies: fromPacks(manifest.dependencies), devDependencies: fromPacks(manifest.devDependencies), overrides: files }, null, 2));
  run(what, [process.execPath, "install"], folder);
}

try {
  for (const folder of [packs, tool]) mkdirSync(folder);
  const files: Record<string, string> = {};
  for (const name of readdirSync(PACKAGES)) {
    const about = Bun.file(join(PACKAGES, name, "package.json"));
    if (!(await about.exists())) continue;
    const before = new Set(readdirSync(packs));
    const packed = Bun.spawnSync([process.execPath, "pm", "pack", "--destination", packs, "--quiet"], { cwd: join(PACKAGES, name), stdout: "pipe", stderr: "pipe" });
    const made = readdirSync(packs).find((file) => !before.has(file));
    if (packed.exitCode !== 0 || made === undefined) throw new Error(`pack ${name}\n${packed.stderr}`);
    files[((await about.json()) as { name: string }).name] = `file:${join(packs, basename(made))}`;
  }
  console.log(`ok  ${Object.keys(files).length} packages packed`);

  writeFileSync(join(tool, "package.json"), JSON.stringify({ name: "tool", private: true, dependencies: { "@meedwire/ts-native": "*" } }));
  install("install the CLI", tool, files);
  const cli = join(tool, "node_modules/.bin/ts-native");
  for (const [name, template] of [["program", "lib"], ["screen", "app"]] as const) {
    run(`init --template ${template}`, [cli, "init", name, "--template", template, "--no-install"], place);
    const project = join(place, name);
    install(`install ${name}`, project, files);
    run(`tsc ${name}`, [process.execPath, "x", "tsc", "--noEmit", "-p", "."], project);
  }
  if (!run("run program", [process.execPath, "run", "start"], join(place, "program")).includes("fibonacci(10) = 55")) throw new Error("the program did not say what it should");
  if (app) run("build screen", [process.execPath, "run", "build"], join(place, "screen"));
} finally {
  if (keep) console.log(place);
  else rmSync(place, { recursive: true, force: true });
}
