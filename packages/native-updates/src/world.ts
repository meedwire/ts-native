// A server and its devices in memory, to try what cannot be waited for: every fault, and the power gone at every call.
// The tests of this folder use it in Bun, and `fixtures/checks/native-updates/whole_way.ts` compiled.
import { createHash } from "native:crypto";
import { JSON } from "native:json";
import { Map } from "native:map";
import "native:string";
import { type Disk, type Network, type Settings, Updates } from "./client.ts";
import { type DeviceState, ended, firstState, type Installed, opening } from "./device.ts";
import { type Order, sign, type Signed, type VersionFile } from "./orders.ts";
import { UpdateServer } from "./server.ts";
import { readState, writeState } from "./state-text.ts";
import { type Answer, readHello, writeAnswer } from "./wire.ts";

export interface Keys { readonly publicKey: string; readonly privateKey: string }
export interface File { readonly path: string; readonly text: string }

export const INSTALLER: Installed = { release: "installer", sequence: 0, folder: "", reversible: true };
export const FIRST: readonly File[] = [{ path: "app.exe", text: "program 0" }, { path: "fonts/a.ttf", text: "the letters" }];
/** The version of the installer with other content in its program. */
export function program(text: string): File[] { return [{ path: "app.exe", text }, { path: "fonts/a.ttf", text: "the letters" }]; }
export function sha(text: string): string { return createHash("sha256").update(text).digest("hex"); }
export function listed(files: readonly File[]): string { return files.map((file) => file.path + "=" + file.text).sort().join("\n"); }
function filesOf(files: readonly File[]): VersionFile[] { return files.map((file) => ({ path: file.path, sha256: sha(file.text), size: file.text.length })); }

/** The same order gives the same signature, and to sign is what takes longest here. */
const signatures = new Map<string, Signed>();
function signed(order: Order, privateKey: string): Signed {
  const name = privateKey + JSON.stringify(order), before = signatures.get(name);
  if (before !== undefined) return before;
  const made = sign(order, privateKey);
  signatures.set(name, made);
  return made;
}

export interface PublishOptions { readonly percent?: number; readonly reversible?: boolean; readonly devices?: number; readonly share?: number }

/** The server, what it has to download, and the file where it keeps its lines. */
export class Store {
  lines: string[] = [];
  server: UpdateServer;
  readonly files = new Map<string, string>();
  at = 1_000_000;
  private sequence = 0;

  constructor(readonly keys: Keys) { this.server = new UpdateServer(keys.publicKey, (line) => { this.lines.push(line); }); }

  restart(): void { this.server = new UpdateServer(this.keys.publicKey, (line) => { this.lines.push(line); }, [...this.lines]); }

  publish(content: readonly File[], options: PublishOptions = {}): string {
    const sequence = ++this.sequence, id = "r" + sequence;
    for (const file of content) this.files.set(sha(file.text), file.text);
    const release = { id, version: "2.0." + sequence, channel: "production", platform: "windows", sequence, compatibility: "w1", reversible: options.reversible ?? true };
    this.server.publish(
      signed({ kind: "publish", release, files: filesOf(content) }, this.keys.privateKey), options.percent ?? 100,
      { devices: options.devices ?? 1000, share: options.share ?? 1 }, this.at,
    );
    return id;
  }

  cancel(release: string): void {
    this.server.cancel(signed({ kind: "cancel", release, channel: "production", platform: "windows" }, this.keys.privateKey), this.at);
  }
}

export type Fault = "offline" | "answer lost" | "cut file" | "wrong file" | "wrong difference" | "no difference" | "disk full";
/** When the power goes, as to the call it goes in. */
export type When = "before" | "half" | "after";

export class Machine {
  saved: DeviceState;
  readonly disk = new Map<string, string>();
  /** What the device keeps of its state, as text. */
  private text = "";
  fault: Fault | null = null;
  /** The kind of each thing that came. */
  readonly came: string[] = [];
  tamper: ((signed: Signed) => Signed) | null = null;
  updates: Updates;
  calls = 0;
  private cutAt = 0;
  private cutWhen: When = "before";
  off = false;

  constructor(readonly name: string, readonly store: Store) {
    this.saved = opening(firstState(name, INSTALLER, 1000), INSTALLER);
    this.text = writeState(this.saved);
    this.updates = this.app();
  }

  /** The power goes in the call `at` from now on, counted from 1. */
  cutPower(at: number, when: When): void { this.calls = 0; this.cutAt = at; this.cutWhen = when; }

  private app(): Updates {
    const { keys } = this.store;
    const settings: Settings = { publicKey: keys.publicKey, channel: "production", platform: "windows", compatibility: "w1", label: "store " + this.name };
    return new Updates(this.saved, settings, this.diskOf(), this.network());
  }

  /** The launcher and the app again. */
  open(): Installed {
    this.off = false;
    this.cutAt = 0;
    this.save(opening(readState(this.text), INSTALLER));
    this.updates = this.app();
    return this.saved.current;
  }
  crash(code: number): Installed {
    this.save(ended(this.saved, code).state);
    return this.open();
  }
  close(): void { this.updates.close(); }
  confirm(): void {
    this.updates.confirm();
    this.updates.settle();
  }
  async update(): Promise<Installed> {
    await this.updates.check();
    await this.updates.fetch();
    this.close();
    return this.open();
  }

  content(): string {
    const { folder } = this.saved.current;
    if (folder === "") return listed(FIRST);
    const files: File[] = [];
    for (const [path, text] of this.disk) if (path.startsWith(folder + "/") && !path.endsWith("/files")) files.push({ path: path.slice(folder.length + 1), text });
    return listed(files);
  }
  folders(): string[] {
    const found: string[] = [];
    for (const path of this.disk.keys()) {
      const folder = path.slice(0, path.indexOf("/"));
      if (!found.includes(folder)) found.push(folder);
    }
    return found.sort();
  }

  /** One call to the outside: done, or cut by the power. `half` is what is left of one that does not happen at once. */
  private call<T>(run: () => T, half?: () => void): T {
    if (this.off) throw new Error("power");
    this.calls++;
    if (this.calls !== this.cutAt) return run();
    this.off = true;
    if (this.cutWhen === "after") run();
    if (this.cutWhen === "half") half?.();
    throw new Error("power");
  }

  private save(state: DeviceState): void {
    this.text = writeState(state);
    this.saved = readState(this.text);
  }

  private answer(body: string): string {
    if (this.fault === "offline") throw new Error("offline");
    const { store, tamper } = this, answer: Answer = store.server.hello(readHello(body), store.at);
    if (this.fault === "answer lost") throw new Error("reset");
    return writeAnswer({ ...answer, offer: answer.offer !== null && tamper !== null ? tamper(answer.offer) : answer.offer });
  }

  private bring(name: string, into: string): number {
    if (this.fault === "offline") throw new Error("offline");
    const text = this.store.files.get(name) ?? "", had = this.disk.get(into) ?? "";
    if (this.fault === "cut file") {
      this.disk.set(into, text.slice(0, 4));
      this.fault = null;
      throw new Error("reset");
    }
    this.disk.set(into, this.fault === "wrong file" ? "something else" : had + text.slice(had.length));
    this.came.push("file");
    return text.length - had.length;
  }

  private network(): Network {
    const { store } = this;
    return {
      ask: async (body: string): Promise<string> => this.call(() => this.answer(body)),
      file: async (name: string, _: number, into: string): Promise<number> =>
        this.call(() => this.bring(name, into), () => { this.disk.set(into, (store.files.get(name) ?? "").slice(0, 3)); }),
      difference: async (_: string, to: string, _size: number, into: string): Promise<number | null> => this.call((): number | null => {
        if (this.fault === "offline") throw new Error("offline");
        if (this.fault === "no difference") return null;
        this.disk.set(into, this.fault === "wrong difference" ? "garbage" : store.files.get(to) ?? "");
        this.came.push("difference");
        return 3;
      }, () => { this.disk.set(into, "ga"); }),
    };
  }

  private read(path: string): string {
    const text = path.startsWith("installer/") ? FIRST.find((file) => file.path === path.slice(10))?.text : this.disk.get(path);
    if (text === undefined) throw new Error("ENOENT " + path);
    return text;
  }
  private write(path: string, text: string): void {
    if (this.fault === "disk full") throw new Error("ENOSPC");
    this.disk.set(path, text);
  }
  private inside(folder: string): string[] { return [...this.disk.keys()].filter((path) => path === folder || path.startsWith(folder + "/")); }

  private diskOf(): Disk {
    const put = (path: string, text: () => string): void => { this.call(() => { this.write(path, text()); }, () => { this.disk.set(path, text().slice(0, 2)); }); };
    return {
      save: (state: DeviceState): void => { this.call(() => { this.save(state); }); },
      sha256: async (path: string): Promise<string | null> => this.call(() => this.disk.has(path) ? sha(this.read(path)) : null),
      copy: async (from: string, to: string): Promise<void> => { put(to, () => this.read(from)); },
      patch: async (_: string, difference: string, to: string): Promise<void> => { put(to, () => this.read(difference)); },
      remove: async (path: string): Promise<void> => {
        const paths = this.inside(path);
        this.call(() => { for (const one of paths) this.disk.delete(one); }, () => { for (const one of paths.slice(0, 1)) this.disk.delete(one); });
      },
      publish: async (from: string, to: string): Promise<void> => {
        this.call(() => {
          if (this.inside(to).length > 0) throw new Error("ENOTEMPTY");
          for (const path of this.inside(from)) {
            this.disk.set(to + path.slice(from.length), this.read(path));
            this.disk.delete(path);
          }
        });
      },
      folders: (): string[] => this.folders(),
      pathOf: (version: Installed, file: string): string => (version.folder === "" ? "installer" : version.folder) + "/" + file,
      filesOf: async (version: Installed): Promise<readonly VersionFile[]> => {
        if (version.folder === "") return filesOf(FIRST);
        const lines = (this.disk.get(version.folder + "/files") ?? "").split("\n");
        return lines.filter((line) => line !== "").map((line) => {
          const [path = "", sha256 = "", size = ""] = line.split(" ");
          return { path, sha256, size: Number(size) };
        });
      },
      writeFiles: async (folder: string, files: readonly VersionFile[]): Promise<void> => {
        put(folder + "/files", () => files.map((file) => file.path + " " + file.sha256 + " " + file.size).join("\n"));
      },
    };
  }

  /** The process ended without a word, as when the power goes. */
  die(): void { this.off = true; }
}

/** Runs `use` with the power gone at each of its calls, in each way, until it goes through whole; `after` looks at the machine of each. Gives how many. */
export async function everyCut(make: () => Promise<Machine>, use: (machine: Machine) => Promise<void>, after: (machine: Machine, cut: string) => Promise<void>): Promise<number> {
  const whens: When[] = ["before", "half", "after"];
  let tried = 0;
  for (const when of whens) {
    for (let at = 1; ; at++) {
      const machine = await make();
      machine.cutPower(at, when);
      try { await use(machine); } catch { /* the power went, or a fetch told that it failed because of it */ }
      if (!machine.off) break;
      tried++;
      await after(machine, when + " call " + at);
    }
  }
  return tried;
}
