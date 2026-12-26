import type { BatteryState } from "./battery-state.ts";
import { NSNumber, type NSDictionary } from "apple:Foundation";
import { kIOPSCurrentCapacityKey, kIOPSIsChargingKey, kIOPSMaxCapacityKey } from "apple:IOKit/ps/IOPSKeys";
import { IOPSCopyPowerSourcesInfo, IOPSCopyPowerSourcesList, IOPSGetPowerSourceDescription } from "apple:IOKit/ps/IOPowerSources";

function numberIn(source: NSDictionary, key: string): number {
  const value = source.objectForKey(key);
  return value === null ? 0 : NSNumber.cast(value)?.doubleValue ?? 0;
}

export function readBattery(): BatteryState | null {
  const all = IOPSCopyPowerSourcesInfo();
  if (all === null) return null;
  for (const one of IOPSCopyPowerSourcesList(all) ?? []) {
    const source = IOPSGetPowerSourceDescription(all, one);
    if (source === null) continue;
    const full = numberIn(source, kIOPSMaxCapacityKey);
    if (full > 0) return { level: numberIn(source, kIOPSCurrentCapacityKey) / full, isCharging: numberIn(source, kIOPSIsChargingKey) !== 0 };
  }
  return null;
}
