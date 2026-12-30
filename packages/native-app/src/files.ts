// A system without these. What each one does is said here once, for all of them.
import type { StoreFile } from "./store.ts";

function missing(): never { throw new Error("native-app: macOS, Windows, Android, iOS and Linux have this, and this system does not"); }

/** The folder of the app `id` (of this one, without it), made if it is not there. */
export function privateFolder(_id: string | undefined): string { return missing(); }
export function fileAt(_folder: string, _name: string): StoreFile { return missing(); }
/** Runs `run` when the process ends by itself. */
export function atEnd(_run: () => void): void { return missing(); }
