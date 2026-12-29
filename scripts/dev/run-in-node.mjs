/**
 * Runs a fixture in Node or in Bun, with `native:*` answered by them and, when asked, a package of this repository answered by the original one:
 *   node scripts/dev/run-in-node.mjs fixtures/checks/npm/axios.ts native-axios=/path/to/node_modules/axios
 *   bun scripts/dev/run-in-node.mjs fixtures/checks/npm/axios.ts
 * It is where the expected output of a fixture of `fixtures/checks/npm` comes from. Nobody checks here the form of a JSON against its `T`.
 */
import * as nodeModule from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [file, ...pairs] = process.argv.slice(2);
const swapped = new Map(pairs.map((one) => one.split("=")));
const jsonReader = (read) => read ?? ((text) => JSON.parse(text));
const GLOBALS = { console: { console }, json: { JSON, jsonReader }, date: { Date }, map: { Map }, set: { Set }, performance: { performance }, string: {}, regexp: {} };

function entryOf(name) {
  const root = resolve(swapped.get(name));
  return resolve(root, existsSync(resolve(root, "index.js")) ? "index.js" : JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).main);
}
async function exportsOf(name) {
  if (GLOBALS[name] !== undefined) return GLOBALS[name];
  const own = await import(`node:${name}`);
  return { ...own, [name]: own.default, default: own.default };
}

if (process.versions.bun !== undefined) {
  const names = [...Object.keys(GLOBALS), "http", "process", "timers", "buffer"], found = await Promise.all(names.map(exportsOf));
  Bun.plugin({
    name: "ts-native-modules",
    setup(build) {
      for (const [at, name] of names.entries()) build.module(`native:${name}`, () => ({ exports: found[at], loader: "object" }));
      for (const name of swapped.keys()) build.onResolve({ filter: new RegExp(`^${name}$`) }, () => ({ path: entryOf(name) }));
    },
  });
} else {
  globalThis.__tsNativeModules = GLOBALS;
  nodeModule.registerHooks({
    resolve(name, context, next) {
      if (name.startsWith("native:")) return { url: `ts-native:${name.slice(7)}`, shortCircuit: true };
      return swapped.has(name) ? { url: pathToFileURL(entryOf(name)).href, shortCircuit: true } : next(name, context);
    },
    load(url, context, next) {
      if (!url.startsWith("ts-native:")) return next(url, context);
      const name = url.slice(10), own = GLOBALS[name];
      const source = own === undefined ? `import it from "node:${name}"; export * from "node:${name}"; export { it as ${name}, it as default };`
        : `const it = globalThis.__tsNativeModules.${name};\n${Object.keys(own).map((one) => `export const ${one} = it.${one};`).join("\n")}`;
      return { format: "module", source, shortCircuit: true };
    },
  });
}
await import(pathToFileURL(resolve(file)).href);
