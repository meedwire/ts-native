// What stands for a system that has none: `begin` starts the queue, and `openSystem` gives what the queue asks.
import type { Engine } from "./engine.ts";
import type { System } from "./system.ts";

function missing(): never { throw new Error("native-background: Android, iOS, macOS and Windows have this, and this system does not"); }
export function openSystem(): System { return missing(); }
export function begin(_engine: Engine): void { missing(); }
export const leastInterval = 60_000;
