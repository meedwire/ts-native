// The text of what the app has written, for what goes in its program only when it is used: a drawing it names, what opens a link.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, sep } from "node:path";

const SOURCE_FILE = /\.(tsx|ts|jsx|js)$/;

/** Whether a path in the folder of an app is of the app: not a package, not what a build wrote (another platform writes there too), not a hidden one. */
export const isOfApp = (path: string): boolean => !path.split(sep).some((part) => part === "node_modules" || part === "dist" || part.startsWith("."));

// BUILT: also what a build wrote, that is all that some packages have.
function collect(dir: string, out: string[], built = false): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!isOfApp(entry.name) && !(built && entry.name === "dist")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collect(full, out, built);
    else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full);
  }
}
export function sourcesOf(appDir: string): string[] {
  const files: string[] = [];
  collect(appDir, files);
  return files.sort().map((file) => readFileSync(file, "utf8"));
}
/**
 * Whether the app may use a rule of the stylesheet of a library, that has them for each of its thousands of icons: whether the code has all the classes of
 * one of its selectors. It has a class when it says it whole or says how it starts, as in `fa-${name}`.
 */
export function classesNamed(sources: readonly string[]): (selectors: string) => boolean {
  const words = new Set<string>(), starts = new Set<string>();
  for (const text of sources) {
    for (const [word] of text.matchAll(/[\w-]+/g)) words.add(word);
    for (const match of text.matchAll(/([\w-]*\w[-_])(?:\$\{|["'`]\s*\+)/g)) starts.add(match[1]!);
  }
  const isNamed = (name: string): boolean => words.has(name) || [...starts].some((start) => name.startsWith(start));
  return (selectors) => selectors.split(",").some((one) => [...one.replace(/\[[^\]]*\]/g, "").matchAll(/\.((?:[\w-]|\\.|[^\x00-\x7e])+)/g)].every((match) => isNamed(match[1]!.replace(/\\/g, ""))));
}
// `captureWindow`, of the app or of a component it brings.
export const takesPictures = (sources: readonly string[]): boolean => sources.some((text) => /\bts-native-ui\/capture["']/.test(text));
// `<a href>` in the pages of the app.
export const writesLinks = (sources: readonly string[]): boolean => sources.some((text) => /<a[\s>/]/.test(text));
// `native-background`: the system also opens the app for work with no window. The service worker is a name of the web that this package gives to who depends on it.
export const worksUnseen = (appDir: string, sources: readonly string[]): boolean => sources.some((text) => /["']native-background["']/.test(text))
  || sources.some((text) => /\bnavigator\s*\.\s*serviceWorker\b/.test(text)) && dependsOn(appDir, "@meedwire/native-background");
// A table: its elements in the pages of the app, or a `display` of one in its CSS, in a style or written by code. What lays it out is told by the word.
export const showsTables = (css: string, sources: readonly string[]): boolean => {
  const said = /["'`](?:inline-)?table(?:-cell|-row|-caption|-column|-(?:header|row|footer|column)-group)?["'`]/;
  return /display\s*:[^;}]*\btable/.test(css) || sources.some((text) => text.includes("table") && (/<table[\s>/]|\b(?:createElement|_?jsxs?)\)?\(\s*["'`]table["'`]/.test(text) || /display\s*:\s*(?:inline-)?table\b/.test(text) || (/\bdisplay\b/.test(text) && said.test(text))));
};
// A <select>, or the <datalist> of a field, a list and a <legend>: what each needs goes in only for who has it. As written in JSX, or as a
// compiled package calls it. All of them are looked for in one pass over the files, once for each list of them: it is asked each time the app
// is saved.
const DRAWN = /(?:<|\b(?:createElement|_?jsxs?)\)?\(\s*["'`])(select|datalist|ul|ol|li|menu|legend)(?=[\s>/"'`])/g;
const drawnBy = new WeakMap<readonly string[], Set<string>>();
function drawn(sources: readonly string[]): Set<string> {
  let tags = drawnBy.get(sources);
  if (tags !== undefined) return tags;
  drawnBy.set(sources, tags = new Set());
  for (const text of sources) {
    DRAWN.lastIndex = 0;
    for (let found = DRAWN.exec(text); found !== null; found = DRAWN.exec(text)) tags.add(found[1]!);
  }
  return tags;
}
const draws = (sources: readonly string[], ...tags: string[]): boolean => tags.some((tag) => drawn(sources).has(tag));
export const showsSelects = (sources: readonly string[]): boolean => draws(sources, "select", "datalist");
export const showsLists = (css: string, sources: readonly string[]): boolean => /\blist-item\b/.test(css) || draws(sources, "ul", "ol", "li", "menu") || sources.some((text) => /\blist-item\b/.test(text));
// A `text-transform` in the CSS, in a style or in what the app writes by code. Where it is does not matter: a state or an animation may reach it.
const CASE = /\btext-?transform\b/i;
export const changesCase = (css: string, sources: readonly string[]): boolean => CASE.test(css) || sources.some((text) => CASE.test(text));
export const showsLegends = (sources: readonly string[]): boolean => draws(sources, "legend");
// An <input type="date"> or "time", the type written there: one that is a variable is not seen. In JSX, or in the props a compiled package writes.
const DATE_TYPE = /\btype\s*[=:]\s*\{?\s*["'`](?:date|time)["'`]/;
export const showsDates = (sources: readonly string[]): boolean => sources.some((text) => text.includes("input") && DATE_TYPE.test(text));
// A language written in a call of `Intl` or `toLocale...`, outside a comment: the fields of a date speak the one of the system among those.
const LANGUAGE = /(?<!\/\/[^\n]*)\b(?:Intl\.\w+|toLocale\w*)\s*\(\s*["'`](?:pt-BR|pt-PT|pt|es|en-US|en-GB|en)["'`]/;
export const namesLanguage = (sources: readonly string[]): boolean => sources.some((text) => LANGUAGE.test(text));
// The framework names the elements without drawing one. On npm its name has a scope.
const KIT = /^(?:@[\w.-]+\/)?ts-native-ui$/, FRAMEWORK = /^(?:@[\w.-]+\/)?ts-native-ui(?:-css|-engine|-app)?$/;
interface Dependencies { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string> }
const usesOf = (about: string): string[] => { const said = JSON.parse(readFileSync(about, "utf8")) as Dependencies; return Object.keys({ ...said.dependencies, ...said.peerDependencies }); };
// The nearest file with this path, from a folder up.
function above(from: string, path: string): string | undefined {
  for (let at = from; ; at = dirname(at)) {
    if (existsSync(join(at, path))) return join(at, path);
    if (dirname(at) === at) return undefined;
  }
}
function dependsOn(appDir: string, name: string): boolean {
  const own = above(appDir, "package.json");
  if (own === undefined) return false;
  const { dependencies, devDependencies, peerDependencies } = JSON.parse(readFileSync(own, "utf8")) as Dependencies;
  return name in { ...dependencies, ...devDependencies, ...peerDependencies };
}
/**
 * The source of the packages that the app imports and draw with the UI, itself or by one they bring, for what is found by name: tables, `<select>`, lists.
 * It is asked each time an app is compiled or saved: only the packages that say in their `package.json` that they use the UI or React are read, and no
 * import is resolved.
 */
export function packageSources(appDir: string, sources: readonly string[]): string[] {
  const own = above(appDir, "package.json"), seen = new Set<string>(), texts: string[] = [];
  const bring = (name: string, from: string): void => {
    const about = FRAMEWORK.test(name) ? undefined : above(from, join("node_modules", name, "package.json"));
    if (about === undefined) return;
    const folder = dirname(realpathSync(about));
    if (seen.has(folder)) return;
    seen.add(folder);
    const uses = usesOf(about), files: string[] = [];
    if (!uses.some((one) => one === "react" || KIT.test(one))) return;
    collect(folder, files, true);
    for (const file of files) if (!/\.test\.\w+$/.test(file)) texts.push(readFileSync(file, "utf8"));
    for (const one of uses) bring(one, folder);
  };
  if (own !== undefined) for (const name of usesOf(own)) if (sources.some((text) => [`"${name}"`, `'${name}'`, `"${name}/`, `'${name}/`].some((said) => text.includes(said)))) bring(name, appDir);
  return texts;
}
// More windows than the one it starts with: `openWindow`, or a screen with `presentation: "window"`.
export const opensWindows = (sources: readonly string[]): boolean => sources.some((text) => /\bopenWindow\b/.test(text));
export const opensRoutesInWindows = (sources: readonly string[]): boolean => sources.some((text) => /\bpresentation\s*[:=]\s*\{?\s*["'`]window\b/.test(text));
export const opensRoutesInModals = (sources: readonly string[]): boolean => sources.some((text) => /\bpresentation\s*[:=]\s*\{?\s*["'`](?:modal|transparentModal)\b/.test(text));
// `Tabs` and `Drawer` of the kit, whose name on npm has a scope, not one of the app with the same name.
const fromKit = (name: string): RegExp => new RegExp(`\\bimport\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*["'](?:@[\\w.-]+/)?ts-native-ui["']`), TABS = fromKit("Tabs"), DRAWER = fromKit("Drawer"), BAR = fromKit("AppBar");
export const hasTabs = (sources: readonly string[]): boolean => sources.some((text) => TABS.test(text));
export const hasDrawer = (sources: readonly string[]): boolean => sources.some((text) => DRAWER.test(text));
export const hasBar = (sources: readonly string[]): boolean => sources.some((text) => BAR.test(text));
// `<AppBar system>`, by the word anywhere in an app that has an `AppBar`: what is given to it may come from another file.
export const paintsSystemBar = (sources: readonly string[]): boolean => hasBar(sources) && sources.some((text) => /\bsystem\b(?!-)/.test(text));
// `animation` of a screen; in the CSS of an app it is not a string of these.
export const opensRoutesInCards = (sources: readonly string[]): boolean => sources.some((text) => /\banimation\s*[:=]\s*\{?\s*["'`](?:default|fade|slide_from_\w+)["'`]/.test(text));
// A picture of the network, or one whose address is only known when the app runs. An address written whole is of a file of the app.
const PICTURE = /<(?:img|source|\w*Image\w*)\b|\buri\s*:/, UNKNOWN = /["'`(]https?:|\b(?:src|source|srcSet)=\{(?!\s*(?:"[^"]*"|'[^']*'|`[^`$]*`|require\([^)]*\))\s*\})/;
export const showsFarPictures = (css: string, sources: readonly string[]): boolean =>
  /url\(\s*["']?https:/.test(css) || sources.some((text) => PICTURE.test(text) && UNKNOWN.test(text));
