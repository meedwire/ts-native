// The Chrome of this Mac without a window, as the judge of what a page has to look like: open it, load a page in a tab, ask it things,
// take its picture. And PNG files, read and written, 8 bits a channel.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { deflateSync, inflateSync } from "node:zlib";
import { scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";

export interface Picture { width: number; height: number; data: Uint8Array }
export interface Tab {
  send: (method: string, params?: object) => Promise<Record<string, unknown>>;
  // Of an expression, or of a promise.
  value: <T>(script: string) => Promise<T>;
  show: (file: string, width: number, height: number, scale?: number) => Promise<void>;
  picture: () => Promise<Picture>;
  close: () => Promise<void>;
}

const PLACES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
];
export function chromeFile(): string | undefined { return process.env["CHROME_BIN"] ?? PLACES.find((file) => existsSync(file)); }

// Waits for the end of what this process says to it, that comes also when the process is killed, and leaves neither the browser nor its
// profile: a profile takes 20 to 190 MB. The files come back while the last processes of the browser end.
const WATCH = `trap '' INT TERM HUP; profile=$1; shift; "$@" & browser=$!
cat > /dev/null; kill -9 $browser; wait $browser 2> /dev/null
for again in 1 2 3 4 5; do rm -rf "$profile" 2> /dev/null; sleep 0.2; [ -e "$profile" ] || break; done`;

// The address other processes open tabs at. GPU: it draws as on the screen of a person. Without it, its blur is three averages in a row
// and not the gaussian of the specification, and it is that of no one who has a GPU.
export async function startChrome(gpu = false): Promise<{ address: string; stop: () => void }> {
  const file = chromeFile();
  if (file === undefined) throw new Error("no Chrome: set CHROME_BIN");
  const profile = scratchFolder("chrome");
  const browser = spawn("/bin/sh", ["-c", WATCH, "chrome", profile, file,
    "--headless=new", ...(gpu ? ["--enable-gpu-rasterization", "--ignore-gpu-blocklist"] : ["--disable-gpu"]), "--disable-extensions", "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--window-size=1600,1400",
    "--force-device-scale-factor=1", "--allow-file-access-from-files", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
  ]);
  // A helper of the browser may outlive it and keep what it writes open: whoever asked for the browser would wait for that, up to minutes.
  const stop = (): void => { browser.stdin.end(); browser.stdout.destroy(); browser.stderr.destroy(); browser.unref(); };
  const address = await new Promise<string>((done, fail) => {
    let said = "";
    const timer = setTimeout(() => { stop(); fail(new Error("Chrome did not start")); }, 20000);
    browser.on("error", fail);
    browser.stderr.on("data", (part: Buffer) => {
      const found = /DevTools listening on ws:\/\/([^/\s]+)/.exec(said += part.toString())?.[1];
      if (found !== undefined) { clearTimeout(timer); done(`http://${found}`); }
    });
  });
  return { address, stop };
}

interface Answer { id?: number; error?: { message: string }; result?: Record<string, unknown> }
interface Evaluated { result: { value: unknown }; exceptionDetails?: { text: string; exception?: { description?: string } } }

export async function openTab(address: string): Promise<Tab> {
  const target = await (await fetch(`${address}/json/new?about:blank`, { method: "PUT" })).json() as { id: string; webSocketDebuggerUrl: string };
  const socket = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map<number, { done: (value: Record<string, unknown>) => void; fail: (error: Error) => void }>();
  await new Promise<void>((done, fail) => { socket.onopen = () => done(); socket.onerror = () => fail(new Error("Chrome closed the tab")); });
  socket.onmessage = (event) => {
    const answer = JSON.parse(String(event.data)) as Answer, call = waiting.get(answer.id ?? -1);
    if (call === undefined) return;
    waiting.delete(answer.id ?? -1);
    if (answer.error === undefined) call.done(answer.result ?? {}); else call.fail(new Error(answer.error.message));
  };
  let last = 0;
  const send: Tab["send"] = (method, params = {}) => new Promise((done, fail) => { waiting.set(++last, { done, fail }); socket.send(JSON.stringify({ id: last, method, params })); });
  const value = async <T>(expression: string): Promise<T> => {
    const got = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }) as unknown as Evaluated;
    if (got.exceptionDetails !== undefined) throw new Error(got.exceptionDetails.exception?.description ?? got.exceptionDetails.text);
    return got.result.value as T;
  };
  await send("Page.enable");
  // Chrome hides a tab when another opens, and a hidden one draws no frame: a picture of it might never come.
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  return {
    send, value,
    async show(file, width, height, scale = 1) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });
      await send("Page.navigate", { url: `file://${file}` });
      for (let i = 0; i < 400; i++) {
        if (await value<boolean>(`document.readyState === "complete" && location.href.startsWith("file:")`).catch(() => false)) break;
        await Bun.sleep(5);
      }
      await value("document.fonts.ready.then(() => true)");
    },
    async picture() { return readPng(Buffer.from(String((await send("Page.captureScreenshot", { format: "png" }))["data"]), "base64")); },
    async close() { socket.close(); await fetch(`${address}/json/close/${target.id}`); },
  };
}

export function readPng(file: Buffer): Picture {
  const parts: Buffer[] = [];
  let width = 0, height = 0, size = 4;
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at), type = file.toString("latin1", at + 4, at + 8), body = file.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const kind = body[9]!;
      if (body[8] !== 8 || (kind !== 2 && kind !== 6)) throw new Error("only PNG files with 8 bits of RGB or RGBA");
      size = kind === 2 ? 3 : 4;
    } else if (type === "IDAT") parts.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts)), row = width * size, plain = new Uint8Array(height * row), data = new Uint8Array(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)]!;
    for (let x = 0; x < row; x++) {
      const at = y * row + x, left = x < size ? 0 : plain[at - size]!, up = y === 0 ? 0 : plain[at - row]!, corner = x < size || y === 0 ? 0 : plain[at - row - size]!;
      const guess = left + up - corner, a = Math.abs(guess - left), b = Math.abs(guess - up), c = Math.abs(guess - corner);
      const from = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : a <= b && a <= c ? left : b <= c ? up : corner;
      plain[at] = raw[at + y + 1]! + from;
    }
  }
  for (let i = 0; i < width * height; i++) for (let c = 0; c < size; c++) data[i * 4 + c] = plain[i * size + c]!;
  return { width, height, data };
}

export function writePng({ width, height, data }: Picture): Buffer {
  const raw = Buffer.alloc((width * 4 + 1) * height), head = Buffer.alloc(13);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const chunk = (type: string, body: Buffer): Buffer => {
    const all = Buffer.concat([Buffer.from(type), body]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    sum.writeUInt32BE(Bun.hash.crc32(all));
    return Buffer.concat([size, all, sum]);
  };
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
