import "native:string";
import { foreign } from "native:ffi";
import type { ptr } from "native:ffi";
import { readWide } from "@meedwire/native-win32/text";

const commandLine = foreign.lib("kernel32").fn<() => ptr>("GetCommandLineW");
/** Parted at the spaces: the ones that this package writes have none. */
export function argumentsOf(): readonly string[] { return readWide(commandLine()).split(" "); }
