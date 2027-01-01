// A system without these. What each one does is said in `alarm.macos.ts`.
function missing(): never { throw new Error("native-background: Android, iOS, macOS and Windows have this, and this system does not"); }
export function asked(): number | undefined { return missing(); }
export function ask(_seconds: number | undefined): void { missing(); }
export function isAsked(): boolean { return missing(); }
