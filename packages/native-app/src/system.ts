// A system without these. What each one does is said here once, for all of them.
function missing(): never { throw new Error("native-app: macOS, Windows, Android and iOS have this, and this system does not"); }

/** Ends the app as the person would. */
export function quitApp(): void { return missing(); }
/** `openLink`, once the address is checked. */
export function openAddress(_address: string): void { return missing(); }
