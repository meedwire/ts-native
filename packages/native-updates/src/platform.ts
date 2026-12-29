// What a version serves for. No `native:` here: the command that publishes runs in Bun.
/** Changes with what an update does not bring: the launcher, and how it talks to the app. */
const LAUNCHER = 1;
/** What a version is made for, as `process.platform` and `process.arch` name it. */
export function platformOf(system: string, machine: string): string { return system + "-" + machine; }
/** `host` names what else of the installer the version needs as it was; empty where a version is whole by itself. */
export function compatibilityOf(platform: string, host = ""): string { return platform + "-" + LAUNCHER + (host === "" ? "" : "-" + host); }
