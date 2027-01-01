// A system without these. What each one does is said in `service-agent.macos.ts`.
function missing(): never { throw new Error("native-background: Android, iOS, macOS and Windows have this, and this system does not"); }
export function putService(_written: string): void { missing(); }
export function takeService(_written: string): void { missing(); }
export function onTold(_written: string, _run: () => void): void { missing(); }
