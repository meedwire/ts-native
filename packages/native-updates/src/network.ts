// The way of the device to the server, over `fetch`: the network of the system, with its proxy and its certificates, which an app that
// talks to a server already has. `native:http` would bring a server and its TLS along. `folder` is where the paths of the client start.
import { closeSync, fsyncSync, ftruncateSync, mkdirSync, openSync, statSync, writeSync } from "native:fs";
import { dirname, join } from "native:path";
import "native:string";
import { clearTimeout, setTimeout } from "native:timers";
import type { Network } from "./client.ts";

export interface NetworkOptions {
  /** Where the server of the updates is, such as `https://example.com/updates`. */
  readonly url: string;
  readonly folder: string;
  /** What proves to the server who asks. Read again at each request. */
  readonly headers?: () => Record<string, string>;
  /** How long nothing may come, in ms. */
  readonly silence?: number;
}

/** An answer to a question is small; more than this is not one. */
const LONGEST_ANSWER = 4_194_304;
/** Cuts in a row that brought nothing, before giving up: whoever calls tries again another day, from where it stopped. */
const TRIES = 4;

class ServerRefused extends Error {}

function wait(ms: number): Promise<void> { return new Promise((done) => { setTimeout(done, ms); }); }

export function httpNetwork(options: NetworkOptions): Network {
  const { url, folder, silence = 30_000 } = options;

  /** A request whose body comes in pieces: `piece` gets each one. Stops when nothing comes for `silence`, or when `piece` throws. */
  async function ask(path: string, request: { method: string; headers: Record<string, string>; body?: string }, answered: (answer: Response) => ((bytes: Uint8Array) => void) | null): Promise<void> {
    const stop = new AbortController(), silent = (): void => { stop.abort(new Error("the server is silent")); };
    let clock = setTimeout(silent, silence);
    try {
      const answer = await fetch(url + path, { ...request, headers: { ...options.headers?.(), ...request.headers }, signal: stop.signal, redirect: "error" });
      const piece = answered(answer), body = answer.body?.getReader();
      if (piece === null) { await body?.cancel(); return; }
      while (body !== undefined) {
        clearTimeout(clock);
        clock = setTimeout(silent, silence);
        const { done, value } = await body.read();
        if (done) return;
        piece(value);
      }
    } catch (error) {
      stop.abort();
      throw error;
    } finally { clearTimeout(clock); }
  }

  /** Brings a body to `into` from `start` on, and `told` hears how much of it is there. Gives the bytes that came, and whether it ended; `null` when the server does not have it. */
  async function bring(path: string, into: string, start: number, size: number, told: (share: number) => void): Promise<{ came: number; whole: boolean } | null> {
    let file = -1, from = 0, came = 0, missing = false;
    const headers: Record<string, string> = start > 0 ? { range: "bytes=" + start + "-" } : {};
    try {
      await ask(path, { method: "GET", headers }, (answer) => {
        const { status } = answer;
        if (status === 404) { missing = true; return null; }
        if (status !== 200 && status !== 206) throw new ServerRefused("the server answered " + status);
        if (status === 206 && answer.headers.get("content-range")?.startsWith("bytes " + start + "-") !== true) throw new ServerRefused("the server sent another part");
        from = status === 206 ? start : 0;
        mkdirSync(dirname(into), { recursive: true });
        file = openSync(into, from > 0 ? "r+" : "w");
        ftruncateSync(file, from);
        // A difference is shorter than what it makes, and only the answer says how much.
        const length = Number(answer.headers.get("content-length") ?? ""), all = length > 0 ? from + length : size;
        return (bytes) => {
          if (from + came + bytes.length > size) throw new ServerRefused("the server sends more than what was published");
          for (let at = 0; at < bytes.length;) at += writeSync(file, bytes, at, bytes.length - at, from + came + at);
          came += bytes.length;
          told(Math.min((from + came) / all, 1));
        };
      });
      return missing ? null : { came, whole: true };
    } catch (error) {
      // What came is on the disk, and the next try goes on from there.
      if (came === 0 || error instanceof ServerRefused) throw error;
      return { came, whole: false };
    } finally {
      if (file >= 0) { try { fsyncSync(file); } finally { closeSync(file); } }
    }
  }

  return {
    ask: async (body: string): Promise<string> => {
      const text = new TextDecoder();
      let all = "", length = 0;
      await ask("/hello", { method: "POST", headers: { "content-type": "application/json" }, body }, (answer) => {
        if (answer.status !== 200) throw new Error("the server answered " + answer.status);
        return (bytes) => {
          length += bytes.length;
          if (length > LONGEST_ANSWER) throw new Error("the answer is too long");
          all += text.decode(bytes, { stream: true });
        };
      });
      return all + text.decode();
    },

    file: async (sha256: string, size: number, to: string, told: (share: number) => void): Promise<number> => {
      const into = join(folder, to);
      let start = 0, total = 0;
      try { start = statSync(into).size; } catch { /* nothing yet */ }
      if (start > size) start = 0;
      if (start === size && size > 0) return 0;
      for (let left = TRIES; ;) {
        let came = 0;
        try {
          const part = await bring("/files/" + sha256, into, start, size, told);
          if (part === null) throw new ServerRefused("the server does not have this file");
          came = part.came;
          total += came;
          start += came;
          if (part.whole && start === size) return total;
          if (part.whole) throw new ServerRefused("the server has another size of this file");
        } catch (error) { if (error instanceof ServerRefused || left === 1) throw error; }
        if (came > 0) left = TRIES;
        else if (--left === 0) throw new Error("the network does not hold");
        await wait(1000 * (TRIES - left));
      }
    },

    difference: async (from: string, to: string, size: number, name: string, told: (share: number) => void): Promise<number | null> => {
      const part = await bring("/differences/" + from + "-" + to, join(folder, name), 0, size, told);
      if (part !== null && !part.whole) throw new Error("the difference was cut");
      return part?.came ?? null;
    },
  };
}
