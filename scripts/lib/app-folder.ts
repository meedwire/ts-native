import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");
/** `examples`: o que ensina a usar. `fixtures/screens`: telas que só existem para comparar com o Chrome. */
export const APP_ROOTS = ["examples", "fixtures/screens"] as const;

/** Every app of the repository, by name: one folder for each, and no name twice. */
export function appFolders(): Map<string, string> {
  const found = new Map<string, string>();
  for (const base of APP_ROOTS) for (const one of readdirSync(resolve(ROOT, base), { withFileTypes: true })) {
    if (!one.isDirectory()) continue;
    if (found.has(one.name)) throw new Error(`two apps are named ${one.name}: ${APP_ROOTS.join(" and ")}`);
    found.set(one.name, resolve(ROOT, base, one.name));
  }
  return found;
}

/** By name, or by its path in the repository: `benchmarks/native-parity/ts`. */
export function appFolder(name: string): string {
  const folder = name.includes("/") ? resolve(ROOT, name) : appFolders().get(name);
  if (folder === undefined || !existsSync(folder)) throw new Error(`no app named ${name} in ${APP_ROOTS.join(" nor ")}`);
  return folder;
}
