// A system without these. What each one does is said here once, for all of them.
function missing(): never { throw new Error("native-clipboard: macOS, Windows, Android and iOS have this, and this system does not"); }

/** Puts a text in the clipboard. A `secret` one is kept out of the histories of the clipboard. False when the system did not take it. */
export function writeClipboard(_text: string, _options: { secret?: boolean } = {}): boolean { return missing(); }
/** The text in the clipboard, or "" when it has none. */
export function readClipboard(): string { return missing(); }
