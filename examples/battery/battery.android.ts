import type { BatteryState } from "./battery-state.ts";
import { activity } from "android:app";
import { Intent, IntentFilter } from "android:android.content";
import { BatteryManager } from "android:android.os";

export function readBattery(): BatteryState | null {
  const said = activity.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
  if (said === null) return null;
  const now = said.getIntExtra(BatteryManager.EXTRA_LEVEL, -1), full = said.getIntExtra(BatteryManager.EXTRA_SCALE, 0);
  if (now < 0 || full <= 0) return null;
  return { level: now / full, isCharging: said.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) !== 0 };
}
