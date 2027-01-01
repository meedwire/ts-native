// `bun run check:install [--app] [--keep]`: what a person who installs ts-native gets. Every package of `packages/` is packed as it would be
// published, the CLI is installed from the packs in a folder out of the repository, and the projects it creates install, pass `tsc` and run.
// Only that finds a file left out of a pack, or a path that is only right inside this repository. `--app` also builds the app, which takes a minute.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { scratchFolder } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";

const PACKAGES = resolve(import.meta.dir, "../packages");
const app = process.argv.includes("--app"), keep = process.argv.includes("--keep");
// A scratch folder goes with the program that made it.
const place = realpathSync(keep ? mkdtempSync(join(tmpdir(), "ts-native-install-")) : scratchFolder("ts-native-install")), packs = join(place, "packs"), tool = join(place, "tool");

async function run(what: string, args: string[], cwd: string, env: Record<string, string> = {}): Promise<string> {
  const child = Bun.spawn(args, { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
  const [out, errors, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code !== 0) throw new Error(`${what} (${code}) in ${cwd}\n${out}${errors}`);
  console.log(`ok  ${what}`);
  return out;
}

// The registry the installs ask: the packs of the family, as npm would have them, and the rest from npm. An alias (`npm:<name>`) and a package that
// two others ask for are then what they will be for a person, which a path to a file is not.
interface Published { name: string; version: string; dependencies?: Record<string, string> }
const family = new Map<string, { about: Published; file: string }>();
const registry = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(request) {
  const path = decodeURIComponent(new URL(request.url).pathname.slice(1));
  if (path.startsWith("-/packs/")) return new Response(Bun.file(join(packs, basename(path))));
  const one = family.get(path);
  if (one === undefined) return Response.redirect(`https://registry.npmjs.org/${path.replace("/", "%2f")}`);
  const { version } = one.about, tarball = `${registry.url}-/packs/${basename(one.file)}`;
  return Response.json({ name: path, "dist-tags": { latest: version }, versions: { [version]: { ...one.about, dist: { tarball } } } });
} });
// With a cache of its own: the version is the same as in the last run, and what is in it is not.
const install = (what: string, folder: string): Promise<string> =>
  run(what, [process.execPath, "install"], folder, { BUN_INSTALL_CACHE_DIR: join(place, "cache"), BUN_CONFIG_REGISTRY: registry.url.href });

const cli = join(tool, "node_modules/.bin/ts-native");
async function create(name: string, template: string): Promise<string> {
  await run(`init ${name}`, [cli, "init", name, "--template", template, "--no-install"], place);
  return join(place, name);
}
async function checked(name: string, project: string): Promise<void> {
  await install(`install ${name}`, project);
  await run(`tsc ${name}`, [process.execPath, "x", "tsc", "--noEmit", "-p", "."], project);
}
async function program(): Promise<void> {
  const project = await create("program", "lib");
  await checked("program", project);
  if (!(await run("run program", [process.execPath, "run", "start"], project)).includes("fibonacci(10) = 55")) throw new Error("the program did not say what it should");
}
async function screen(): Promise<void> {
  const project = await create("screen", "app");
  // The libraries are sources: `tsc` of the app reads them with the options of the app.
  const main = join(project, "package.json"), about = JSON.parse(readFileSync(main, "utf8")) as { dependencies?: Record<string, string> };
  const libraries = ["@meedwire/native-axios", "@meedwire/native-background", "@meedwire/native-firebase/database", "@meedwire/native-kv", "@meedwire/native-query", "@meedwire/native-store", "@meedwire/native-updates", "@meedwire/ts-native-ui-updates"];
  writeFileSync(main, JSON.stringify({ ...about, dependencies: { ...about.dependencies, ...Object.fromEntries(libraries.map((one) => [one.replace(/\/database$/, ""), "latest"])) } }, null, 2));
  writeFileSync(join(project, "libraries.ts"), libraries.map((one) => `export type {} from "${one}";\n`).join(""));
  await checked("screen", project);
  if (app) await run("build screen", [process.execPath, "run", "build"], project);
}
/** An app from React: the names it imports are aliases, and there has to be one `react` for it and for the libraries that ask for it. */
async function react(): Promise<void> {
  const react = await create("react", "lib"), scenes = resolve(PACKAGES, "../fixtures/checks/ts-native-ui");
  const about = JSON.parse(readFileSync(join(react, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
  about.dependencies = {
    ...about.dependencies, "react": "npm:" + "@meedwire/ts-native-ui-react", "@tanstack/react-query": "npm:" + "@meedwire/ts-native-ui-query",
    "@meedwire/ts-native-ui": "latest", "@meedwire/ts-native-ui-css": "latest", "@meedwire/ts-native-ui-store": "latest", "@meedwire/ts-native-ui-test": "latest",
  };
  writeFileSync(join(react, "package.json"), JSON.stringify(about, null, 2));
  writeFileSync(join(react, "tsconfig.json"), JSON.stringify({ extends: "@meedwire/ts-native-ui/app.tsconfig.json", compilerOptions: { jsxImportSource: "react" }, include: ["src"] }));
  rmSync(join(react, "src"), { recursive: true });
  mkdirSync(join(react, "src"));
  await install("install react", react);
  // The compiler takes two copies of one version as one. Of two versions it does not, and each would have hooks of its own.
  if (existsSync(join(react, "node_modules", "@meedwire/ts-native-ui-react"))) throw new Error("a library asked for the hooks by another name than `react`: there are two copies of them");
  // A scene has no window, so it is not an app: the compiler is told so.
  const main = join(react, "ts-native.json");
  for (const [scene, file, last] of [["query_hooks", "ours.tsx", "QUERY_OURS_DONE"], ["store_hooks", "index.tsx", "STORE_HOOKS_DONE"]] as const) {
    for (const one of readdirSync(join(scenes, scene))) if (one.endsWith(".tsx")) copyFileSync(join(scenes, scene, one), join(react, "src", one));
    writeFileSync(main, JSON.stringify({ ...(JSON.parse(readFileSync(main, "utf8")) as object), entry: `src/${file}` }, null, 2));
    if (!(await run(`run ${scene}`, [process.execPath, "run", "start"], react, { NTSC_ALLOW_NO_PROVIDER: "1" })).includes(last)) throw new Error(`${scene} did not get to the end`);
  }
}

try {
  for (const folder of [packs, tool]) mkdirSync(folder);
  for (const name of readdirSync(PACKAGES)) {
    const about = Bun.file(join(PACKAGES, name, "package.json"));
    if (!(await about.exists())) continue;
    const before = new Set(readdirSync(packs));
    const packed = Bun.spawnSync([process.execPath, "pm", "pack", "--destination", packs, "--quiet"], { cwd: join(PACKAGES, name), stdout: "pipe", stderr: "pipe" });
    const made = readdirSync(packs).find((file) => !before.has(file));
    if (packed.exitCode !== 0 || made === undefined) throw new Error(`pack ${name}\n${packed.stderr}`);
    const file = join(packs, made), inside = Bun.spawnSync(["tar", "-xzOf", file, "package/package.json"]).stdout.toString();
    const packedAbout = JSON.parse(inside) as Published;
    family.set(packedAbout.name, { about: packedAbout, file });
  }
  console.log(`ok  ${family.size} packages packed`);

  writeFileSync(join(tool, "package.json"), JSON.stringify({ name: "tool", private: true, dependencies: { "@meedwire/ts-native": "latest" } }));
  await install("install the CLI", tool);
  await Promise.all([program(), screen(), react()]);
} finally {
  await registry.stop(true);
  if (keep) console.log(place);
  else rmSync(place, { recursive: true, force: true });
}
