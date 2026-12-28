import type { BatteryState } from "./battery-state.ts";
import { UIDevice, UIDeviceBatteryStateCharging, UIDeviceBatteryStateFull } from "apple:UIKit";

export function readBattery(): BatteryState | null {
  const device = UIDevice.currentDevice;
  device.batteryMonitoringEnabled = true;
  const { batteryLevel: level, batteryState: state } = device;
  // It is -1 where the system does not know: the simulator.
  return level < 0 ? null : { level, isCharging: state === UIDeviceBatteryStateCharging || state === UIDeviceBatteryStateFull };
}
