// A system without these. What each one does is said in `lock.macos.ts`.
function missing(): never { throw new Error("native-background: Android, iOS, macOS and Windows have this, and this system does not"); }
export function between<T>(_path: string, _run: () => T): T { return missing(); }
export function hold(_path: string): boolean { return missing(); }
