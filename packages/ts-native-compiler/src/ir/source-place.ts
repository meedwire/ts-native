/**
 * Where something of the program is written, in words a program can say while it runs: `src/api.ts:12`. The path starts at the folder of the
 * `package.json` that owns the file, so the same source gives the same binary on every machine. The compiler's own runtimes have no place: who
 * reads the message did not write them.
 */
import { existsSync } from "node:fs";
import { basename, dirname, relative, resolve, sep } from "node:path";
import type { SourceLoc } from "./nodes.ts";

const RUNTIMES = resolve(import.meta.dir, "../features") + sep;
const owners = new Map<string, string | undefined>();

function ownerOf(folder: string): string | undefined {
  if (owners.has(folder)) return owners.get(folder);
  const parent = dirname(folder);
  const owner = existsSync(resolve(folder, "package.json")) ? folder : parent === folder ? undefined : ownerOf(parent);
  owners.set(folder, owner);
  return owner;
}

export function sourcePlace(loc: SourceLoc | undefined): string {
  if (loc?.file === undefined) return "";
  const file = resolve(loc.file);
  if (file.startsWith(RUNTIMES)) return "";
  const owner = ownerOf(dirname(file));
  return `${owner === undefined ? basename(file) : relative(owner, file).replaceAll(sep, "/")}:${loc.line}`;
}
