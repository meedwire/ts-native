// Where a file of another package of the family is, however the packages were installed: found by the package.json of its owner, and by where
// it really is, because by two paths one file would be two modules.
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";

const folders = new Map<string, string>();
export function fileOf(owner: string, path = ""): string {
  let folder = folders.get(owner);
  if (folder === undefined) folders.set(owner, folder = dirname(realpathSync(Bun.resolveSync(`${owner}/package.json`, import.meta.dir))));
  return join(folder, path);
}
