// The updates of an app as a signal. `updates.start({ url, publicKey, channel })` once, and it checks, downloads and tells the server by itself; the page only
// shows `updates.state` and calls `updates.reload()`. Where no launcher opened the app nothing happens, and `state` says so.
import { quitApp } from "@meedwire/native-app";
import { atEnd } from "@meedwire/native-app/storage";
import { Date } from "native:date";
import process from "native:process";
import { setTimeout } from "native:timers";
import { reason, type UpdateState, Updates } from "@meedwire/native-updates/client";
import { folderDisk, savedState } from "@meedwire/native-updates/disk";
import type { Launched } from "@meedwire/native-updates/launch";
import { launched } from "@meedwire/native-updates/launched";
import { httpNetwork } from "@meedwire/native-updates/network";
import { compatibilityOf, platformOf } from "@meedwire/native-updates/platform";
import { onError, signal, workSoFar } from "@meedwire/ts-native-ui";
import { whenAway } from "./away.ts";

export interface UpdateOptions {
  /** Where the server of the updates is, such as `https://example.com/updates`. */
  readonly url: string;
  /** Of who publishes: a version that this key did not sign is not accepted. */
  readonly publicKey: string;
  /** Who gets what: `production`, `test`. */
  readonly channel: string;
  /** How the list of devices calls this one, such as the store. Never a person. */
  readonly label?: string;
  /** What proves to the server which device asks. Read again at each request. */
  readonly headers?: () => Record<string, string>;
  /** False: only `check()` and `fetch()` look for a version and download it. The server still hears how the one in use goes. */
  readonly automatic?: boolean;
  /** Between one look and the next. Without it, 30. */
  readonly minutes?: number;
}

export interface AppUpdateState {
  /** True when a launcher opened the app: without one there is no way to change the version. */
  readonly enabled: boolean;
  /** Of the version in use: the name of its release, and its folder is empty when it came with the installer. */
  readonly running: string;
  /** The version to download, or the one that is ready, as people call it; empty when there is none. */
  readonly available: string;
  readonly checking: boolean;
  /** From 0 to 1 while it downloads; null when it does not. */
  readonly progress: number | null;
  /** On the disk: `reload()` opens it, and so does the next opening. */
  readonly ready: boolean;
  /** Who published took back the version in use: `reload()` goes to the one before, and so does the next opening. */
  readonly recalled: boolean;
  /** Why the last look or download did not work; empty when it did. */
  readonly error: string;
}

/** How long a new version is on the screen without falling before it counts as good. */
const WELL_AFTER = 5000;
/** After this long, a fall is not of the opening. */
const SETTLED_AFTER = 60_000;
const MINUTE = 60_000, AFTER_FAILURE = 5, MB = 1024 * 1024;

const state = signal<AppUpdateState>({ enabled: false, running: "", available: "", checking: false, progress: null, ready: false, recalled: false, error: "" });

interface Running { readonly from: Launched; readonly core: Updates; readonly options: UpdateOptions }
let running: Running | null = null, checking = false, wrong = "", falling = false, errors = 0, errorsTold = 0, stallsTold = 0, offered = "";

function show(now: UpdateState): void {
  if (now.available !== null) offered = now.available.release.version;
  else if (now.ready === null) offered = "";
  state.set({
    enabled: true, running: now.running.release, available: offered, checking, progress: now.progress, ready: now.ready !== null,
    recalled: now.recalled, error: wrong,
  });
}

/** Runs one of the two requests; what fails stays in the state, and the answer is false. */
async function asking(ask: (core: Updates) => Promise<boolean>, isCheck: boolean): Promise<boolean> {
  const { core } = running ?? {};
  if (core === undefined) return false;
  wrong = "";
  checking = isCheck;
  show(core.now);
  try { return await ask(core); } catch (error) {
    wrong = reason(error);
    return false;
  } finally {
    checking = false;
    show(core.now);
  }
}

/** What happened since the last time, for the server to compare this version with the one before. */
function tellHealth(core: Updates, opens: number, openMs: number): void {
  const stalls = workSoFar().stuck;
  if (opens === 0 && errors === errorsTold && stalls === stallsTold) return;
  core.health({
    opens, crashes: opens > 0 && core.crashed ? 1 : 0, errors: errors - errorsTold, stalls: stalls - stallsTold, openMs,
    memory: Math.round(process.memoryUsage().rss / MB),
  });
  errorsTold = errors;
  stallsTold = stalls;
}

async function look({ core, options }: Running): Promise<void> {
  tellHealth(core, 0, 0);
  if (options.automatic === false) await core.report();
  else if (await updates.check()) await updates.fetch();
  // Not all the devices in the same second.
  const minutes = wrong === "" ? options.minutes ?? 30 : AFTER_FAILURE;
  setTimeout(() => { if (running !== null) void look(running); }, minutes * MINUTE * (0.9 + Math.random() * 0.2));
}

/** Waits for the first frame. With nothing on the screen nobody says that the version is well, and the launcher goes back. */
function whenDrawn(then: (openMs: number) => void): void {
  if (workSoFar().frames > 0) then(Math.round(process.uptime() * 1000));
  else setTimeout(() => { whenDrawn(then); }, 16);
}

export const updates = {
  state,

  /** Once, when the app starts. */
  start(options: UpdateOptions): void {
    if (running !== null) throw new Error("the updates already started");
    const from = launched();
    if (from === null) return;
    const platform = platformOf(process.platform, process.arch), { folder, installed, shipped, host } = from;
    const core = new Updates(savedState(folder, shipped.version, Date.now()), {
      publicKey: options.publicKey, channel: options.channel, platform, compatibility: compatibilityOf(platform, host), label: options.label ?? "",
    }, folderDisk(folder, installed), httpNetwork({ url: options.url, folder, headers: options.headers }), show);
    const now: Running = { from, core, options };
    running = now;
    show(core.now);
    onError((_error, during) => {
      errors += 1;
      // The program ends right after this one.
      if (during === "frame") falling = true;
    });
    atEnd(() => {
      if (falling) return;
      tellHealth(core, 0, 0);
      core.close();
    });
    whenDrawn((openMs) => {
      // Before the first frame it stays as open: a version that shows nothing and is left is one that did not work. And on Android there is no
      // Activity to ask while the modules start.
      whenAway(() => { if (!falling) core.close(); }, () => { core.reopen(); });
      setTimeout(() => {
        tellHealth(core, 1, openMs);
        core.confirm();
        from.well();
        void core.tidy().catch(() => { /* The next opening tries again. */ }).then(() => look(now));
      }, WELL_AFTER);
      setTimeout(() => { core.settle(); }, SETTLED_AFTER);
    });
  },

  /** Asks the server. True when there is a version to download; a problem goes to `state`. */
  check(): Promise<boolean> { return asking((core) => core.check(), true); },
  /** Downloads what `check` found: only what changed. True when it is whole on the disk. */
  fetch(): Promise<boolean> { return asking((core) => core.fetch(), false); },
  /** Closes the app and opens it again, in the version that is ready. Ask the person first: what was not saved is lost. False when it cannot. */
  reload(): boolean {
    if (running === null || !running.from.again()) return false;
    quitApp();
    return true;
  },
};
