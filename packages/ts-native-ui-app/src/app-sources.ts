// The text of what the app has written, for what goes in its program only when it is used: a drawing it names, what opens a link.
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

const SOURCE_FILE = /\.(tsx|ts|jsx|js)$/;

/** Whether a path in the folder of an app is of the app: not a package, not what a build wrote (another platform writes there too), not a hidden one. */
export const isOfApp = (path: string): boolean => !path.split(sep).some((part) => part === "node_modules" || part === "dist" || part.startsWith("."));

function collect(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!isOfApp(entry.name)) continue;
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
// More windows than the one it starts with: `openWindow`, or a screen with `presentation: "window"`.
export const opensWindows = (sources: readonly string[]): boolean => sources.some((text) => /\bopenWindow\b/.test(text));
export const opensRoutesInWindows = (sources: readonly string[]): boolean => sources.some((text) => /\bpresentation\s*[:=]\s*\{?\s*["'`]window\b/.test(text));
export const opensRoutesInModals = (sources: readonly string[]): boolean => sources.some((text) => /\bpresentation\s*[:=]\s*\{?\s*["'`](?:modal|transparentModal)\b/.test(text));
// `Tabs` and `Drawer` of the kit, whose name on npm has a scope, not one of the app with the same name.
const fromKit = (name: string): RegExp => new RegExp(`\\bimport\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*["'](?:@[\\w.-]+/)?ts-native-ui["']`), TABS = fromKit("Tabs"), DRAWER = fromKit("Drawer"), BAR = fromKit("AppBar");
export const hasTabs = (sources: readonly string[]): boolean => sources.some((text) => TABS.test(text));
export const hasDrawer = (sources: readonly string[]): boolean => sources.some((text) => DRAWER.test(text));
export const hasBar = (sources: readonly string[]): boolean => sources.some((text) => BAR.test(text));
// `animation` of a screen; in the CSS of an app it is not a string of these.
export const opensRoutesInCards = (sources: readonly string[]): boolean => sources.some((text) => /\banimation\s*[:=]\s*\{?\s*["'`](?:default|fade|slide_from_\w+)["'`]/.test(text));
// A picture of the network, or one whose address is only known when the app runs. An address written whole is of a file of the app.
const PICTURE = /<(?:img|source|\w*Image\w*)\b|\buri\s*:/, UNKNOWN = /["'`(]https?:|\b(?:src|source|srcSet)=\{(?!\s*(?:"[^"]*"|'[^']*'|`[^`$]*`|require\([^)]*\))\s*\})/;
export const showsFarPictures = (css: string, sources: readonly string[]): boolean =>
  /url\(\s*["']?https:/.test(css) || sources.some((text) => PICTURE.test(text) && UNKNOWN.test(text));
