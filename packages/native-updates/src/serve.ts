// The server of the versions, to put in the HTTP server of who uses it. Everything it knows is in one folder:
//
//   book                      one line for each thing that happened (see `server.ts`)
//   files/<sha256>            the files of the versions, each one once
//   differences/<from>-<to>   what makes one of another
//
// Devices ask at `POST /hello`, `GET /files/...` and `GET /differences/...`. The rest is for who publishes.
import { Buffer } from "native:buffer";
import { createHash, randomBytes, timingSafeEqual } from "native:crypto";
import { Date } from "native:date";
import { closeSync, createReadStream, existsSync, fstatSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeSync } from "native:fs";
import type { IncomingMessage, ServerResponse } from "native:http";
import { JSON } from "native:json";
import { join } from "native:path";
import "native:string";
import type { Brake, Passage, Summary } from "./ledger.ts";
import { checked, isName, type Signed, type VersionFile } from "./orders.ts";
import { UpdateServer } from "./server.ts";
import { readHello, writeAnswer } from "./wire.ts";

export interface ServeOptions {
  readonly folder: string;
  /** Of who publishes. The private one is never here. */
  readonly publicKey: string;
  /** What the command sends to publish, pause and look. */
  readonly token: string;
  /** Where it is mounted. Without it, `/updates`. */
  readonly prefix?: string;
  /** Says whether who asks is that device. Without it, anyone can tell stories about any device, and stop a release with them. */
  readonly allow?: (request: IncomingMessage, device: string) => boolean | Promise<boolean>;
  /** The biggest file that can be published. */
  readonly biggest?: number;
}

export interface PublishRequest { readonly signed: Signed; readonly percent: number; readonly brake: Brake }
export interface CancelRequest { readonly signed: Signed }
export interface PercentRequest { readonly release: string; readonly percent: number }
export interface ReleaseRequest { readonly release: string }
/** What `GET releases/<id>` answers. */
export interface Detail { readonly summary: Summary; readonly devices: readonly Passage[]; readonly files: readonly VersionFile[] }

const LONGEST_HELLO = 262_144, LONGEST_ORDER = 1_048_576;

class Answered extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** The lines of the book, each one on the disk before it counts. */
class Book {
  readonly lines: string[];
  private readonly file: number;
  private length: number;
  constructor(path: string) {
    this.file = openSync(path, existsSync(path) ? "r+" : "w+");
    const bytes = readFileSync(path);
    // What comes after the last end of line was cut by the power, and nobody got an answer for it.
    this.length = bytes.lastIndexOf(10) + 1;
    ftruncateSync(this.file, this.length);
    this.lines = this.length === 0 ? [] : bytes.subarray(0, this.length - 1).toString("utf8").split("\n");
  }
  write(line: string): void {
    const bytes = Buffer.from(line + "\n", "utf8");
    try {
      for (let at = 0; at < bytes.length;) at += writeSync(this.file, bytes, at, bytes.length - at, this.length + at);
      fsyncSync(this.file);
    } catch (error) {
      // A line by half would join the next one.
      ftruncateSync(this.file, this.length);
      throw error;
    }
    this.length += bytes.length;
  }
  close(): void { closeSync(this.file); }
}

function bodyOf(request: IncomingMessage, longest: number): Promise<string> {
  return new Promise((done, fail) => {
    const parts: Buffer[] = [];
    let length = 0;
    request.on("data", (bytes: Buffer) => {
      length += bytes.length;
      if (length <= longest) parts.push(bytes);
    });
    request.on("end", () => { if (length > longest) fail(new Answered(413, "too long")); else done(Buffer.concat(parts).toString("utf8")); });
    request.on("error", fail);
    request.on("close", () => { fail(new Answered(400, "cut")); });
  });
}

export class UpdateStore {
  readonly server: UpdateServer;
  private readonly book: Book;
  private readonly prefix: string;

  constructor(private readonly options: ServeOptions) {
    if (options.token.length < 16) throw new Error("the token to publish is too short");
    mkdirSync(join(options.folder, "files"), { recursive: true });
    mkdirSync(join(options.folder, "differences"), { recursive: true });
    this.prefix = options.prefix ?? "/updates";
    const book = new Book(join(options.folder, "book"));
    this.book = book;
    this.server = new UpdateServer(options.publicKey, (line) => { book.write(line); }, book.lines);
  }

  close(): void { this.book.close(); }

  /** False when the address is of somebody else. */
  handle(request: IncomingMessage, response: ServerResponse): boolean {
    const path = (request.url ?? "").split("?")[0] ?? "";
    if (!path.startsWith(this.prefix + "/")) return false;
    void this.answer(request, response, path.slice(this.prefix.length + 1)).catch((error: unknown) => {
      const status = error instanceof Answered ? error.status : 400;
      if (response.headersSent) response.destroy(); else this.send(response, status, { error: error instanceof Error ? error.message : String(error) });
    });
    return true;
  }

  private async answer(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
    const { method = "" } = request, [first = "", name = "", more] = path.split("/");
    if (more !== undefined) throw new Answered(404, "there is nothing here");
    const { server } = this, now = Date.now();
    if (method === "POST" && path === "hello") {
      const hello = readHello(await bodyOf(request, LONGEST_HELLO)), { allow } = this.options;
      if (allow !== undefined && !await allow(request, hello.asking.device)) throw new Answered(403, "this is not that device");
      this.text(response, 200, writeAnswer(server.hello(hello, now)));
      return;
    }
    if (method === "GET" && (first === "files" || first === "differences") && this.isPlace(first, name)) {
      this.file(request, response, join(this.options.folder, first, name));
      return;
    }
    if (!this.isPublisher(request)) throw new Answered(first === "files" || first === "differences" || method === "GET" ? 404 : 403, "not allowed");
    if (method === "HEAD" && this.isPlace(first, name)) {
      response.writeHead(existsSync(join(this.options.folder, first, name)) ? 200 : 404).end();
    } else if (method === "PUT" && this.isPlace(first, name)) {
      await this.receive(request, join(this.options.folder, first, name), first === "files" ? name : null);
      this.send(response, 200, {});
    } else if (method === "GET" && path === "releases") this.send(response, 200, server.ledger.releases(now));
    else if (method === "GET" && first === "releases") this.send(response, 200, { summary: server.ledger.summary(name, now), devices: server.ledger.devicesOf(name, now), files: server.filesOf(name) } satisfies Detail);
    else if (method === "POST") {
      const body = await bodyOf(request, LONGEST_ORDER);
      if (path === "publish") {
        const { signed, percent, brake } = JSON.parse<PublishRequest>(body);
        this.hasFiles(signed);
        server.publish(signed, percent, brake, now);
      } else if (path === "cancel") server.cancel(JSON.parse<CancelRequest>(body).signed, now);
      else if (path === "pause") server.pause(JSON.parse<ReleaseRequest>(body).release, now);
      else if (path === "resume") server.resume(JSON.parse<ReleaseRequest>(body).release, now);
      else if (path === "percent") {
        const { release, percent } = JSON.parse<PercentRequest>(body);
        server.percent(release, percent, now);
      } else throw new Answered(404, "there is nothing here");
      this.send(response, 200, {});
    } else throw new Answered(404, "there is nothing here");
  }

  /** Nothing of the address reaches the disk before it is only a name. */
  private isPlace(first: string, name: string): boolean {
    if (first === "files") return isName(name);
    const [from = "", to = "", more] = name.split("-");
    return first === "differences" && more === undefined && isName(from) && isName(to);
  }

  private isPublisher(request: IncomingMessage): boolean {
    const hash = (text: string): Buffer => createHash("sha256").update(text).digest();
    return timingSafeEqual(hash(request.headers.authorization ?? ""), hash("Bearer " + this.options.token));
  }

  /** A version whose files are not all here would fail in every device. */
  private hasFiles(signed: Signed): void {
    const order = checked(signed, this.options.publicKey);
    if (order === null || order.kind !== "publish") return;
    for (const file of order.files) {
      const path = join(this.options.folder, "files", file.sha256);
      if (!existsSync(path) || statSync(path).size !== file.size) throw new Answered(409, "the file " + file.path + " was not sent");
    }
  }

  private file(request: IncomingMessage, response: ServerResponse, path: string): void {
    if (!existsSync(path)) throw new Answered(404, "there is nothing here");
    const { size } = statSync(path), asked = request.headers.range, range = typeof asked === "string" ? asked : "";
    let start = 0;
    if (range !== "") {
      const digits = range.startsWith("bytes=") && range.endsWith("-") ? range.slice(6, -1) : "";
      start = digits === "" ? NaN : Number(digits);
      if (!(start >= 0 && start < size)) {
        response.writeHead(416, { "content-range": "bytes */" + size }).end();
        return;
      }
    }
    response.writeHead(range === "" ? 200 : 206, {
      "content-type": "application/octet-stream", "content-length": String(size - start), "cache-control": "public, max-age=31536000, immutable",
      ...(range === "" ? {} : { "content-range": "bytes " + start + "-" + (size - 1) + "/" + size }),
    });
    const from = createReadStream(path, { start });
    from.on("error", () => { response.destroy(); });
    response.on("close", () => { from.destroy(); });
    from.pipe(response);
  }

  /** The file gets its name when it is whole, and is what its name says. */
  private receive(request: IncomingMessage, path: string, sha256: string | null): Promise<void> {
    const part = path + "." + randomBytes(6).toString("hex") + ".part", file = openSync(part, "w"), hash = createHash("sha256"), biggest = this.options.biggest ?? 1_073_741_824;
    return new Promise((done, fail) => {
      let length = 0, over = false;
      const end = (error: Error | null): void => {
        if (over) return;
        over = true;
        let wrong = error;
        try { fsyncSync(file); } catch (problem) { wrong ??= problem instanceof Error ? problem : new Error(String(problem)); }
        if (wrong === null && fstatSync(file).size !== length) wrong = new Answered(507, "there is no room");
        closeSync(file);
        if (wrong === null && sha256 !== null && hash.digest("hex") !== sha256) wrong = new Answered(400, "the file is not what its name says");
        if (wrong !== null) {
          rmSync(part, { force: true });
          fail(wrong);
          return;
        }
        renameSync(part, path);
        done();
      };
      request.on("data", (bytes: Buffer) => {
        if (over) return;
        length += bytes.length;
        if (length > biggest) { end(new Answered(413, "too long")); return; }
        try {
          for (let at = 0; at < bytes.length;) at += writeSync(file, bytes, at, bytes.length - at);
          hash.update(bytes);
        } catch (error) { end(new Answered(507, error instanceof Error ? error.message : "there is no room")); }
      });
      request.on("end", () => { end(null); });
      request.on("error", (error: Error) => { end(error); });
      request.on("close", () => { end(new Answered(400, "cut")); });
    });
  }

  private send(response: ServerResponse, status: number, value: unknown): void { this.text(response, status, JSON.stringify(value)); }
  private text(response: ServerResponse, status: number, text: string): void {
    response.writeHead(status, { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)) }).end(text);
  }
}
