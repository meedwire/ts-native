// The side of the app: asks, downloads what changed, checks it, and tells. The disk and the network come from outside, so every way they fail can be tried.
import { Map } from "native:map";
import "native:string";
import { cancel, confirm, type DeviceState, downloading, failed, health, heard, type Installed, ready, reopened, settle, closed, unused, wants } from "./device.ts";
import { checked, type Publication, type Signed, type VersionFile } from "./orders.ts";
import type { FailedAt } from "./steps.ts";
import { readAnswer, writeHello } from "./wire.ts";

export interface Network {
  /** The answer of the server to a text. Rejects when there is none. */
  ask(body: string): Promise<string>;
  /** Brings a file by its content to `into`, going on from what is already there, and stops when it passes `size`. Gives the bytes that came now, and
   * `came` hears how much of it is there, from 0 to 1. */
  file(sha256: string, size: number, into: string, came: (share: number) => void): Promise<number>;
  /** From its start, whatever is there: the difference that makes `to` of `from`, when the server has one shorter than `size`; null when it has none. */
  difference(from: string, to: string, size: number, into: string, came: (share: number) => void): Promise<number | null>;
}

/** Paths are inside the folder of the updates. */
export interface Disk {
  /** The state, whole: the old one or the new one, whatever happens in the middle. */
  save(state: DeviceState): void;
  /** SHA-256 of a file, or null when it is not there. */
  sha256(path: string): Promise<string | null>;
  copy(from: string, to: string): Promise<void>;
  /** Makes a file of another and of a difference, which comes from the network: what passes `size` is an error. */
  patch(from: string, difference: string, to: string, size: number): Promise<void>;
  remove(path: string): Promise<void>;
  /** The folder gets its name only when everything in it is on the disk. The name is free. */
  publish(from: string, to: string): Promise<void>;
  folders(): string[];
  /** Where a file of an installed version is: the installer's is outside this folder. */
  pathOf(version: Installed, file: string): string;
  /** What the version is made of, as it was published; none for one that has no list. */
  filesOf(version: Installed): Promise<readonly VersionFile[]>;
  writeFiles(folder: string, files: readonly VersionFile[]): Promise<void>;
}

export interface Settings {
  readonly publicKey: string;
  readonly channel: string;
  readonly platform: string;
  readonly compatibility: string;
  readonly label: string;
}

/** What the screen shows. */
export interface UpdateState {
  readonly running: Installed;
  readonly available: Publication | null;
  /** From 0 to 1 while it downloads; null when it does not. */
  readonly progress: number | null;
  /** On the disk, for the next opening. */
  readonly ready: Installed | null;
  /** The version in use was canceled: the next opening goes back. */
  readonly recalled: boolean;
}

class Stopped extends Error {
  constructor(readonly at: FailedAt, cause: string) { super(cause); }
}

/** Of a request that failed, `fetch` says only that it did: what stopped it is the cause. */
export function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause instanceof Error ? error.message + ": " + error.cause.message : error.message;
}

export class Updates {
  private available: Publication | null = null;
  private progress: number | null = null;
  private recalled = false;
  private fetching: Promise<boolean> | null = null;

  constructor(
    private state: DeviceState, private readonly settings: Settings, private readonly disk: Disk, private readonly network: Network,
    private readonly changed: (state: UpdateState) => void = () => {},
  ) { this.recalled = state.current.reversible && state.canceled.includes(state.current.release); }

  /** This opening came after one that ended without closing. */
  get crashed(): boolean { return this.state.cut > 0; }

  get now(): UpdateState {
    return { running: this.state.current, available: this.available, progress: this.progress, ready: this.state.next, recalled: this.recalled };
  }

  /** Tells what waits and asks what is new. True when there is a version to fetch. Without network it rejects, and nothing is lost. */
  async check(): Promise<boolean> {
    const { state, settings } = this;
    const hello = writeHello({
      asking: {
        device: state.device, label: settings.label, channel: settings.channel, platform: settings.platform, compatibility: settings.compatibility,
        running: state.current.release, sequence: state.current.sequence,
      },
      events: state.events,
    });
    const answer = readAnswer(await this.network.ask(hello));
    if (answer.last >= (state.events[0]?.order ?? Infinity) || answer.last > this.state.order) this.save(heard(this.state, answer.last));
    for (const signed of answer.cancels) this.take(signed);
    const order = answer.offer === null ? null : checked(answer.offer, settings.publicKey);
    const fits = order !== null && order.kind === "publish" && order.release.channel === settings.channel && order.release.platform === settings.platform &&
      order.release.compatibility === settings.compatibility && wants(this.state, order.release.id, order.release.sequence);
    this.available = fits && order.kind === "publish" ? order : null;
    this.tell();
    return this.available !== null;
  }

  /** Downloads what `check` found, and the server hears at once how it went. True when it is whole on the disk; the next opening uses it. */
  fetch(): Promise<boolean> {
    this.fetching ??= this.bring().finally(() => this.report()).then((whole) => whole && this.state.next !== null)
      .finally(() => { this.fetching = null; this.progress = null; this.tell(); });
    return this.fetching;
  }

  /** Tells the server what it does not know yet, if there is something. Without network it waits for the next time, and nobody has to know. */
  async report(): Promise<void> {
    if (this.state.events.length === 0) return;
    try { await this.check(); } catch { /* The events are in the state. */ }
  }

  /** The app is on the screen and well. */
  confirm(): void { this.save(confirm(this.state)); }
  settle(): void { this.save(settle(this.state)); }
  close(): void { this.save(closed(this.state)); }
  reopen(): void { this.save(reopened(this.state)); }
  health(of: Parameters<typeof health>[1]): void { this.save(health(this.state, of)); }

  /** Takes from the disk the versions that no longer serve. */
  async tidy(): Promise<void> {
    if (this.fetching !== null) return;
    for (const folder of unused(this.state, this.disk.folders())) await this.disk.remove(folder);
  }

  private take(signed: Signed): void {
    const order = checked(signed, this.settings.publicKey);
    if (order === null || order.kind !== "cancel" || this.state.canceled.includes(order.release)) return;
    const { state, inUse } = cancel(this.state, order.release);
    this.save(state);
    if (inUse && state.current.reversible) this.recalled = true;
  }

  private async bring(): Promise<boolean> {
    const order = this.available;
    if (order === null) return false;
    const { id, sequence, reversible } = order.release, folder = id + "-" + sequence, part = folder + ".part";
    this.save(downloading(this.state, id));
    try {
      let bytes = 0, whole = false;
      // Whole from before, when the power went between its name and the state.
      if (!await this.isWhole(folder, order.files)) {
        await this.step("disk", () => this.disk.remove(folder));
        ({ bytes, whole } = await this.files(order.files, part));
        await this.step("disk", () => this.disk.writeFiles(part, order.files));
        await this.step("install", () => this.disk.publish(part, folder));
      }
      // Canceled while it came: the order was heard, and it wins.
      if (this.state.canceled.includes(id)) { this.available = null; return false; }
      this.save(ready(this.state, { release: id, sequence, folder, reversible }, bytes, whole));
      this.available = null;
      return true;
    } catch (error) {
      this.save(failed(this.state, id, error instanceof Stopped ? error.at : "install"));
      throw error;
    }
  }

  private async isWhole(folder: string, files: readonly VersionFile[]): Promise<boolean> {
    if (!this.disk.folders().includes(folder)) return false;
    for (const file of files) if (await this.disk.sha256(folder + "/" + file.path) !== file.sha256) return false;
    return true;
  }

  private async files(files: readonly VersionFile[], part: string): Promise<{ bytes: number; whole: boolean }> {
    const { current } = this.state, here = new Map<string, string>(), samePath = new Map<string, VersionFile>();
    for (const file of await this.disk.filesOf(current)) { here.set(file.sha256, file.path); samePath.set(file.path, file); }
    const total = files.reduce((sum, file) => sum + file.size, 0);
    let bytes = 0, whole = true, done = 0;
    for (const file of files) {
      const to = part + "/" + file.path, came = (share: number): void => { this.arrived((done + file.size * share) / total); };
      if (await this.disk.sha256(to) !== file.sha256) {
        const same = here.get(file.sha256), old = samePath.get(file.path);
        let made = false;
        if (same !== undefined) made = await this.made(file, to, () => this.disk.copy(this.disk.pathOf(current, same), to));
        if (!made && old !== undefined) {
          const difference = part + ".differences/" + file.sha256;
          const length = await this.step("network", () => this.network.difference(old.sha256, file.sha256, file.size, difference, came));
          if (length !== null) {
            bytes += length;
            made = await this.made(file, to, () => this.disk.patch(this.disk.pathOf(current, old.path), difference, to, file.size));
            await this.disk.remove(difference);
          }
          if (made) whole = false;
        }
        if (!made) {
          for (let resumed = true; resumed;) {
            const length = await this.step("network", () => this.network.file(file.sha256, file.size, to, came));
            bytes += length;
            if (await this.disk.sha256(to) === file.sha256) break;
            // What came is of no use to go on from. When it went on from an old piece, the piece may be what is wrong: once more, from the start.
            await this.disk.remove(to);
            resumed = length < file.size;
            if (!resumed) throw new Stopped("checksum", file.path + " is not what was published");
          }
        } else if (same !== undefined) whole = false;
      }
      done += file.size;
      this.progress = total === 0 ? 1 : done / total;
      this.tell();
    }
    return { bytes, whole };
  }

  /** The screen hears of each hundredth, and not of each piece of the network. */
  private arrived(progress: number): void {
    if (this.progress !== null && Math.abs(progress - this.progress) < 0.01) return;
    this.progress = progress;
    this.tell();
  }

  /** Whether a shorter way gave the right file. When it did not, the whole one is still to come. */
  private async made(file: VersionFile, to: string, how: () => Promise<void>): Promise<boolean> {
    try { await how(); } catch { return false; }
    if (await this.disk.sha256(to) === file.sha256) return true;
    await this.disk.remove(to);
    return false;
  }

  private async step<T>(at: FailedAt, run: () => Promise<T>): Promise<T> {
    try { return await run(); } catch (error) { throw new Stopped(at, reason(error)); }
  }

  /** Written first, and only then true. */
  private save(state: DeviceState): void {
    if (state === this.state) return;
    this.disk.save(state);
    this.state = state;
  }
  private tell(): void { this.changed(this.now); }
}
