/** The part of the map that needs the engine, in a process of its own: `--preload scripts/dev/bun-engine-preload.ts`. Says one line of JSON. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromeFile, openTab, startChrome } from "../lib/chrome.ts";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { declarationEntries } from "../../packages/ts-native-ui-engine/src/box-tree/cascade.ts";
import { CSS, elementDrawings } from "./css.ts";
import { seeAll, type Seen } from "./pictures.ts";

/** The properties of CSS as Chrome has them, and which the engine reads. */
export interface Drawn { read: string[]; unread: string[]; css: Seen[] | null; elements: Seen[] | null }
/** Where `unset` says nothing: a value that is of this property and not of the ones it is with. */
const SAMPLES: Record<string, string> = {
  "aspect-ratio": "2", "font-variant-alternates": "historical-forms", "font-variant-caps": "small-caps", "font-variant-east-asian": "ruby", "font-variant-ligatures": "none", "font-variant-position": "sub", "text-wrap-mode": "nowrap", "text-wrap-style": "balance", "text-wrap": "nowrap",
  "word-wrap": "break-word", contain: "size", content: "'a'", float: "left", "user-select": "none", cursor: "pointer",
};
const NAMES = join(import.meta.dir, "css-names.json"), [mode, ...tags] = process.argv.slice(2);

async function askChrome(address: string): Promise<void> {
  const tab = await openTab(address);
  const names = await tab.value<string[]>(`[...new Set(Object.keys(document.documentElement.style).filter((one) => !/^(webkit|css[A-Z])/.test(one) && one !== "cssText" && one !== "length").map((one) => one.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase())))].filter((one) => CSS.supports(one, "unset")).sort()`);
  const version = await tab.value<string>("navigator.userAgent.match(/Chrome\\/(\\d+)/)[1]");
  await tab.close();
  writeFileSync(NAMES, `${JSON.stringify({ chrome: version, properties: names }, undefined, 1)}\n`);
}

const browser = mode === "names" || (mode === "pictures" && chromeFile() !== undefined) ? await startChrome() : undefined;
try {
  if (mode === "names") await askChrome(browser!.address);
  const { properties } = JSON.parse(readFileSync(NAMES, "utf8")) as { properties: string[] }, reads = (name: string): boolean => declarationEntries(`${name}: ${SAMPLES[name] ?? "unset"}`).length > 0;
  const said: Drawn = { read: properties.filter(reads), unread: properties.filter((name) => !reads(name)), css: null, elements: null };
  if (browser !== undefined && mode === "pictures") {
    said.css = await seeAll(CSS.flatMap((one) => one.drawings), scratchFolder("support-css"), browser.address);
    said.elements = await seeAll(elementDrawings(tags), scratchFolder("support-html"), browser.address);
  }
  console.log(`DRAWN ${JSON.stringify(said)}`);
} finally { browser?.stop(); }
process.exit(0);
