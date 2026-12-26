import type { BatteryState } from "./battery-state.ts";

/** Null where there is no battery. macOS and Android have their own files; this one is of the other systems. */
export function readBattery(): BatteryState | null { return null; }
