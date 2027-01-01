// A system without these. What each one does is said in `process.macos.ts`.
function missing(): never { throw new Error("native-background: Android, iOS, macOS and Windows have this, and this system does not"); }
export function onLeave(_run: () => void): void { missing(); }
export function leave(): void { missing(); }
export function isOnline(): boolean { return missing(); }
