/** What a variable of the environment says, or "" without it. */
import { __ntsc_process_env_value } from "native:process";

export function __ntsc_os_env(name: string): string {
  // A raw import from another runtime arrives untyped: the declared type keeps string methods.
  const value: string | undefined = __ntsc_process_env_value(name);
  return value === undefined ? "" : value;
}
