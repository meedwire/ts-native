// The same `page.ts` and `sw.ts` in a Chrome with a profile of its own: `bun fixtures/labs/native-background/chrome.ts`. What a bundler of the web
// does is done here: the types are taken out, and the `native:` modules and the file of the notes are the ones of the browser.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BROWSER: Record<string, string> = {
  "native:timers": "export const setTimeout = globalThis.setTimeout.bind(globalThis);",
  "./note.ts": `export const note = (what) => { void fetch("/note", { method: "POST", body: what }); };`,
};
const seen: string[] = [], plain = new Bun.Transpiler({ loader: "ts" });
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/note") { const what = await request.text(); seen.push(what); console.log("chrome: " + what); return new Response(); }
    if (pathname === "/") return new Response(`<!doctype html><script type="module">import { askPage } from "./page.ts"; askPage().catch((error) => fetch("/note", { method: "POST", body: "failed: " + error }));</script>`, { headers: { "content-type": "text/html" } });
    if (!pathname.endsWith(".ts") && !pathname.startsWith("/native")) return new Response(null, { status: 404 });
    const given = Object.entries(BROWSER).find(([name]) => pathname === "/" + encodeURIComponent(name));
    const text = given?.[1] ?? plain.transformSync(await Bun.file(join(import.meta.dir, pathname)).text()).replace(/from\s*"([^"]+)"/g, (whole, name: string) => name in BROWSER ? `from "/${encodeURIComponent(name)}"` : whole);
    return new Response(text, { headers: { "content-type": "text/javascript" } });
  },
});
const profile = mkdtempSync(join(tmpdir(), "native-background-chrome-"));
const chrome = Bun.spawn([CHROME, "--headless=new", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", `http://127.0.0.1:${server.port}/`], { stdout: "ignore", stderr: "ignore" });
const wanted = ["installed", "active", "sync good", "done good", "sync bad", "sync long"], ends = Date.now() + 20_000;
while (Date.now() < ends && !(wanted.every((one) => seen.includes(one)) && seen.some((one) => one.startsWith("coming back")))) await Bun.sleep(100);
chrome.kill();
await chrome.exited;
await server.stop(true);
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
const missing = wanted.filter((one) => !seen.includes(one));
console.log(missing.length === 0 ? "the same page and the same worker ran in Chrome" : "missing: " + missing.join(", "));
process.exit(missing.length === 0 ? 0 : 1);
