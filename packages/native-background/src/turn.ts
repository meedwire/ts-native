/** Runs `run` once after `ms`, by the clock of the system and not by the one of the program, which waits for a turn. */
export function turnIn(_ms: number, _run: () => void): void { throw new Error("native-background: Android and iOS have this, and this system does not"); }
