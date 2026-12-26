/**
 * The Date behind Stats.atime/mtime/ctime/birthtime. Woven only when a source
 * reads one of them; the fs runtime reaches it through the weak hook
 * __ntsc_fs_hook_date, so a program that never reads a Stats date does not carry
 * the runtime of native:date.
 */
import { Date } from "native:date";

export function __ntsc_fs_stats_date(ms: number): Date {
  return new Date(ms);
}
