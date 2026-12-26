// A system without these. What each one does is said here once, for all of them.
function missing(): never { throw new Error("native-secrets: macOS, iOS, Windows and Android have this, and this system does not"); }

/**
 * A text that the system keeps encrypted for this person. `undefined` only when there is none: whatever else keeps it from being read throws,
 * so that nobody takes a refusal for an empty place and writes over what the person has.
 */
export function readSecret(_service: string, _account: string): string | undefined { return missing(); }
export function writeSecret(_service: string, _account: string, _value: string): void { return missing(); }
/** Says if there was one. */
export function removeSecret(_service: string, _account: string): boolean { return missing(); }
