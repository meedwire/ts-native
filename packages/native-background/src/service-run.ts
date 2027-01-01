// How one service runs, the same in every system.
import { clearTimeout, setTimeout } from "native:timers";

export type ServiceKind = "media-playback" | "microphone" | "camera" | "location" | "connected-device" | "phone-call" | "data-sync" | "media-processing" | "health" | "remote-messaging";
export interface ServiceNotification { readonly title: string; readonly text?: string }
export interface ServiceRun {
  /** Aborts when the app takes the service back, or the system is about to end it: what is open is to be closed, and `start` to end. */
  readonly signal: AbortSignal;
}
/** What a name stands for in this version of the program. */
export interface ServiceEntry { readonly kind: ServiceKind; readonly notification: ServiceNotification; open(): (about: ServiceRun) => Promise<void> }

/** How long one that failed waits to run again. */
export const RUNS_AGAIN = 10_000;

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", (): void => { clearTimeout(timer); done(); });
  });
}

/** Runs `entry` until it ends by itself or `signal` says so. */
export async function runService(name: string, entry: ServiceEntry, signal: AbortSignal, say: (problem: string) => void): Promise<void> {
  while (!signal.aborted) {
    try {
      await entry.open()({ signal });
      return;
    } catch (error) {
      if (signal.aborted) return;
      say("the service \"" + name + "\" failed, and runs again in " + RUNS_AGAIN / 1000 + " s: " + (error instanceof Error ? error.message : "it threw what is not an Error"));
    }
    await pause(RUNS_AGAIN, signal);
  }
}
