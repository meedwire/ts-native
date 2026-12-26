// The text of what the app has written, for what goes in its program only when it is used: a drawing it names, what opens a link.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE_FILE = /\.(tsx|ts|jsx|js)$/;

function collect(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collect(full, out);
    else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full);
  }
}
export function sourcesOf(appDir: string): string[] {
  const files: string[] = [];
  collect(appDir, files);
  return files.sort().map((file) => readFileSync(file, "utf8"));
}
// `<a href>` in the pages of the app.
export const writesLinks = (sources: readonly string[]): boolean => sources.some((text) => /<a[\s>/]/.test(text));
