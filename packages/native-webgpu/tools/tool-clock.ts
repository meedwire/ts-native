// A clock in microseconds for the timing lines of tools (millisecond resolution outside Windows).
import { Date } from "native:date";

export function toolNowMicros(): number {
  return Date.now() * 1000;
}
